const { requireUserClient } = require('../config/supabase');
const { memory, useMemory } = require('../services/store');

function getClient(accessToken) {
  return requireUserClient(accessToken);
}

async function listBoards(projectId, accessToken) {
  if (useMemory()) {
    return [...memory.boards.values()]
      .filter(board => board.project_id === projectId)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map(board => ({
        ...board,
        columns: [...memory.columns.values()]
          .filter(col => col.board_id === board.id)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
      }));
  }
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('boards').select('*, columns(*)').eq('project_id', projectId).order('position');
  if (error) throw error;
  return (data || []).map(board => ({
    ...board,
    columns: [...(board.columns || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
  }));
}

async function createColumn(projectId, boardId, name, position, accessToken) {
  if (useMemory()) {
    const { id, now } = require('../services/store');
    const column = { id: id(), project_id: projectId, board_id: boardId, name, position, created_at: now() };
    memory.columns.set(column.id, column);
    return column;
  }
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('columns').insert({ project_id: projectId, board_id: boardId, name, position }).select('*').maybeSingle();
  if (error) throw error;
  return data;
}

async function listTasks(projectId, accessToken) {
  if (useMemory()) {
    return [...memory.tasks.values()]
      .filter(task => task.project_id === projectId)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }
  const client = getClient(accessToken);
  if (!client) throw new Error('Database is not configured');
  const { data, error } = await client.from('tasks').select('*').eq('project_id', projectId).order('position', { ascending: true }).order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

module.exports = { listBoards, createColumn, listTasks };
