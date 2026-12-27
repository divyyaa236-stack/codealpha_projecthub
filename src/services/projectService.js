const { AppError } = require('../utils/errors');
const repository = require('../repositories/projectRepository');

async function memberRole(projectId, userId, accessToken) {
  const membership = await repository.findMembership(projectId, userId, accessToken);
  return membership?.role || null;
}

async function requireMember(projectId, userId, accessToken) {
  const role = await memberRole(projectId, userId, accessToken);
  if (!role) throw new AppError('Project not found or access denied', 403, 'FORBIDDEN');
  return role;
}

async function memberScopedQuery(projectId, userId, accessToken, query) {
  const [membershipResult, queryResult] = await Promise.allSettled([
    requireMember(projectId, userId, accessToken),
    query(),
  ]);
  if (membershipResult.status === 'rejected') throw membershipResult.reason;
  if (queryResult.status === 'rejected') throw queryResult.reason;
  return queryResult.value;
}

function requireRole(role, allowed) {
  if (!allowed.includes(role)) throw new AppError('Insufficient project role', 403, 'FORBIDDEN');
}

async function listProjects(userId, accessToken) {
  return repository.listProjects(userId, accessToken);
}

async function createProject(userId, input, accessToken) {
  return repository.createProject(userId, input, accessToken);
}

async function getProject(projectId, userId, accessToken) {
  const project = await memberScopedQuery(projectId, userId, accessToken, () => repository.getProject(projectId, accessToken));
  if (!project) throw new AppError('Project not found', 404, 'NOT_FOUND');
  return project;
}

async function updateProject(projectId, userId, fields, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner', 'admin']);
  const project = await repository.updateProject(projectId, fields, accessToken);
  if (!project) throw new AppError('Project not found', 404, 'NOT_FOUND');
  return project;
}

async function deleteProject(projectId, userId, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner']);
  await repository.deleteProject(projectId, accessToken);
}

module.exports = { memberRole, requireMember, memberScopedQuery, requireRole, listProjects, createProject, getProject, updateProject, deleteProject };
