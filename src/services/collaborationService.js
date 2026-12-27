const { requireUserClient, createAdminClient } = require('../config/supabase');
const { AppError } = require('../utils/errors');
const { memory, useMemory, id, now } = require('./store');
const { requireMember } = require('./projectService');

async function audit(actorId, projectId, action, targetType, targetId, accessToken) {
  await requireMember(projectId, actorId, accessToken);
  if (useMemory()) { memory.auditLogs.push({ id: id(), actor_id: actorId, project_id: projectId, action, target_type: targetType, target_id: targetId, created_at: now() }); return; }
  const client = createAdminClient();
  if (!client) throw new AppError('The change was saved, but its audit record could not be written. Do not retry; contact an administrator.', 503, 'AUDIT_WRITE_FAILED');
  const { error } = await client.from('audit_logs').insert({ actor_id: actorId, project_id: projectId, action, target_type: targetType, target_id: targetId });
  if (error) {
    if (process.env.NODE_ENV !== 'test') console.error('Audit write failed:', error.code || 'unknown');
    throw new AppError('The change was saved, but its audit record could not be written. Do not retry; contact an administrator.', 503, 'AUDIT_WRITE_FAILED');
  }
}

async function listNotifications(userId, accessToken) {
  if (useMemory()) return [...memory.notifications.values()].filter(n => n.recipient_id === userId);
  const client = requireUserClient(accessToken); const { data, error } = await client.from('notifications').select('*').eq('recipient_id', userId).order('created_at', { ascending: false });
  if (error) throw error; return data;
}

async function createNotification(actorId, recipientId, projectId, title, body, accessToken) {
  await requireMember(projectId, actorId, accessToken);
  await requireMember(projectId, recipientId, accessToken);
  if (useMemory()) { const item = { id: id(), recipient_id: recipientId, project_id: projectId, title, body, read_at: null, created_at: now() }; memory.notifications.set(item.id, item); return item; }
  const client = createAdminClient();
  if (!client) throw new AppError('The change was saved, but its notification could not be delivered. Do not retry; contact an administrator.', 503, 'NOTIFICATION_WRITE_FAILED');
  const { data, error } = await client.from('notifications').insert({ recipient_id: recipientId, project_id: projectId, title, body }).select('*').maybeSingle();
  if (error) {
    if (process.env.NODE_ENV !== 'test') console.error('Notification write failed:', error.code || 'unknown');
    throw new AppError('The change was saved, but its notification could not be delivered. Do not retry; contact an administrator.', 503, 'NOTIFICATION_WRITE_FAILED');
  }
  if (!data) throw new AppError('The change was saved, but its notification could not be delivered. Do not retry; contact an administrator.', 503, 'NOTIFICATION_WRITE_FAILED');
  return data;
}

async function markNotificationRead(userId, notificationId, accessToken) {
  if (useMemory()) { const item = memory.notifications.get(notificationId); if (!item || item.recipient_id !== userId) return null; item.read_at = now(); return item; }
  const client = requireUserClient(accessToken); const { data, error } = await client.from('notifications').update({ read_at: now() }).eq('id', notificationId).eq('recipient_id', userId).select('*').maybeSingle();
  if (error) throw error;
  return data;
}

module.exports = { audit, listNotifications, createNotification, markNotificationRead };
