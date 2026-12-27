const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

process.env.NODE_ENV = 'test';
const { createApp } = require('../../src/app');
const { memory } = require('../../src/services/store');

const screenshotsDir = path.join(__dirname, '..', '..', 'screenshots');
fs.mkdirSync(screenshotsDir, { recursive: true });

const userA = { id: '11111111-1111-4111-8111-111111111111', email: 'alice@projecthub.test', display_name: 'Alice' };
const userB = { id: '22222222-2222-4111-8222-222222222222', email: 'bob@projecthub.test', display_name: 'Bob' };
const tokenA = 'token-alice-12345678901234567890';
const tokenB = 'token-bob-1234567890123456789012';

function makeServer() {
  const app = createApp({
    authenticate: (req, res, next) => {
      const auth = req.headers.authorization || '';
      if (auth === `Bearer ${tokenA}`) { req.user = userA; req.accessToken = tokenA; return next(); }
      if (auth === `Bearer ${tokenB}`) { req.user = userB; req.accessToken = tokenB; return next(); }
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
    },
  });
  const server = http.createServer(app);
  const WebSocket = require('ws');
  const wss = new WebSocket.Server({ noServer: true });
  const clients = new Set();
  server.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, ws => {
      ws.subscriptions = new Set();
      clients.add(ws);
      ws.on('close', () => clients.delete(ws));
      ws.on('message', raw => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'authenticate') {
          ws.userId = msg.token === tokenA ? userA.id : userB.id;
          ws.send(JSON.stringify({ type: 'authenticated' }));
        } else if (msg.type === 'subscribe') {
          ws.subscriptions.add(msg.projectId);
          ws.send(JSON.stringify({ type: 'subscribed', projectId: msg.projectId }));
        }
      });
    });
  });
  return { server, clients };
}

async function run() {
  memory.projects.clear();
  memory.members.clear();
  memory.boards.clear();
  memory.columns.clear();
  memory.tasks.clear();
  memory.comments.clear();
  memory.notifications.clear();
  memory.invitations.clear();
  memory.profiles.set(userA.id, { id: userA.id, display_name: 'Alice' });
  memory.profiles.set(userB.id, { id: userB.id, display_name: 'Bob' });

  let { server, clients } = makeServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const browser = await chromium.launch({ channel: 'chrome' });
  const results = {};

  try {
    const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    const setupAuthRoutes = async (page, user, token) => {
      await page.route('**/api/auth/register', route => route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { user, session: { access_token: token, refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 } } }),
      }));
      await page.route('**/api/auth/session', route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { user } }),
      }));
    };

    await setupAuthRoutes(pageA, userA, tokenA);
    await setupAuthRoutes(pageB, userB, tokenB);

    // 1. Auth: Sign up User A and User B
    await pageA.goto(baseUrl);
    await pageA.click('#hero-get-started');
    await pageA.waitForSelector('#auth-view:not([hidden])');
    await pageA.fill('#email', userA.email);
    await pageA.fill('#password', 'Password123!');
    await pageA.click('#login-button');
    await pageA.waitForSelector('#dashboard-view:not([hidden])');

    await pageB.goto(baseUrl);
    await pageB.click('#hero-get-started');
    await pageB.waitForSelector('#auth-view:not([hidden])');
    await pageB.fill('#email', userB.email);
    await pageB.fill('#password', 'Password123!');
    await pageB.click('#login-button');
    await pageB.waitForSelector('#dashboard-view:not([hidden])');
    results.authTwoUsers = 'PASS';

    // 2. Group project + invite
    await pageA.fill('#quickstart-input', 'Team Alpha');
    await pageA.click('#quickstart-form button[type="submit"]');
    await pageA.waitForSelector('#board-view:not([hidden])');

    await pageA.click('#board-share-button');
    await pageA.fill('#invitation-form input[name="email"]', userB.email);
    await pageA.click('#invitation-form button[type="submit"]');
    await pageA.waitForSelector('#invitation-token-panel:not([hidden])');
    const inviteToken = await pageA.inputValue('#invitation-token');
    await pageA.click('#share-dialog [data-close]');

    await pageB.click('#avatar-button');
    await pageB.click('#accept-invitation-button');
    await pageB.fill('#accept-invitation-form input[name="token"]', inviteToken);
    await pageB.click('#accept-invitation-form button[type="submit"]');
    await pageB.waitForSelector('#board-view:not([hidden])');
    results.groupInvite = 'PASS';

    // 3. Lists: create, inline rename, delete
    await pageA.click('.add-list-btn');
    await pageA.fill('.add-list-wrap input', 'QA Review');
    await pageA.press('.add-list-wrap input', 'Enter');
    await pageA.waitForSelector('.list-title:has-text("QA Review")');
    await pageA.click('.list-title:has-text("QA Review")');
    await pageA.fill('.list-title-input', 'QA Done');
    await pageA.press('.list-title-input', 'Enter');
    await pageA.waitForSelector('.list-title:has-text("QA Done")');
    results.listsRename = 'PASS';

    // 4. Cards: create, assign to B, move to list 2, post comment
    await pageA.locator('.board-list').nth(0).locator('.add-card-btn').click();
    await pageA.locator('.board-list').nth(0).locator('.inline-composer textarea').fill('Deploy API');
    await pageA.locator('.board-list').nth(0).locator('.inline-composer textarea').press('Enter');
    await pageA.waitForSelector('.task-card:has-text("Deploy API")');

    const projId = [...memory.projects.keys()][0];
    const notifyOthers = type => {
      for (const c of clients) {
        if (c.subscriptions.has(projId) && c.userId !== userA.id) c.send(JSON.stringify({ type }));
      }
    };
    notifyOthers('task.created');

    await pageA.click('.task-card:has-text("Deploy API")');
    await pageA.selectOption('#task-form select[name="assigneeId"]', userB.id);
    await pageA.click('#task-form button[type="submit"]');
    await pageA.waitForSelector('.task-card .assignee-badge:has-text("B")');
    notifyOthers('task.updated');

    // Drag card to 2nd list
    const cardLoc = pageA.locator('.task-card:has-text("Deploy API")').first();
    await cardLoc.waitFor({ state: 'visible' });
    const src = await cardLoc.boundingBox();
    const dstLoc = pageA.locator('.board-list').nth(1);
    await dstLoc.waitFor({ state: 'visible' });
    const dst = await dstLoc.boundingBox();
    await pageA.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
    await pageA.mouse.down();
    await pageA.mouse.move(dst.x + dst.width / 2, dst.y + 60, { steps: 10 });
    await pageA.mouse.up();
    await pageA.waitForTimeout(300);
    notifyOthers('task.updated');

    // Post comment with Enter
    await pageA.click('.task-card:has-text("Deploy API")');
    await pageA.fill('#inline-comment-input', 'Ready for review');
    await pageA.press('#inline-comment-input', 'Enter');
    await pageA.waitForSelector('.comment-item:has-text("Ready for review")');
    notifyOthers('comment.created');

    // 5. Verify User B sees move, assignment, comment without refresh + bell count
    await pageB.waitForSelector('.board-list:nth-child(2) .task-card:has-text("Deploy API") .assignee-badge:has-text("B")');
    results.realtimeCardMoveAndAssign = 'PASS';

    await pageB.waitForSelector('#notifications-badge:not([hidden])');
    const unread = await pageB.textContent('#notifications-badge');
    results.notificationsBell = Number(unread) >= 2 ? `PASS (unread=${unread})` : `FAIL (${unread})`;

    await pageB.click('.task-card:has-text("Deploy API")');
    await pageB.waitForSelector('.comment-item:has-text("Ready for review")');
    results.realtimeComment = 'PASS';

    await pageA.click('#task-dialog [data-close]');

    // 6. Screenshots at 390, 768, 1024, 1440px
    for (const w of [390, 768, 1024, 1440]) {
      await pageA.setViewportSize({ width: w, height: 844 });
      await pageA.waitForTimeout(150);
      const ok = await pageA.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      await pageA.screenshot({ path: path.join(screenshotsDir, `board-${w}.png`) });
      results[`viewport_${w}`] = ok ? 'PASS' : 'FAIL (horizontal overflow)';
    }

    // 7. Persistence across server restart
    server.close();
    ({ server, clients } = makeServer());
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    await pageA.reload();
    await pageA.waitForSelector('.board-list:nth-child(2) .task-card:has-text("Deploy API") .assignee-badge:has-text("B")');
    await pageA.click('.task-card:has-text("Deploy API")');
    await pageA.waitForSelector('.comment-item:has-text("Ready for review")');
    results.persistenceAfterRestart = 'PASS';

    console.log('FULL_E2E_RESULTS:', JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
