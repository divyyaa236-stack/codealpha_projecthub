const projects = require('../services/projectService');
const projectMembers = require('../services/projectMemberService');
const invitations = require('../services/invitationService');

async function listProjects(req, res) {
  const data = await projects.listProjects(req.user.id, req.accessToken);
  res.json({ success: true, data });
}

async function createProject(req, res) {
  const data = await projects.createProject(req.user.id, req.body, req.accessToken);
  res.status(201).json({ success: true, data });
}

async function getProject(req, res) {
  const data = await projects.getProject(req.params.projectId, req.user.id, req.accessToken);
  res.json({ success: true, data });
}

async function updateProject(req, res) {
  const data = await projects.updateProject(req.params.projectId, req.user.id, req.body, req.accessToken);
  res.json({ success: true, data });
}

async function deleteProject(req, res) {
  await projects.deleteProject(req.params.projectId, req.user.id, req.accessToken);
  res.status(204).end();
}

async function listMembers(req, res) {
  const data = await projectMembers.listMembers(req.params.projectId, req.user.id, req.accessToken);
  res.json({ success: true, data });
}

async function changeRole(req, res) {
  const data = await projectMembers.changeRole(req.params.projectId, req.user.id, req.params.targetId, req.body.role, req.accessToken);
  res.json({ success: true, data });
}

async function removeMember(req, res) {
  await projectMembers.removeMember(req.params.projectId, req.user.id, req.params.targetId, req.accessToken);
  res.status(204).end();
}

async function createInvitation(req, res) {
  const data = await invitations.createInvitation(req.params.projectId, req.user.id, req.body.email, req.accessToken);
  res.status(201).json({ success: true, data });
}

async function acceptInvitation(req, res) {
  const data = await invitations.acceptInvitation(req.body.token, req.user, req.accessToken);
  res.json({ success: true, data });
}

module.exports = { listProjects, createProject, getProject, updateProject, deleteProject, listMembers, changeRole, removeMember, createInvitation, acceptInvitation };
