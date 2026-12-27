const { createAnonClient } = require('../config/supabase');
const { AppError } = require('../utils/errors');

async function authenticate(req, res, next) {
  const header = req.get('authorization');
  if (!header?.startsWith('Bearer ')) return next(new AppError('Authentication required', 401, 'UNAUTHENTICATED'));
  const token = header.slice(7);
  const client = createAnonClient(token);
  if (!client) return next(new AppError('Authentication is not configured', 503, 'AUTH_NOT_CONFIGURED'));
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return next(new AppError('Invalid or expired session', 401, 'INVALID_SESSION'));
  req.user = data.user;
  req.accessToken = token;
  return next();
}

module.exports = { authenticate };
