const { AppError } = require('../utils/errors');
const { requireUserClient } = require('../config/supabase');
const { memory, useMemory, id, now } = require('./store');
const { requireMember, memberScopedQuery } = require('./projectService');
const { audit, createNotification } = require('./collaborationService');
const { publishProjectEvent } = require('../sockets/socketServer');

async function listComments(projectId, taskId, userId, accessToken) {
  return memberScopedQuery(projectId, userId, accessToken, async () => {
    if (useMemory()) return [...memory.comments.values()].filter(comment => comment.project_id === projectId && comment.task_id === taskId);
    const client = requireUserClient(accessToken);
    const { data, error } = await client.from('comments').select('*').eq('project_id', projectId).eq('task_id', taskId).order('created_at');
    if (error) throw error;
    return data;
  });
}

async function createComment(projectId, taskId, userId, content, accessToken) {
  await requireMember(projectId, userId, accessToken);
  if (useMemory()) {
    const task = memory.tasks.get(taskId);
    if (!task || task.project_id !== projectId) throw new AppError('Task not found', 404, 'NOT_FOUND');
    const comment = { id: id(), project_id: projectId, task_id: taskId, author_id: userId, content, created_at: now(), updated_at: now() };
    memory.comments.set(comment.id, comment);
    await audit(userId, projectId, 'comment.created', 'comment', comment.id, accessToken);
    await publishProjectEvent(projectId, { type: 'comment.created', comment });
    if (task.assignee_id && task.assignee_id !== userId) await createNotification(userId, task.assignee_id, projectId, 'New task comment', `A comment was added to ${task.title}`, accessToken);
    return comment;
  }
  const client = requireUserClient(accessToken);
  const { data: task } = await client.from('tasks').select('id,title,assignee_id').eq('id', taskId).eq('project_id', projectId).maybeSingle();
  if (!task) throw new AppError('Task not found', 404, 'NOT_FOUND');
  const { data, error } = await client.from('comments').insert({ project_id: projectId, task_id: taskId, author_id: userId, content }).select('*').maybeSingle();
  if (error) throw error;
  await audit(userId, projectId, 'comment.created', 'comment', data.id, accessToken);
  await publishProjectEvent(projectId, { type: 'comment.created', comment: data });
  if (task.assignee_id && task.assignee_id !== userId) await createNotification(userId, task.assignee_id, projectId, 'New task comment', `A comment was added to ${task.title}`, accessToken);
  return data;
}

async function updateComment(projectId, commentId, userId, content, accessToken) {
  await requireMember(projectId, userId, accessToken);
  if (useMemory()) {
    const comment = memory.comments.get(commentId);
    if (!comment || comment.project_id !== projectId) throw new AppError('Comment not found', 404, 'NOT_FOUND');
    if (comment.author_id !== userId) throw new AppError('Only the author can edit this comment', 403, 'FORBIDDEN');
    comment.content = content;
    comment.updated_at = now();
    return comment;
  }
  const client = requireUserClient(accessToken);
  const { data, error } = await client.from('comments').update({ content }).eq('id', commentId).eq('project_id', projectId).eq('author_id', userId).select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError('Comment not found or not editable', 404, 'NOT_FOUND');
  return data;
}

async function deleteComment(projectId, commentId, userId, accessToken) {
  const role = await requireMember(projectId, userId, accessToken);
  if (useMemory()) {
    const comment = memory.comments.get(commentId);
    if (!comment || comment.project_id !== projectId) throw new AppError('Comment not found', 404, 'NOT_FOUND');
    if (comment.author_id !== userId) throw new AppError('Not authorized to delete comment', 403, 'FORBIDDEN');
    memory.comments.delete(commentId);
    return;
  }
  const client = requireUserClient(accessToken);
  if (!['owner', 'admin'].includes(role)) {
    const { data: comment, error } = await client.from('comments').select('author_id').eq('id', commentId).eq('project_id', projectId).maybeSingle();
    if (error) throw error;
    if (!comment) throw new AppError('Comment not found', 404, 'NOT_FOUND');
    if (comment.author_id !== userId) throw new AppError('Not authorized to delete comment', 403, 'FORBIDDEN');
  }
  const { error } = await client.from('comments').delete().eq('id', commentId).eq('project_id', projectId);
  if (error) throw error;
}

async function resolveTaskProjectId(taskId, accessToken) {
  if (useMemory()) {
    const task = memory.tasks.get(taskId);
    if (!task) throw new AppError('Task not found', 404, 'NOT_FOUND');
    return task.project_id;
  }
  const client = requireUserClient(accessToken);
  const { data: task, error } = await client.from('tasks').select('project_id').eq('id', taskId).maybeSingle();
  if (error) throw error;
  if (!task) throw new AppError('Task not found', 404, 'NOT_FOUND');
  return task.project_id;
}

async function listCommentsByTask(taskId, userId, accessToken) {
  const projectId = await resolveTaskProjectId(taskId, accessToken);
  return listComments(projectId, taskId, userId, accessToken);
}

async function createCommentByTask(taskId, userId, content, accessToken) {
  const projectId = await resolveTaskProjectId(taskId, accessToken);
  return createComment(projectId, taskId, userId, content, accessToken);
}

async function deleteCommentByTask(taskId, commentId, userId, accessToken) {
  const projectId = await resolveTaskProjectId(taskId, accessToken);
  await deleteComment(projectId, commentId, userId, accessToken);
}

module.exports = { listComments, createComment, updateComment, deleteComment, listCommentsByTask, createCommentByTask, deleteCommentByTask };
