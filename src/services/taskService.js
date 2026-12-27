const { AppError } = require('../utils/errors');
const { requireUserClient } = require('../config/supabase');
const workRepository = require('../repositories/workRepository');
const { memory, useMemory, id, now } = require('./store');
const { requireMember, memberScopedQuery, requireRole } = require('./projectService');
const { audit, createNotification } = require('./collaborationService');
const { publishProjectEvent } = require('../sockets/socketServer');

async function listTasks(projectId, userId, accessToken) {
  return memberScopedQuery(projectId, userId, accessToken, () => workRepository.listTasks(projectId, accessToken));
}

async function createTask(projectId, userId, input, accessToken) {
  await requireMember(projectId, userId, accessToken);
  if (useMemory()) {
    const column = memory.columns.get(input.column_id);
    if (!column || column.project_id !== projectId) throw new AppError('Invalid column', 400, 'VALIDATION_ERROR');
    if (input.assignee_id && !memory.members.get(`${projectId}:${input.assignee_id}`)) throw new AppError('Assignee must be a project member', 400, 'VALIDATION_ERROR');
    const task = { id: id(), project_id: projectId, board_id: column.board_id, column_id: input.column_id, title: input.title, description: input.description || null, priority: input.priority || 'medium', status: input.status || 'todo', due_date: input.due_date || null, assignee_id: input.assignee_id || null, position: 0, creator_id: userId, created_at: now(), updated_at: now() };
    memory.tasks.set(task.id, task);
    await audit(userId, projectId, 'task.created', 'task', task.id, accessToken);
    await publishProjectEvent(projectId, { type: 'task.created', task });
    if (task.assignee_id && task.assignee_id !== userId) await createNotification(userId, task.assignee_id, projectId, 'Task assigned', `You were assigned to ${task.title}`, accessToken);
    return task;
  }
  const client = requireUserClient(accessToken);
  const { data: column } = await client.from('columns').select('board_id,project_id').eq('id', input.column_id).maybeSingle();
  if (!column || column.project_id !== projectId) throw new AppError('Invalid column', 400, 'VALIDATION_ERROR');
  if (input.assignee_id) {
    const { data: member } = await client.from('project_members').select('user_id').eq('project_id', projectId).eq('user_id', input.assignee_id).maybeSingle();
    if (!member) throw new AppError('Assignee must be a project member', 400, 'VALIDATION_ERROR');
  }
  const { data, error } = await client.from('tasks').insert({ project_id: projectId, board_id: column.board_id, column_id: input.column_id, title: input.title, description: input.description || null, priority: input.priority || 'medium', status: input.status || 'todo', due_date: input.due_date || null, assignee_id: input.assignee_id || null, creator_id: userId }).select('*').maybeSingle();
  if (error) throw error;
  await audit(userId, projectId, 'task.created', 'task', data.id, accessToken);
  await publishProjectEvent(projectId, { type: 'task.created', task: data });
  if (data.assignee_id && data.assignee_id !== userId) await createNotification(userId, data.assignee_id, projectId, 'Task assigned', `You were assigned to ${data.title}`, accessToken);
  return data;
}

async function updateTask(projectId, taskId, userId, fields, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  if (useMemory()) {
    const task = memory.tasks.get(taskId);
    if (!task || task.project_id !== projectId) throw new AppError('Task not found', 404, 'NOT_FOUND');
    if (role === 'member' && task.assignee_id !== userId) throw new AppError('Members can only update assigned tasks', 403, 'FORBIDDEN');
    if (fields.assignee_id && !memory.members.get(`${projectId}:${fields.assignee_id}`)) throw new AppError('Assignee must be a project member', 400, 'VALIDATION_ERROR');
    const updated = { ...task, ...fields, updated_at: now() };
    memory.tasks.set(taskId, updated);
    await audit(userId, projectId, 'task.updated', 'task', taskId, accessToken);
    await publishProjectEvent(projectId, { type: 'task.updated', task: updated });
    if (updated.assignee_id && updated.assignee_id !== userId && fields.assignee_id) await createNotification(userId, updated.assignee_id, projectId, 'Task assigned', `You were assigned to ${updated.title}`, accessToken);
    return updated;
  }
  const client = requireUserClient(accessToken);
  const { data: task } = await client.from('tasks').select('assignee_id').eq('id', taskId).eq('project_id', projectId).maybeSingle();
  if (!task) throw new AppError('Task not found', 404, 'NOT_FOUND');
  if (role === 'member' && task.assignee_id !== userId) throw new AppError('Members can only update assigned tasks', 403, 'FORBIDDEN');
  if (fields.assignee_id) {
    const { data: member } = await client.from('project_members').select('user_id').eq('project_id', projectId).eq('user_id', fields.assignee_id).maybeSingle();
    if (!member) throw new AppError('Assignee must be a project member', 400, 'VALIDATION_ERROR');
  }
  const { data, error } = await client.from('tasks').update(fields).eq('id', taskId).eq('project_id', projectId).select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError('Task not found', 404, 'NOT_FOUND');
  await audit(userId, projectId, 'task.updated', 'task', taskId, accessToken);
  await publishProjectEvent(projectId, { type: 'task.updated', task: data });
  if (data.assignee_id && data.assignee_id !== userId && fields.assignee_id) await createNotification(userId, data.assignee_id, projectId, 'Task assigned', `You were assigned to ${data.title}`, accessToken);
  return data;
}

async function deleteTask(projectId, taskId, userId, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner', 'admin']);
  if (useMemory()) {
    const task = memory.tasks.get(taskId);
    if (!task || task.project_id !== projectId) throw new AppError('Task not found', 404, 'NOT_FOUND');
    memory.tasks.delete(taskId);
    for (const [commentId, comment] of memory.comments) if (comment.task_id === taskId) memory.comments.delete(commentId);
    await audit(userId, projectId, 'task.deleted', 'task', taskId, accessToken);
    await publishProjectEvent(projectId, { type: 'task.deleted', taskId });
    return;
  }
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('tasks').delete().eq('id', taskId).eq('project_id', projectId).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError('Task not found', 404, 'NOT_FOUND');
  await audit(userId, projectId, 'task.deleted', 'task', taskId, accessToken);
  await publishProjectEvent(projectId, { type: 'task.deleted', taskId });
}

async function reorderTasks(projectId, userId, items, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  if (useMemory()) {
    const updated = [];
    for (const item of items) {
      const task = memory.tasks.get(item.taskId);
      if (!task || task.project_id !== projectId) throw new AppError('Task not found', 404, 'NOT_FOUND');
      const col = memory.columns.get(item.columnId);
      if (!col || col.project_id !== projectId) throw new AppError('Invalid column', 400, 'VALIDATION_ERROR');
      if (role === 'member' && task.assignee_id !== userId) throw new AppError('Members can only update assigned tasks', 403, 'FORBIDDEN');
      const next = { ...task, column_id: item.columnId, position: item.position, updated_at: now() };
      memory.tasks.set(item.taskId, next);
      updated.push(next);
    }
    await publishProjectEvent(projectId, { type: 'task.updated', items });
    return updated;
  }
  const client = requireUserClient(accessToken);
  const taskIds = items.map(i => i.taskId);
  const { data: existingTasks, error: fetchError } = await client.from('tasks').select('*').eq('project_id', projectId).in('id', taskIds);
  if (fetchError) throw fetchError;
  const byId = new Map((existingTasks || []).map(t => [t.id, t]));
  const rows = items.map(item => {
    const existing = byId.get(item.taskId);
    if (!existing) throw new AppError('Task not found', 404, 'NOT_FOUND');
    if (role === 'member' && existing.assignee_id !== userId) throw new AppError('Members can only update assigned tasks', 403, 'FORBIDDEN');
    return { ...existing, column_id: item.columnId, position: item.position };
  });
  const { data, error } = await client.from('tasks').upsert(rows, { onConflict: 'id' }).select('*');
  if (error) throw error;
  await publishProjectEvent(projectId, { type: 'task.updated', items });
  return data;
}

module.exports = { listTasks, createTask, updateTask, deleteTask, reorderTasks };
