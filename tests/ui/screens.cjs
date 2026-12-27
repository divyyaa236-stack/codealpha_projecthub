const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('c:/Users/user/OneDrive/Desktop/pj3/node_modules/playwright');

const outDir = 'c:/Users/user/OneDrive/Desktop/pj3/screenshots/ui';
fs.mkdirSync(outDir, { recursive: true });

const userId = '11111111-1111-4111-8111-111111111111';
const projectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const col1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const col2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const col3 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';

const mockProjects = [
  { id: projectId, name: 'Product Launch Q4', description: 'Launch roadmap', owner_id: userId },
  { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Design System', description: 'Tokens & UI', owner_id: userId },
  { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Mobile App', description: 'iOS & Android', owner_id: '22222222-2222-4222-8222-222222222222' },
];

const mockBoards = [{
  id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  project_id: projectId,
  name: 'Main Board',
  columns: [
    { id: col1, name: 'To Do', position: 0 },
    { id: col2, name: 'In Progress', position: 1 },
    { id: col3, name: 'Done', position: 2 },
  ],
}];

const mockTasks = [
  { id: 't1', column_id: col1, title: 'Finalize landing page copy', description: 'Review hero section', priority: 'high', status: 'todo', due_date: new Date(Date.now() - 86400000).toISOString(), assignee_id: userId, position: 0 },
  { id: 't2', column_id: col1, title: 'Prepare press kit assets', description: 'Logos and screenshots', priority: 'medium', status: 'todo', due_date: new Date(Date.now() + 86400000 * 3).toISOString(), assignee_id: null, position: 1 },
  { id: 't3', column_id: col2, title: 'Implement mobile touch drag-and-drop', description: 'SortableJS with 150ms delay', priority: 'urgent', status: 'in_progress', due_date: null, assignee_id: userId, position: 0 },
  { id: 't4', column_id: col2, title: 'Audit accessibility focus rings', description: '', priority: 'low', status: 'in_progress', due_date: null, assignee_id: null, position: 1 },
  { id: 't5', column_id: col3, title: 'Set up Supabase Auth & RLS', description: 'Verified policies', priority: 'medium', status: 'completed', due_date: null, assignee_id: userId, position: 0 },
];

const mockMembers = [
  { user_id: userId, role: 'owner', profiles: { id: userId, display_name: 'Alice' } },
  { user_id: '22222222-2222-4222-8222-222222222222', role: 'member', profiles: { id: '22222222-2222-4222-8222-222222222222', display_name: 'Bob' } },
];

async function run() {
  const proc = spawn('npm.cmd', ['start'], { cwd: 'c:/Users/user/OneDrive/Desktop/pj3', shell: true, stdio: 'ignore' });
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch('http://127.0.0.1:3000/api/health');
      if (r.ok) break;
    } catch {}
    await new Promise(r => setTimeout(r, 400));
  }

  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    await page.addInitScript(({ uid }) => {
      localStorage.setItem('projecthub_session', JSON.stringify({
        access_token: 'ui-preview-token-1234567890',
        refresh_token: 'refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: uid, email: 'alice@projecthub.test', display_name: 'Alice' },
      }));
    }, { uid: userId });

    await page.route('**/api/**', async route => {
      const url = route.request().url();
      const json = data => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
      if (url.endsWith('/api/auth/session')) return json({ user: { id: userId, email: 'alice@projecthub.test', display_name: 'Alice' } });
      if (url.endsWith('/api/projects')) return json(mockProjects);
      if (url.endsWith(`/api/projects/${projectId}`)) return json(mockProjects[0]);
      if (url.endsWith(`/api/projects/${projectId}/boards`)) return json(mockBoards);
      if (url.endsWith(`/api/projects/${projectId}/tasks`)) return json(mockTasks);
      if (url.endsWith(`/api/projects/${projectId}/members`)) return json(mockMembers);
      if (url.includes('/comments')) return json([{ id: 'c1', author_id: userId, content: 'Looks great! Ready for QA.', created_at: new Date().toISOString() }]);
      if (url.endsWith('/api/notifications')) return json([{ id: 'n1', title: 'Assigned', body: 'You were assigned to Deploy API', read_at: null }]);
      return json({});
    });

    await page.goto('http://127.0.0.1:3000');
    await page.waitForSelector('.task-card');

    for (const w of [390, 768, 1024, 1440]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.waitForTimeout(100);

      // 1. Board
      await page.screenshot({ path: path.join(outDir, `board-${w}.png`) });

      // 2. Add-a-card composer open
      await page.locator('.board-list').nth(0).locator('.add-card-btn').click();
      await page.screenshot({ path: path.join(outDir, `add-card-${w}.png`) });
      await page.locator('.board-list').nth(0).locator('.inline-composer .icon-btn').click();

      // 3. Card detail modal
      await page.locator('.task-card').first().click();
      await page.waitForSelector('#task-dialog[open]');
      await page.screenshot({ path: path.join(outDir, `card-modal-${w}.png`) });
      await page.click('#task-dialog [data-close]');

      // 4. Board switcher modal
      await page.click('#board-title-button');
      await page.waitForSelector('#switcher-dialog[open]');
      await page.screenshot({ path: path.join(outDir, `switcher-${w}.png`) });
      await page.click('#switcher-dialog [data-close]');

      // 5. Avatar menu open
      await page.click('#avatar-button');
      await page.waitForSelector('#avatar-menu:not([hidden])');
      await page.screenshot({ path: path.join(outDir, `avatar-menu-${w}.png`) });
      await page.click('#avatar-button');

      // 6. Quick-start screen
      await page.click('#logo-home-link');
      await page.waitForSelector('#quickstart-view:not([hidden])');
      await page.screenshot({ path: path.join(outDir, `quickstart-${w}.png`) });
      await page.click('.bottom-nav-btn[data-nav="board"]');
      await page.waitForSelector('#board-view:not([hidden])');
    }
    console.log('UI_CAPTURE_DONE');
  } finally {
    await browser.close();
    proc.kill();
  }
}

run().catch(e => { console.error(e); process.exit(1); });
