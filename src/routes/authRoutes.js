const express = require('express');
const { z } = require('zod');
const { createAnonClient } = require('../config/supabase');
const { authenticate } = require('../middleware/auth');
const { profileUpsert, profileGet, profileUpdate } = require('../services/store');
const { profileUpdate: profileSchema, validate } = require('../validators/schemas');
const { AppError, asyncRoute } = require('../utils/errors');
const { env } = require('../config/env');
const refreshTokenSchema = z.object({ refresh_token: z.string().min(1).max(4096) }).strict();

function registrationError(error) {
  const status = Number(error?.status);
  const code = typeof error?.code === 'string' ? error.code : 'unknown';
  const message = typeof error?.message === 'string' ? error.message : '';
  if (code === 'over_email_send_rate_limit') {
    return new AppError('Too many confirmation emails were requested. Please try again later.', 429, 'AUTH_EMAIL_RATE_LIMITED');
  }
  if (code === 'over_request_rate_limit') {
    return new AppError('Too many attempts. Please wait a few minutes.', 429, 'AUTH_REQUEST_RATE_LIMITED');
  }
  if (status === 429 || code.includes('rate_limit') || message.toLowerCase().includes('rate limit')) {
    return new AppError('Registration is temporarily rate-limited. Please try again later.', 429, 'AUTH_RATE_LIMITED');
  }
  if (status >= 500) {
    return new AppError('The authentication provider is temporarily unavailable.', 503, 'AUTH_PROVIDER_UNAVAILABLE');
  }
  if (code === 'email_address_invalid' || message.toLowerCase().includes('invalid email')) {
    return new AppError('Please enter a valid email address.', 400, 'INVALID_EMAIL');
  }
  return new AppError('Registration could not be completed. Check your details and try again.', 400, 'AUTH_SIGNUP_FAILED');
}

function logAuthFailure(operation, error) {
  if (process.env.NODE_ENV !== 'test') {
    console.warn('Supabase authentication request failed:', {
      operation,
      status: Number(error?.status) || 0,
      code: typeof error?.code === 'string' ? error.code : 'unknown',
    });
  }
}

function createAuthRouter(authenticateMiddleware = authenticate, { createAuthClient = createAnonClient } = {}) {
const router = express.Router();
const credentials = z.object({ email: z.string().email().max(254), password: z.string().min(8).max(128) }).strict();
const register = credentials.extend({ display_name: z.string().trim().min(1).max(80).optional() }).strict();

router.post('/register', validate(register), asyncRoute(async (req, res) => {
  const client = createAuthClient(); if (!client) throw new AppError('Authentication is not configured', 503, 'AUTH_NOT_CONFIGURED');
  const { data, error } = await client.auth.signUp({ email: req.body.email, password: req.body.password, options: { data: { display_name: req.body.display_name || '' } } });
  if (error) {
    logAuthFailure('sign_up', error);
    throw registrationError(error);
  }
  if (data.user) {
    try {
      await profileUpsert({ ...data.user, user_metadata: { display_name: req.body.display_name || '' } });
    } catch (profileError) {
      if (process.env.NODE_ENV !== 'test') console.error('Profile initialization failed:', profileError.code || 'unknown');
      throw new AppError('Your account was created, but profile setup did not finish. Contact an administrator before trying again.', 503, 'PROFILE_INITIALIZATION_FAILED');
    }
  }
  res.status(201).json({ success: true, data: { user: data.user ? { id: data.user.id, email: data.user.email } : null, session: data.session ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at } : null } });
}));

router.post('/login', validate(credentials), asyncRoute(async (req, res) => {
  const client = createAuthClient(); if (!client) throw new AppError('Authentication is not configured', 503, 'AUTH_NOT_CONFIGURED');
  const { data, error } = await client.auth.signInWithPassword({ email: req.body.email, password: req.body.password });
  if (error) throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  res.json({ success: true, data: { user: { id: data.user.id, email: data.user.email }, session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at } } });
}));

router.post('/refresh', validate(refreshTokenSchema), asyncRoute(async (req, res) => {
  const client = createAuthClient(); if (!client) throw new AppError('Authentication is not configured', 503, 'AUTH_NOT_CONFIGURED');
  const { data, error } = await client.auth.refreshSession({ refresh_token: req.body.refresh_token });
  if (error || !data.session || !data.user) throw new AppError('Session expired. Please sign in again.', 401, 'INVALID_SESSION');
  res.json({ success: true, data: { user: { id: data.user.id, email: data.user.email }, session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at } } });
}));

router.post('/logout', authenticateMiddleware, asyncRoute(async (req, res) => {
  const client = createAuthClient(req.accessToken);
  if (!client) throw new AppError('Authentication is not configured', 503, 'AUTH_NOT_CONFIGURED');
  const { error } = await client.auth.admin.signOut(req.accessToken, 'global');
  if (error) {
    logAuthFailure('sign_out', error);
    throw new AppError('Logout could not be completed', 503, 'AUTH_PROVIDER_UNAVAILABLE');
  }
  res.json({ success: true, data: { logged_out: true } });
}));

router.get('/session', authenticateMiddleware, asyncRoute(async (req, res) => { res.json({ success: true, data: { user: { id: req.user.id, email: req.user.email } } }); }));

router.post('/password-recovery', validate(z.object({ email: z.string().email().max(254) }).strict()), asyncRoute(async (req, res) => {
  const client = createAuthClient(); if (!client) throw new AppError('Authentication is not configured', 503, 'AUTH_NOT_CONFIGURED');
  const { error } = await client.auth.resetPasswordForEmail(req.body.email, { redirectTo: env.passwordResetRedirectUrl });
  if (error) throw new AppError('Password recovery could not be started', 503, 'AUTH_PROVIDER_UNAVAILABLE');
  res.json({ success: true, data: { message: 'If the account exists, recovery instructions have been sent' } });
}));

router.get('/profile', authenticateMiddleware, asyncRoute(async (req, res) => { res.json({ success: true, data: await profileGet(req.user.id, req.accessToken) }); }));
router.patch('/profile', authenticateMiddleware, validate(profileSchema), asyncRoute(async (req, res) => { res.json({ success: true, data: await profileUpdate(req.user.id, req.body, req.accessToken) }); }));

return router;
}

module.exports = { createAuthRouter, registrationError, refreshTokenSchema, default: createAuthRouter() };
