const express = require('express');
const { z } = require('zod');
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/workController');
const { asyncRoute } = require('../utils/errors');
const { validate, validateParams, uuid, columnCreate, columnUpdate, columnReorder, taskCreate, taskUpdate, taskReorder, commentCreate } = require('../validators/schemas');

function createWorkRouter(authenticateMiddleware = authenticate) {
const router = express.Router();
router.use(authenticateMiddleware);
const projectParams = z.object({ projectId: uuid });
const columnParams = z.object({ projectId: uuid, columnId: uuid });
const taskParams = z.object({ projectId: uuid, taskId: uuid });
const commentParams = z.object({ projectId: uuid, commentId: uuid });

router.get('/:projectId/boards', validateParams(projectParams), asyncRoute(controller.listBoards));
router.post('/:projectId/columns', validateParams(projectParams), validate(columnCreate), asyncRoute(controller.createColumn));
router.patch('/:projectId/columns/reorder', validateParams(projectParams), validate(columnReorder), asyncRoute(controller.reorderColumns));
router.patch('/:projectId/columns/:columnId', validateParams(columnParams), validate(columnUpdate), asyncRoute(controller.updateColumn));
router.delete('/:projectId/columns/:columnId', validateParams(columnParams), asyncRoute(controller.deleteColumn));
router.get('/:projectId/tasks', validateParams(projectParams), asyncRoute(controller.listTasks));
router.post('/:projectId/tasks', validateParams(projectParams), validate(taskCreate), asyncRoute(controller.createTask));
router.patch('/:projectId/tasks/reorder', validateParams(projectParams), validate(taskReorder), asyncRoute(controller.reorderTasks));
router.patch('/:projectId/tasks/:taskId', validateParams(taskParams), validate(taskUpdate), asyncRoute(controller.updateTask));
router.delete('/:projectId/tasks/:taskId', validateParams(taskParams), asyncRoute(controller.deleteTask));
router.get('/:projectId/tasks/:taskId/comments', validateParams(taskParams), asyncRoute(controller.listComments));
router.post('/:projectId/tasks/:taskId/comments', validateParams(taskParams), validate(commentCreate), asyncRoute(controller.createComment));
router.patch('/:projectId/comments/:commentId', validateParams(commentParams), validate(commentCreate), asyncRoute(controller.updateComment));
router.delete('/:projectId/comments/:commentId', validateParams(commentParams), asyncRoute(controller.deleteComment));

return router;
}

function createTaskCommentRouter(authenticateMiddleware = authenticate) {
  const router = express.Router();
  router.use(authenticateMiddleware);
  const taskOnlyParams = z.object({ taskId: uuid });
  const taskCommentParams = z.object({ taskId: uuid, commentId: uuid });
  const bodyOrContent = z.object({
    content: z.string().trim().min(1).max(5000).optional(),
    body: z.string().trim().min(1).max(5000).optional(),
  }).strict().refine(v => Boolean(v.content || v.body), 'Comment content or body is required');

  router.get('/:taskId/comments', validateParams(taskOnlyParams), asyncRoute(controller.listCommentsByTask));
  router.post('/:taskId/comments', validateParams(taskOnlyParams), validate(bodyOrContent), asyncRoute(controller.createCommentByTask));
  router.delete('/:taskId/comments/:commentId', validateParams(taskCommentParams), asyncRoute(controller.deleteCommentByTask));
  return router;
}

module.exports = { createWorkRouter, createTaskCommentRouter, default: createWorkRouter() };
