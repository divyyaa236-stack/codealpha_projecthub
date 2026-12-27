const boardService = require('../services/boardService');
const taskService = require('../services/taskService');
const commentService = require('../services/commentService');

async function listBoards(req, res) { res.json({ success: true, data: await boardService.listBoards(req.params.projectId, req.user.id, req.accessToken) }); }
async function createColumn(req, res) { res.status(201).json({ success: true, data: await boardService.createColumn(req.params.projectId, req.user.id, req.body, req.accessToken) }); }
async function updateColumn(req, res) { res.json({ success: true, data: await boardService.updateColumn(req.params.projectId, req.params.columnId, req.user.id, req.body.name, req.accessToken) }); }
async function deleteColumn(req, res) { await boardService.deleteColumn(req.params.projectId, req.params.columnId, req.user.id, req.accessToken); res.status(204).end(); }
async function reorderColumns(req, res) { res.json({ success: true, data: await boardService.reorderColumns(req.params.projectId, req.user.id, req.body.items, req.accessToken) }); }
async function listTasks(req, res) { res.json({ success: true, data: await taskService.listTasks(req.params.projectId, req.user.id, req.accessToken) }); }
async function createTask(req, res) { res.status(201).json({ success: true, data: await taskService.createTask(req.params.projectId, req.user.id, req.body, req.accessToken) }); }
async function reorderTasks(req, res) { res.json({ success: true, data: await taskService.reorderTasks(req.params.projectId, req.user.id, req.body.items, req.accessToken) }); }
async function updateTask(req, res) { res.json({ success: true, data: await taskService.updateTask(req.params.projectId, req.params.taskId, req.user.id, req.body, req.accessToken) }); }
async function deleteTask(req, res) { await taskService.deleteTask(req.params.projectId, req.params.taskId, req.user.id, req.accessToken); res.status(204).end(); }
async function listComments(req, res) { res.json({ success: true, data: await commentService.listComments(req.params.projectId, req.params.taskId, req.user.id, req.accessToken) }); }
async function createComment(req, res) { res.status(201).json({ success: true, data: await commentService.createComment(req.params.projectId, req.params.taskId, req.user.id, req.body.content, req.accessToken) }); }
async function listCommentsByTask(req, res) { res.json({ success: true, data: await commentService.listCommentsByTask(req.params.taskId, req.user.id, req.accessToken) }); }
async function createCommentByTask(req, res) {
  const text = req.body.content ?? req.body.body;
  res.status(201).json({ success: true, data: await commentService.createCommentByTask(req.params.taskId, req.user.id, text, req.accessToken) });
}
async function deleteCommentByTask(req, res) {
  await commentService.deleteCommentByTask(req.params.taskId, req.params.commentId, req.user.id, req.accessToken);
  res.status(204).end();
}
async function updateComment(req, res) { res.json({ success: true, data: await commentService.updateComment(req.params.projectId, req.params.commentId, req.user.id, req.body.content, req.accessToken) }); }
async function deleteComment(req, res) { await commentService.deleteComment(req.params.projectId, req.params.commentId, req.user.id, req.accessToken); res.status(204).end(); }

module.exports = { listBoards, createColumn, updateColumn, deleteColumn, reorderColumns, listTasks, createTask, reorderTasks, updateTask, deleteTask, listComments, createComment, listCommentsByTask, createCommentByTask, deleteCommentByTask, updateComment, deleteComment };
