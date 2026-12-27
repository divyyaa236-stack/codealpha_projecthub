const crypto = require('node:crypto');
const { env } = require('../config/env');
const { requireUserClient, createAdminClient } = require('../config/supabase');

const memory = {
  profiles: new Map(), projects: new Map(), members: new Map(), invitations: new Map(),
  boards: new Map(), columns: new Map(), tasks: new Map(), comments: new Map(),
  notifications: new Map(), auditLogs: [],
};

function useMemory() { return env.nodeEnv === 'test'; }
function id() { return crypto.randomUUID(); }
function now() { return new Date().toISOString(); }

async function profileUpsert(user) {
  if (useMemory()) {
    memory.profiles.set(user.id, { id: user.id, display_name: user.user_metadata?.display_name || '', avatar_url: null, updated_at: now() });
  } else {
    const client = createAdminClient();
    if (!client) throw new Error('Supabase admin client is not configured');
    const { error } = await client.from('profiles').upsert({ id: user.id, display_name: user.user_metadata?.display_name || null }, { onConflict: 'id' });
    if (error) throw error;
  }
}

async function profileGet(userId, accessToken) {
  if (useMemory()) return memory.profiles.get(userId) || { id: userId, display_name: '', avatar_url: null, updated_at: now() };
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

async function profileUpdate(userId, fields, accessToken) {
  if (useMemory()) {
    const old = memory.profiles.get(userId) || { id: userId }; const value = { ...old, ...fields, updated_at: now() };
    memory.profiles.set(userId, value); return value;
  }
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('profiles').update(fields).eq('id', userId).select('*').maybeSingle();
  if (error) throw error;
  return data;
}

module.exports = { memory, useMemory, id, now, profileUpsert, profileGet, profileUpdate };
