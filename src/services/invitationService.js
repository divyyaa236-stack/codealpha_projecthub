const crypto = require('node:crypto');
const { AppError } = require('../utils/errors');
const { requireUserClient } = require('../config/supabase');
const { memory, useMemory, id, now } = require('./store');
const { requireMember, requireRole } = require('./projectService');

async function createInvitation(projectId, actorId, email, accessToken) {
  const role = await requireMember(projectId, actorId, accessToken);
  requireRole(role, ['owner', 'admin']);
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expires = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  if (useMemory()) {
    const invitation = { id: id(), project_id: projectId, invited_email: email.toLowerCase(), token_hash: tokenHash, expires_at: expires, accepted_at: null, created_at: now() };
    memory.invitations.set(invitation.id, invitation);
    return { ...invitation, token: rawToken, token_hash: undefined };
  }
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('project_invitations').insert({ project_id: projectId, invited_email: email.toLowerCase(), token_hash: tokenHash, expires_at: expires }).select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Invitation insert returned no row');
  return { ...data, token: rawToken, token_hash: undefined };
}

async function acceptInvitation(rawToken, user, accessToken) {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  if (useMemory()) {
    const invitation = [...memory.invitations.values()].find(item => item.token_hash === tokenHash);
    if (!invitation) throw new AppError('Invalid invitation', 404, 'NOT_FOUND');
    if (invitation.accepted_at) throw new AppError('Invitation already accepted', 400, 'INVITATION_USED');
    if (new Date(invitation.expires_at) <= new Date()) throw new AppError('Invitation expired', 400, 'INVITATION_EXPIRED');
    if (invitation.invited_email.toLowerCase() !== (user.email || '').toLowerCase()) throw new AppError('Invitation belongs to a different account', 403, 'FORBIDDEN');
    invitation.accepted_at = now();
    memory.members.set(`${invitation.project_id}:${user.id}`, { project_id: invitation.project_id, user_id: user.id, role: 'member', joined_at: now() });
    return { project_id: invitation.project_id };
  }
  const userClient = requireUserClient(accessToken);
  const { data: projectId, error: memberError } = await userClient.rpc('accept_project_invitation_by_hash', { p_token_hash: tokenHash });
  if (memberError) throw memberError;
  return { project_id: projectId };
}

module.exports = { createInvitation, acceptInvitation };
