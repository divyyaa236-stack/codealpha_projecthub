const { AppError } = require('../utils/errors');
const { requireUserClient } = require('../config/supabase');
const { memory, useMemory } = require('./store');
const { requireMember, memberScopedQuery, requireRole } = require('./projectService');

async function listMembers(projectId, userId, accessToken) {
  const memberships = await memberScopedQuery(projectId, userId, accessToken, async () => {
    if (useMemory()) return [...memory.members.values()].filter(member => member.project_id === projectId);
    const client = requireUserClient(accessToken);
    const { data, error } = await client.from('project_members').select('project_id,user_id,role,joined_at').eq('project_id', projectId);
    if (error) throw error;
    return data || [];
  });
  if (useMemory()) return memberships.map(member => ({ ...member, profiles: memory.profiles.get(member.user_id) || null }));
  if (!memberships.length) return [];
  const client = requireUserClient(accessToken);
  const userIds = memberships.map(member => member.user_id);
  const { data: profiles, error: profileError } = await client.from('profiles').select('id,display_name,avatar_url').in('id', userIds);
  if (profileError) throw profileError;
  const profileById = new Map((profiles || []).map(profile => [profile.id, profile]));
  return memberships.map(member => ({ ...member, profiles: profileById.get(member.user_id) || null }));
}

async function changeRole(projectId, actorId, targetId, role, accessToken) {
  const actorRole = await requireMember(projectId, actorId, accessToken);
  requireRole(actorRole, ['owner']);
  if (!['admin', 'member'].includes(role)) throw new AppError('Invalid role', 400, 'VALIDATION_ERROR');
  if (actorId === targetId) throw new AppError('Cannot change your own role', 400, 'INVALID_OPERATION');
  if (useMemory()) {
    const key = `${projectId}:${targetId}`;
    const member = memory.members.get(key);
    if (!member) throw new AppError('Member not found', 404, 'NOT_FOUND');
    if (member.role === 'owner') throw new AppError('Owner role cannot be changed directly', 400, 'INVALID_OPERATION');
    member.role = role;
    return member;
  }
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('project_members').update({ role }).eq('project_id', projectId).eq('user_id', targetId).neq('role', 'owner').select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError('Member not found or owner cannot be changed', 404, 'NOT_FOUND');
  return data;
}

async function removeMember(projectId, actorId, targetId, accessToken) {
  const actorRole = await requireMember(projectId, actorId, accessToken);
  requireRole(actorRole, ['owner', 'admin']);
  if (actorId === targetId) throw new AppError('Use owner transfer or leave endpoint', 400, 'INVALID_OPERATION');
  if (useMemory()) {
    const key = `${projectId}:${targetId}`;
    const member = memory.members.get(key);
    if (!member) throw new AppError('Member not found', 404, 'NOT_FOUND');
    if (member.role === 'owner') throw new AppError('Owner cannot be removed', 400, 'INVALID_OPERATION');
    if (actorRole === 'admin' && member.role === 'admin') throw new AppError('Admins cannot remove admins', 403, 'FORBIDDEN');
    memory.members.delete(key);
    for (const task of memory.tasks.values()) {
      if (task.project_id === projectId && task.assignee_id === targetId) {
        task.assignee_id = null;
        task.updated_at = new Date().toISOString();
      }
    }
    return;
  }
  const client = requireUserClient(accessToken);
  const { data: target } = await client.from('project_members').select('role').eq('project_id', projectId).eq('user_id', targetId).maybeSingle();
  if (!target) throw new AppError('Member not found', 404, 'NOT_FOUND');
  if (target.role === 'owner') throw new AppError('Owner cannot be removed', 400, 'INVALID_OPERATION');
  if (actorRole === 'admin' && target.role === 'admin') throw new AppError('Admins cannot remove admins', 403, 'FORBIDDEN');
  const { error } = await client.from('project_members').delete().eq('project_id', projectId).eq('user_id', targetId);
  if (error) throw error;
}

module.exports = { listMembers, changeRole, removeMember };
