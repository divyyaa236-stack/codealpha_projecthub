const { AppError } = require('../utils/errors');
const { requireUserClient } = require('../config/supabase');
const repository = require('../repositories/workRepository');
const { memory, useMemory } = require('./store');
const { requireMember, memberScopedQuery, requireRole } = require('./projectService');
const { publishProjectEvent } = require('../sockets/socketServer');

async function listBoards(projectId, userId, accessToken) {
  return memberScopedQuery(projectId, userId, accessToken, () => repository.listBoards(projectId, accessToken));
}

async function createColumn(projectId, userId, input, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner', 'admin']);
  const boards = await repository.listBoards(projectId, accessToken);
  const board = boards.find(item => item.id === input.board_id) || boards[0];
  if (!board) throw new AppError('Board not found', 404, 'NOT_FOUND');
  const nextPosition = input.position ?? (board.columns?.length ?? 0);
  const created = await repository.createColumn(projectId, board.id, input.name, nextPosition, accessToken);
  await publishProjectEvent(projectId, { type: 'column.updated' });
  return created;
}

async function reorderColumns(projectId, userId, items, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner', 'admin']);
  if (useMemory()) {
    const updated = [];
    for (const item of items) {
      const col = memory.columns.get(item.columnId);
      if (!col || col.project_id !== projectId) throw new AppError('Column not found', 404, 'NOT_FOUND');
      const next = { ...col, position: item.position };
      memory.columns.set(item.columnId, next);
      updated.push(next);
    }
    await publishProjectEvent(projectId, { type: 'column.updated' });
    return updated;
  }
  const client = requireUserClient(accessToken);
  const colIds = items.map(i => i.columnId);
  const { data: existingCols, error: fetchError } = await client.from('columns').select('*').eq('project_id', projectId).in('id', colIds);
  if (fetchError) throw fetchError;
  const byId = new Map((existingCols || []).map(c => [c.id, c]));
  const rows = items.map(item => {
    const existing = byId.get(item.columnId);
    if (!existing) throw new AppError('Column not found', 404, 'NOT_FOUND');
    return { ...existing, position: item.position };
  });
  const { data, error } = await client.from('columns').upsert(rows, { onConflict: 'id' }).select('*');
  if (error) throw error;
  await publishProjectEvent(projectId, { type: 'column.updated' });
  return data;
}

async function updateColumn(projectId, columnId, userId, name, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner', 'admin']);
  if (useMemory()) {
    const col = memory.columns.get(columnId);
    if (!col || col.project_id !== projectId) throw new AppError('Column not found', 404, 'NOT_FOUND');
    const next = { ...col, name };
    memory.columns.set(columnId, next);
    await publishProjectEvent(projectId, { type: 'column.updated' });
    return next;
  }
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('columns').update({ name }).eq('id', columnId).eq('project_id', projectId).select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError('Column not found', 404, 'NOT_FOUND');
  await publishProjectEvent(projectId, { type: 'column.updated' });
  return data;
}

async function deleteColumn(projectId, columnId, userId, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  requireRole(role, ['owner', 'admin']);
  if (useMemory()) {
    const col = memory.columns.get(columnId);
    if (!col || col.project_id !== projectId) throw new AppError('Column not found', 404, 'NOT_FOUND');
    memory.columns.delete(columnId);
    for (const [taskId, task] of memory.tasks) if (task.column_id === columnId) memory.tasks.delete(taskId);
    await publishProjectEvent(projectId, { type: 'column.updated' });
    return;
  }
  const client = requireUserClient(accessToken);
  const { error } = await client.from('columns').delete().eq('id', columnId).eq('project_id', projectId);
  if (error) throw error;
  await publishProjectEvent(projectId, { type: 'column.updated' });
}

module.exports = { listBoards, createColumn, updateColumn, deleteColumn, reorderColumns };
