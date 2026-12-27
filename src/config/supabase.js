const { createClient } = require('@supabase/supabase-js');
const { env } = require('./env');

function createAnonClient(accessToken) {
  if (!env.supabaseUrl || !env.supabaseAnonKey) return null;
  const client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (accessToken) client.realtime.setAuth(accessToken);
  return client;
}

function createUserClient(accessToken) {
  if (!env.supabaseUrl || !env.supabaseAnonKey || !accessToken) return null;
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

function requireUserClient(accessToken) {
  const client = createUserClient(accessToken);
  if (!client) throw new Error('A valid user database session is required');
  return client;
}

function createAdminClient() {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) return null;
  return createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

module.exports = { createAnonClient, createUserClient, requireUserClient, createAdminClient };
