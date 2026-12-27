const path = require('node:path');
require('dotenv').config({ path: path.resolve(process.cwd(), process.env.ENV_FILE || '.env') });

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, ''),
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  jwtSecret: process.env.SUPABASE_JWT_SECRET,
  allowedOrigin: process.env.ALLOWED_ORIGIN || 'http://localhost:3000',
  passwordResetRedirectUrl: process.env.PASSWORD_RESET_REDIRECT_URL || 'http://localhost:3000',
};

function requireSupabase() {
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    throw new Error('Supabase URL and anonymous key are required');
  }
}

function validateProductionEnv() {
  if (env.nodeEnv !== 'production') return;

  const isHttpsUrl = value => {
    try { return new URL(value).protocol === 'https:'; } catch { return false; }
  };
  const allowedOrigin = process.env.ALLOWED_ORIGIN;
  const validOrigin = (() => {
    if (!allowedOrigin || allowedOrigin === '*') return false;
    try {
      const url = new URL(allowedOrigin);
      return url.protocol === 'https:' && url.origin === allowedOrigin && !url.username && !url.password;
    } catch { return false; }
  })();
  const validResetUrl = isHttpsUrl(env.passwordResetRedirectUrl);
  const missing = [];

  if (!isHttpsUrl(env.supabaseUrl)) missing.push('SUPABASE_URL (HTTPS)');
  if (!env.supabaseAnonKey) missing.push('SUPABASE_ANON_KEY');
  if (!env.supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!validOrigin) missing.push('ALLOWED_ORIGIN (exact HTTPS origin)');
  if (!validResetUrl) missing.push('PASSWORD_RESET_REDIRECT_URL (HTTPS)');

  if (missing.length) {
    throw new Error(`Invalid production configuration. Set: ${missing.join(', ')}`);
  }
}

module.exports = { env, requireSupabase, validateProductionEnv };
