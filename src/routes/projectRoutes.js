const express = require('express');
const { z } = require('zod');
const { authenticate } = require('../middleware/auth');
const { validate, validateParams, projectCreate, projectUpdate, roleUpdate, invitationCreate, invitationAccept, uuid } = require('../validators/schemas');
const controller = require('../controllers/projectController');
const { asyncRoute } = require('../utils/errors');

function createProjectRouter(authenticateMiddleware = authenticate) {
const router = express.Router();
router.use(authenticateMiddleware);

const projectParams = z.object({ projectId: uuid });
const memberParams = z.object({ projectId: uuid, targetId: uuid });

router.get('/', asyncRoute(controller.listProjects));
router.post('/', validate(projectCreate), asyncRoute(controller.createProject));
router.get('/:projectId', validateParams(projectParams), asyncRoute(controller.getProject));
router.patch('/:projectId', validateParams(projectParams), validate(projectUpdate), asyncRoute(controller.updateProject));
router.delete('/:projectId', validateParams(projectParams), asyncRoute(controller.deleteProject));

router.get('/:projectId/members', validateParams(projectParams), asyncRoute(controller.listMembers));
router.patch('/:projectId/members/:targetId/role', validateParams(memberParams), validate(roleUpdate), asyncRoute(controller.changeRole));
router.delete('/:projectId/members/:targetId', validateParams(memberParams), asyncRoute(controller.removeMember));
router.post('/:projectId/invitations', validateParams(projectParams), validate(invitationCreate), asyncRoute(controller.createInvitation));
router.post('/invitations/accept', validate(invitationAccept), asyncRoute(controller.acceptInvitation));

return router;
}

module.exports = { createProjectRouter, default: createProjectRouter() };
