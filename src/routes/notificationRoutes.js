const express = require('express');
const { z } = require('zod');
const { authenticate } = require('../middleware/auth');
const collaboration = require('../services/collaborationService');
const { AppError, asyncRoute } = require('../utils/errors');
const { uuid, validateParams } = require('../validators/schemas');

function createNotificationRouter(authenticateMiddleware = authenticate) {
const router = express.Router(); router.use(authenticateMiddleware);
const notificationParams = z.object({ notificationId: uuid });
router.get('/', asyncRoute(async (req, res) => res.json({ success: true, data: await collaboration.listNotifications(req.user.id, req.accessToken) })));
router.patch('/:notificationId/read', validateParams(notificationParams), asyncRoute(async (req, res) => {
  const data = await collaboration.markNotificationRead(req.user.id, req.params.notificationId, req.accessToken);
  if (!data) throw new AppError('Notification not found', 404, 'NOT_FOUND');
  res.json({ success: true, data });
}));
return router;
}
module.exports = { createNotificationRouter, default: createNotificationRouter() };
