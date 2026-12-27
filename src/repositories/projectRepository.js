const { requireUserClient } = require('../config/supabase');
const { memory, useMemory, id, now } = require('../services/store');

function getClient(accessToken) {
  return requireUserClient(accessToken);
}

async function findMembership(projectId, userId, accessToken) {
  if (useMemory()) return memory.members.get(`${projectId}:${userId}`) || null;
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

async function listProjects(userId, accessToken) {
  if (useMemory()) return [...memory.projects.values()].filter(project => memory.members.get(`${project.id}:${userId}`));
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('project_members').select('project_id, role, projects(*)').eq('user_id', userId).order('joined_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(row => ({ ...row.projects, membership_role: row.role }));
}

async function createProject(userId, input, accessToken) {
  if (useMemory()) {
    const projectId = id();
    const project = { id: projectId, name: input.name, description: input.description || null, owner_id: userId, created_at: now(), updated_at: now() };
    memory.projects.set(projectId, project);
    memory.members.set(`${projectId}:${userId}`, { project_id: projectId, user_id: userId, role: 'owner', joined_at: now() });
    const boardId = id();
    memory.boards.set(boardId, { id: boardId, project_id: projectId, name: 'Main Board', position: 0 });
    for (const [position, name] of ['To Do', 'In Progress', 'Completed'].entries()) {
      const columnId = id();
      memory.columns.set(columnId, { id: columnId, project_id: projectId, board_id: boardId, name, position });
    }
    return project;
  }
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.rpc('create_project', { p_name: input.name, p_description: input.description || null });
  if (error) throw error;
  return data;
}

async function getProject(projectId, accessToken) {
  if (useMemory()) return memory.projects.get(projectId) || null;
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('projects').select('*').eq('id', projectId).maybeSingle();
  if (error) throw error;
  return data;
}

async function updateProject(projectId, fields, accessToken) {
  if (useMemory()) {
    const project = memory.projects.get(projectId);
    if (!project) return null;
    const updated = { ...project, ...fields, updated_at: now() };
    memory.projects.set(projectId, updated);
    return updated;
  }
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('projects').update(fields).eq('id', projectId).select('*').maybeSingle();
  if (error) throw error;
  return data;
}

async function deleteProject(projectId, accessToken) {
  if (useMemory()) {
    memory.projects.delete(projectId);
    for (const key of [...memory.members.keys()].filter(item => item.startsWith(`${projectId}:`))) memory.members.delete(key);
    for (const [key, invitation] of memory.invitations) if (invitation.project_id === projectId) memory.invitations.delete(key);
    for (const [key, board] of memory.boards) if (board.project_id === projectId) memory.boards.delete(key);
    for (const [key, column] of memory.columns) if (column.project_id === projectId) memory.columns.delete(key);
    const taskIds = new Set([...memory.tasks.values()].filter(item => item.project_id === projectId).map(item => item.id));
    for (const [key, task] of memory.tasks) if (task.project_id === projectId) memory.tasks.delete(key);
    for (const [key, comment] of memory.comments) if (comment.project_id === projectId || taskIds.has(comment.task_id)) memory.comments.delete(key);
    for (const [key, notification] of memory.notifications) if (notification.project_id === projectId) memory.notifications.delete(key);
    for (const entry of memory.auditLogs) if (entry.project_id === projectId) entry.project_id = null;
    return true;
  }
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { error } = await client.from('projects').delete().eq('id', projectId);
  if (error) throw error;
  return true;
}

module.exports = { findMembership, listProjects, createProject, getProject, updateProject, deleteProject };
