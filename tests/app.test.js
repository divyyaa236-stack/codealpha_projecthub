process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { broadcast } = require('../src/sockets/socketServer');
const { authenticate } = require('../src/middleware/auth');
const { requireUserClient } = require('../src/config/supabase');
const { errorHandler } = require('../src/utils/errors');
const { createAuthRouter, registrationError, refreshTokenSchema } = require('../src/routes/authRoutes');
const { createApp } = require('../src/app');
const { memory } = require('../src/services/store');

function testAuthenticate(req, res, next) {
  const userId = req.get('x-test-user-id');
  if (!userId) return res.status(401).json({ success: false, error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } });
  req.user = { id: userId, email: `${userId}@test.local`, user_metadata: {} };
  req.accessToken = 'test-token';
  next();
}

const app = createApp({ authenticate: testAuthenticate });
const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';

test.beforeEach(() => {
  memory.profiles.clear(); memory.projects.clear(); memory.members.clear(); memory.invitations.clear(); memory.boards.clear(); memory.columns.clear(); memory.tasks.clear(); memory.comments.clear(); memory.notifications.clear(); memory.auditLogs.length = 0;
});

function headers(userId) { return { 'x-test-user-id': userId }; }

test('health endpoint reports status', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200); assert.equal(res.body.data.status, 'ok');
});

test('profile updates persist the display name and accept an empty avatar URL', async () => {
  const res = await request(app)
    .patch('/api/auth/profile')
    .set(headers(userA))
    .send({ display_name: '  Alex Rivera  ', avatar_url: '' });

  assert.equal(res.status, 200);
  assert.equal(res.body.data.display_name, 'Alex Rivera');
  assert.equal(res.body.data.avatar_url, null);
  assert.equal(memory.profiles.get(userA).display_name, 'Alex Rivera');
});

test('registration failures distinguish confirmation-email and request rate limits', () => {
  const emailLimited = registrationError({ status: 429, code: 'over_email_send_rate_limit', message: 'private provider detail' });
  assert.equal(emailLimited.statusCode, 429);
  assert.equal(emailLimited.code, 'AUTH_EMAIL_RATE_LIMITED');
  assert.equal(emailLimited.message, 'Too many confirmation emails were requested. Please try again later.');
  assert.doesNotMatch(emailLimited.message, /private provider detail/);

  const requestLimited = registrationError({ status: 429, code: 'over_request_rate_limit', message: 'private provider detail' });
  assert.equal(requestLimited.statusCode, 429);
  assert.equal(requestLimited.code, 'AUTH_REQUEST_RATE_LIMITED');
  assert.equal(requestLimited.message, 'Too many attempts. Please wait a few minutes.');
  assert.doesNotMatch(requestLimited.message, /private provider detail/);

  const unavailable = registrationError({ status: 503, code: 'provider_error', message: 'private provider detail' });
  assert.equal(unavailable.statusCode, 503);
  assert.equal(unavailable.code, 'AUTH_PROVIDER_UNAVAILABLE');
  assert.doesNotMatch(unavailable.message, /private provider detail/);
});

test('refresh-token validation accepts opaque short tokens for provider-side verification', () => {
  assert.equal(refreshTokenSchema.safeParse({ refresh_token: 'opaque-token' }).success, true);
  assert.equal(refreshTokenSchema.safeParse({ refresh_token: '' }).success, false);
  assert.equal(refreshTokenSchema.safeParse({ refresh_token: 'x'.repeat(4097) }).success, false);
});

test('logout revokes the authenticated Supabase session globally', async () => {
  let signOutArgs;
  const app = express();
  app.use('/api/auth', createAuthRouter((req, res, next) => {
    req.user = { id: userA, email: 'user@example.test' };
    req.accessToken = 'verified-access-token';
    next();
  }, {
    createAuthClient: () => ({
      auth: {
        admin: {
          signOut: async (...args) => {
            signOutArgs = args;
            return { error: null };
          },
        },
      },
    }),
  }));
  app.use(errorHandler);
  const response = await request(app).post('/api/auth/logout');
  assert.equal(response.status, 200);
  assert.deepEqual(signOutArgs, ['verified-access-token', 'global']);
});

test('logout reports provider revocation failure instead of claiming success', async () => {
  const app = express();
  app.use('/api/auth', createAuthRouter((req, res, next) => {
    req.user = { id: userA, email: 'user@example.test' };
    req.accessToken = 'verified-access-token';
    next();
  }, {
    createAuthClient: () => ({
      auth: {
        admin: {
          signOut: async () => ({ error: { status: 500, code: 'provider_error' } }),
        },
      },
    }),
  }));
  app.use(errorHandler);
  const response = await request(app).post('/api/auth/logout');
  assert.equal(response.status, 503);
  assert.equal(response.body.error.code, 'AUTH_PROVIDER_UNAVAILABLE');
});

test('creates project with owner, board and default columns', async () => {
  const res = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Website Redesign', description: 'Launch project' });
  assert.equal(res.status, 201); assert.equal(res.body.data.owner_id, userA);
  const boards = await request(app).get(`/api/projects/${res.body.data.id}/boards`).set(headers(userA));
  assert.equal(boards.status, 200); assert.equal(boards.body.data.length, 1);
});

test('prevents unauthorized project access', async () => {
  const created = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Private Project' });
  const res = await request(app).get(`/api/projects/${created.body.data.id}`).set(headers(userB));
  assert.equal(res.status, 403);
});

test('task rejects assignee outside project', async () => {
  const created = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Task Project' });
  const projectId = created.body.data.id;
  const boards = await request(app).get(`/api/projects/${projectId}/boards`).set(headers(userA));
  const columnId = [...memory.columns.values()].find(c => c.project_id === projectId).id;
  const res = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: columnId, title: 'Build feature', assignee_id: userB });
  assert.equal(res.status, 400);
});

test('member, role and comment authorization', async () => {
  const created = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Collab Project' });
  const projectId = created.body.data.id;
  const inv = await request(app).post(`/api/projects/${projectId}/invitations`).set(headers(userA)).send({ email: 'member@example.com' });
  assert.equal(inv.status, 201);
  const accepted = await request(app).post('/api/projects/invitations/accept').set(headers(userB)).send({ token: inv.body.data.token });
  assert.equal(accepted.status, 403);
});

test('test environment no longer grants identity from a caller header', async () => {
  let errorPassed;
  const req = { get: name => name.toLowerCase() === 'authorization' ? undefined : '11111111-1111-4111-8111-111111111111' };
  await authenticate(req, {}, nextError => { errorPassed = nextError; });
  assert.equal(errorPassed?.statusCode, 401);
  assert.equal(req.user, undefined);
});

test('protected routes require authentication in production middleware', async () => {
  const res = await request(app).get('/api/projects');
  assert.equal(res.status, 401);
});

test('rejects invalid project and task UUID route parameters', async () => {
  const projectRes = await request(app).get('/api/projects/not-a-uuid').set(headers(userA));
  assert.equal(projectRes.status, 400);
  const taskRes = await request(app).delete('/api/projects/not-a-uuid/tasks/not-a-uuid').set(headers(userA));
  assert.equal(taskRes.status, 400);
});

test('task deletion validates task belongs to the requested project', async () => {
  const projectA = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Project A' });
  const projectB = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Project B' });
  const projectAId = projectA.body.data.id;
  const projectBId = projectB.body.data.id;
  const columnA = [...memory.columns.values()].find(c => c.project_id === projectAId);
  const task = await request(app).post(`/api/projects/${projectAId}/tasks`).set(headers(userA)).send({ column_id: columnA.id, title: 'Cross-project task' });
  const res = await request(app).delete(`/api/projects/${projectBId}/tasks/${task.body.data.id}`).set(headers(userA));
  assert.equal(res.status, 404);
  assert.equal(memory.tasks.has(task.body.data.id), true);
});

test('ordinary members cannot delete tasks and owners cannot remove themselves or the owner', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Permission Project' });
  const projectId = project.body.data.id;
  memory.members.set(`${projectId}:${userB}`, { project_id: projectId, user_id: userB, role: 'member', joined_at: new Date().toISOString() });
  const column = [...memory.columns.values()].find(c => c.project_id === projectId);
  const task = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: column.id, title: 'Member delete test' });
  const deleteRes = await request(app).delete(`/api/projects/${projectId}/tasks/${task.body.data.id}`).set(headers(userB));
  assert.equal(deleteRes.status, 403);
  const removeOwnerRes = await request(app).delete(`/api/projects/${projectId}/members/${userA}`).set(headers(userA));
  assert.equal(removeOwnerRes.status, 400);
});

test('ordinary members cannot update tasks assigned to another user', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Assigned Task Project' });
  const projectId = project.body.data.id;
  memory.members.set(`${projectId}:${userB}`, { project_id: projectId, user_id: userB, role: 'member', joined_at: new Date().toISOString() });
  const column = [...memory.columns.values()].find(c => c.project_id === projectId);
  const task = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: column.id, title: 'Assigned elsewhere', assignee_id: userA });
  const res = await request(app).patch(`/api/projects/${projectId}/tasks/${task.body.data.id}`).set(headers(userB)).send({ title: 'Unauthorized edit' });
  assert.equal(res.status, 403);
});

test('removing a member unassigns their tasks', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Member Removal Project' });
  const projectId = project.body.data.id;
  memory.members.set(`${projectId}:${userB}`, { project_id: projectId, user_id: userB, role: 'member', joined_at: new Date().toISOString() });
  const column = [...memory.columns.values()].find(c => c.project_id === projectId);
  const task = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: column.id, title: 'Reassign on removal', assignee_id: userB });
  const removed = await request(app).delete(`/api/projects/${projectId}/members/${userB}`).set(headers(userA));
  assert.equal(removed.status, 204);
  assert.equal(memory.tasks.get(task.body.data.id).assignee_id, null);
});

test('project deletion removes dependent records and retains unlinked audit entries', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Cascade Project' });
  const projectId = project.body.data.id;
  memory.members.set(`${projectId}:${userB}`, { project_id: projectId, user_id: userB, role: 'member', joined_at: new Date().toISOString() });
  const column = [...memory.columns.values()].find(c => c.project_id === projectId);
  const task = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: column.id, title: 'Cascade task', assignee_id: userB });
  const comment = await request(app).post(`/api/projects/${projectId}/tasks/${task.body.data.id}/comments`).set(headers(userA)).send({ content: 'Cascade comment' });
  assert.equal(comment.status, 201);
  const notification = [...memory.notifications.values()].find(item => item.recipient_id === userB);
  assert.ok(notification);

  const deleted = await request(app).delete(`/api/projects/${projectId}`).set(headers(userA));
  assert.equal(deleted.status, 204);
  assert.equal([...memory.tasks.values()].some(item => item.project_id === projectId), false);
  assert.equal([...memory.comments.values()].some(item => item.project_id === projectId), false);
  assert.equal([...memory.notifications.values()].some(item => item.project_id === projectId), false);
  assert.equal(memory.auditLogs.some(item => item.project_id === projectId), false);
  assert.ok(memory.auditLogs.some(item => item.project_id === null));
});

test('notifications are visible and markable only by their recipient', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Notification Project' });
  const projectId = project.body.data.id;
  const notificationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  memory.notifications.set(notificationId, { id: notificationId, recipient_id: userA, project_id: projectId, title: 'Test', body: 'Test body', read_at: null });
  const hidden = await request(app).patch(`/api/notifications/${notificationId}/read`).set(headers(userB));
  assert.equal(hidden.status, 404);
  const marked = await request(app).patch(`/api/notifications/${notificationId}/read`).set(headers(userA));
  assert.equal(marked.status, 200);
  assert.ok(marked.body.data.read_at);
});

test('user-scoped database client fails closed when no access token is available', () => {
  assert.throws(() => requireUserClient(null), /valid user database session/i);
  assert.throws(() => requireUserClient(''), /valid user database session/i);
});

test('stale WebSocket subscriptions are revoked after membership removal', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Realtime Project' });
  const projectId = project.body.data.id;
  memory.members.set(`${projectId}:${userB}`, { project_id: projectId, user_id: userB, role: 'member', joined_at: new Date().toISOString() });
  const sent = [];
  const client = { readyState: 1, userId: userB, subscriptions: new Set([projectId]), send: value => sent.push(value) };
  memory.members.delete(`${projectId}:${userB}`);
  await broadcast({ clients: new Set([client]) }, projectId, { type: 'task.updated', taskId: 'test' });
  assert.equal(client.subscriptions.has(projectId), false);
  assert.match(sent.at(-1), /MEMBERSHIP_REVOKED/);
});

test('RLS migration prevents owner self-insertion, owner deletion, and member task deletion', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'migrations', '001_initial_schema.sql'), 'utf8');
  assert.doesNotMatch(sql, /members_insert_owner_admin.*\bor\s*\(user_id=auth\.uid\(\) and role='owner'\)/s);
  assert.match(sql, /role!='owner'/);
  assert.match(sql, /tasks_delete_authorized.*project_role\(project_id\).*owner.*admin/s);
});

test('rejects unexpected fields and invalid UUIDs', async () => {
  const res = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Valid Name', owner_id: userB });
  assert.equal(res.status, 400);
});

test('batch task and column reorder validates input and persists order', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Reorder Board' });
  const projectId = project.body.data.id;
  const boards = await request(app).get(`/api/projects/${projectId}/boards`).set(headers(userA));
  const columns = boards.body.data[0].columns;
  const colA = columns[0].id;
  const colB = columns[1].id;

  const t1 = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: colA, title: 'Task 1' });
  const t2 = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: colA, title: 'Task 2' });
  assert.equal(t1.status, 201);
  assert.equal(t2.status, 201);

  const validTasks = await request(app).patch(`/api/projects/${projectId}/tasks/reorder`).set(headers(userA)).send({
    items: [
      { taskId: t2.body.data.id, columnId: colB, position: 0 },
      { taskId: t1.body.data.id, columnId: colB, position: 1 },
    ],
  });
  assert.equal(validTasks.status, 200);
  const listedTasks = await request(app).get(`/api/projects/${projectId}/tasks`).set(headers(userA));
  assert.equal(listedTasks.body.data[0].id, t2.body.data.id);
  assert.equal(listedTasks.body.data[0].column_id, colB);
  assert.equal(listedTasks.body.data[1].id, t1.body.data.id);

  const validCols = await request(app).patch(`/api/projects/${projectId}/columns/reorder`).set(headers(userA)).send({
    items: [
      { columnId: colB, position: 0 },
      { columnId: colA, position: 1 },
    ],
  });
  assert.equal(validCols.status, 200);
  const listedBoards = await request(app).get(`/api/projects/${projectId}/boards`).set(headers(userA));
  assert.equal(listedBoards.body.data[0].columns[0].id, colB);

  const missingFields = await request(app).patch(`/api/projects/${projectId}/tasks/reorder`).set(headers(userA)).send({
    items: [{ taskId: t1.body.data.id }],
  });
  assert.equal(missingFields.status, 400);

  const invalidPos = await request(app).patch(`/api/projects/${projectId}/tasks/reorder`).set(headers(userA)).send({
    items: [{ taskId: t1.body.data.id, columnId: colA, position: -1 }],
  });
  assert.equal(invalidPos.status, 400);
});

test('GET and POST /api/tasks/:taskId/comments validate input and require auth', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Comments Route Project' });
  const projectId = project.body.data.id;
  const boards = await request(app).get(`/api/projects/${projectId}/boards`).set(headers(userA));
  const colId = boards.body.data[0].columns[0].id;
  const task = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: colId, title: 'Commented Task' });
  const taskId = task.body.data.id;

  const created = await request(app).post(`/api/tasks/${taskId}/comments`).set(headers(userA)).send({ body: 'Hello via /api/tasks' });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.content, 'Hello via /api/tasks');

  const listed = await request(app).get(`/api/tasks/${taskId}/comments`).set(headers(userA));
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.length, 1);

  const badBody = await request(app).post(`/api/tasks/${taskId}/comments`).set(headers(userA)).send({});
  assert.equal(badBody.status, 400);

  const prodApp = createApp();
  const noAuth = await request(prodApp).get(`/api/tasks/${taskId}/comments`);
  assert.equal(noAuth.status, 401);
});

test('task comment deletion allows author and rejects another project member', async () => {
  const project = await request(app).post('/api/projects').set(headers(userA)).send({ name: 'Comment Delete Project' });
  const projectId = project.body.data.id;
  memory.members.set(`${projectId}:${userB}`, { project_id: projectId, user_id: userB, role: 'member' });
  const boards = await request(app).get(`/api/projects/${projectId}/boards`).set(headers(userA));
  const columnId = boards.body.data[0].columns[0].id;
  const task = await request(app).post(`/api/projects/${projectId}/tasks`).set(headers(userA)).send({ column_id: columnId, title: 'Comment Delete Task' });
  const taskId = task.body.data.id;
  const created = await request(app).post(`/api/tasks/${taskId}/comments`).set(headers(userA)).send({ content: 'Delete authorization check' });
  const commentId = created.body.data.id;

  const denied = await request(app).delete(`/api/tasks/${taskId}/comments/${commentId}`).set(headers(userB));
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');

  const deleted = await request(app).delete(`/api/tasks/${taskId}/comments/${commentId}`).set(headers(userA));
  assert.equal(deleted.status, 204);
  assert.equal(memory.comments.has(commentId), false);
});
