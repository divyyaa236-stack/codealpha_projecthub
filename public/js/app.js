import { ApiClient } from './api.js';
import { loadSession, saveSession, clearSession } from './session.js';
import { ProjectHubUi } from './ui.js';

let session = loadSession();
let registering = false;
let activeProjectId = null;
let activeTaskId = null;
let allProjects = [];
let members = [];
let memberNames = new Map();
let boardColumns = [];
let boardTasks = [];
let searchQuery = '';
let switcherFilter = 'all';
let projectSocket = null;
let subscribedProjectId = null;
let sortableInstances = [];

const ui = new ProjectHubUi();
const api = new ApiClient(
  () => session,
  nextSession => {
    session = nextSession;
    if (nextSession) saveSession(nextSession);
    else clearSession();
  },
  () => {
    session = null;
    clearSession();
    showAuth();
    toast('Your session expired. Please sign in again.');
  }
);

function toast(message) {
  ui.showToast(message);
}

function getUserDisplayName() {
  const email = session?.user?.email || '';
  return session?.user?.display_name || email.split('@')[0] || 'there';
}

function buildMemberNameMap(rows) {
  const names = new Map();
  rows.forEach(member => {
    const profile = member.profiles || {};
    const email = profile.email || member.email || (member.user_id === session?.user?.id ? session.user.email : '');
    const displayName = typeof profile.display_name === 'string' ? profile.display_name.trim() : '';
    names.set(member.user_id, displayName || email?.split('@')[0] || 'Unknown member');
  });
  if (session?.user?.id && !names.has(session.user.id)) {
    const displayName = typeof session.user.display_name === 'string' ? session.user.display_name.trim() : '';
    names.set(session.user.id, displayName || session.user.email?.split('@')[0] || 'Unknown member');
  }
  return names;
}

function memberDisplayName(userId) {
  const name = memberNames.get(userId);
  if (name && name !== 'Unknown member') return name;
  if (userId === session?.user?.id) return 'You';
  return 'Unknown member';
}

function updateAvatar() {
  const name = getUserDisplayName();
  const initials = name.slice(0, 2).toUpperCase();
  document.querySelector('#avatar-button').textContent = initials;
  document.querySelector('#quickstart-greeting').textContent = `Hey ${name}, what would you like to accomplish?`;
}

function setActiveNav(navName) {
  document.querySelectorAll('.bottom-nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === navName);
  });
}

function showView(view) {
  document.querySelector('#quickstart-view').hidden = view !== 'quickstart';
  document.querySelector('#board-view').hidden = view !== 'board';
  setActiveNav(view);
}

async function loadProjects() {
  try {
    allProjects = await api.request('/api/projects');
    if (allProjects.length === 0) {
      showView('quickstart');
    } else if (!activeProjectId || !allProjects.some(p => p.id === activeProjectId)) {
      await openProject(allProjects[0].id);
    } else {
      await openProject(activeProjectId);
    }
  } catch (error) {
    toast(error.message);
  }
}

async function openProject(projectId) {
  try {
    activeProjectId = projectId;
    subscribeRealtime(projectId);
    const [project, boards, tasks, membersData] = await Promise.all([
      api.request(`/api/projects/${projectId}`),
      api.request(`/api/projects/${projectId}/boards`),
      api.request(`/api/projects/${projectId}/tasks`),
      api.request(`/api/projects/${projectId}/members`),
    ]);
    members = membersData;
    memberNames = buildMemberNameMap(members);
    boardColumns = boards.flatMap(b => b.columns || []).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    boardTasks = [...tasks].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    document.querySelector('#board-title-text').textContent = project.name;
    showView('board');
    renderBoard(boardTasks);
    renderMembers(members);
  } catch (error) {
    toast(error.message);
  }
}

function destroySortables() {
  sortableInstances.forEach(s => s.destroy());
  sortableInstances = [];
}

function renderBoard(tasks) {
  destroySortables();
  const board = document.querySelector('#board');
  board.replaceChildren();

  const columns = boardColumns.length
    ? boardColumns
    : [
        { id: 'todo', name: 'To Do' },
        { id: 'in_progress', name: 'In Progress' },
        { id: 'completed', name: 'Completed' },
      ];

  const query = searchQuery.trim().toLowerCase();

  columns.forEach(column => {
    const colTasks = tasks.filter(t => {
      const inCol = t.column_id === column.id || (!t.column_id && column.name === 'To Do');
      if (!inCol) return false;
      if (!query) return true;
      return (t.title || '').toLowerCase().includes(query) || (t.description || '').toLowerCase().includes(query);
    });

    const listEl = document.createElement('section');
    listEl.className = 'board-list';
    listEl.dataset.columnId = column.id;

    // Header
    const header = document.createElement('div');
    header.className = 'list-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'list-title-wrap';

    const titleEl = document.createElement('h3');
    titleEl.className = 'list-title';
    titleEl.textContent = column.name;
    titleEl.tabIndex = 0;
    titleEl.addEventListener('click', () => startInlineRename(titleEl, column));

    const countEl = document.createElement('span');
    countEl.className = 'list-count';
    countEl.textContent = String(colTasks.length);

    titleWrap.append(titleEl, countEl);

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'icon-btn';
    menuBtn.setAttribute('aria-label', 'Delete list');
    menuBtn.title = 'Delete list';
    menuBtn.textContent = '×';
    menuBtn.addEventListener('click', async () => {
      if (!confirm(`Delete list "${column.name}"?`)) return;
      try {
        await api.request(`/api/projects/${activeProjectId}/columns/${column.id}`, { method: 'DELETE' });
        await openProject(activeProjectId);
      } catch (error) {
        toast(error.message);
      }
    });

    header.append(titleWrap, menuBtn);

    // Cards container
    const cardsEl = document.createElement('div');
    cardsEl.className = 'list-cards';
    cardsEl.dataset.columnId = column.id;

    colTasks.forEach(task => {
      cardsEl.append(createCardElement(task));
    });

    // Footer (+ Add a card)
    const footer = document.createElement('div');
    footer.className = 'list-footer';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn add-card-btn';
    addBtn.textContent = '+ Add a card';
    addBtn.addEventListener('click', () => openAddCardComposer(listEl, column.id));
    footer.append(addBtn);

    listEl.append(header, cardsEl, footer);
    board.append(listEl);

    if (window.Sortable) {
      sortableInstances.push(
        new window.Sortable(cardsEl, {
          group: 'board-cards',
          animation: 150,
          delay: 150,
          delayOnTouchOnly: true,
          ghostClass: 'card-ghost',
          onEnd: async evt => {
            const toColumnId = evt.to.dataset.columnId;
            const fromColumnId = evt.from.dataset.columnId;
            if (!toColumnId) return;
            if (toColumnId === fromColumnId && evt.oldIndex === evt.newIndex) return;
            const items = [];
            [...evt.to.querySelectorAll('.task-card')].forEach((el, idx) => {
              items.push({ taskId: el.dataset.taskId, columnId: toColumnId, position: idx });
            });
            if (fromColumnId && fromColumnId !== toColumnId) {
              [...evt.from.querySelectorAll('.task-card')].forEach((el, idx) => {
                items.push({ taskId: el.dataset.taskId, columnId: fromColumnId, position: idx });
              });
            }
            if (!items.length) return;
            updateListCounts();
            try {
              await api.request(`/api/projects/${activeProjectId}/tasks/reorder`, {
                method: 'PATCH',
                body: JSON.stringify({ items }),
              });
              items.forEach(item => {
                const t = boardTasks.find(x => x.id === item.taskId);
                if (t) {
                  t.column_id = item.columnId;
                  t.position = item.position;
                }
              });
            } catch (error) {
              toast(error.message);
              openProject(activeProjectId);
            }
          },
        })
      );
    }
  });

  // "+ Add another list"
  const addListWrap = document.createElement('div');
  addListWrap.className = 'add-list-wrap';
  const addListBtn = document.createElement('button');
  addListBtn.type = 'button';
  addListBtn.className = 'btn add-list-btn';
  addListBtn.textContent = '+ Add another list';
  addListBtn.addEventListener('click', () => openAddListComposer(addListWrap));
  addListWrap.append(addListBtn);
  board.append(addListWrap);

  if (window.Sortable) {
    sortableInstances.push(
      new window.Sortable(board, {
        animation: 150,
        handle: '.list-header',
        draggable: '.board-list',
        delay: 150,
        delayOnTouchOnly: true,
        onEnd: async evt => {
          if (evt.oldIndex === evt.newIndex) return;
          const items = [...board.querySelectorAll('.board-list')].map((el, idx) => ({
            columnId: el.dataset.columnId,
            position: idx,
          }));
          if (!items.length) return;
          try {
            await api.request(`/api/projects/${activeProjectId}/columns/reorder`, {
              method: 'PATCH',
              body: JSON.stringify({ items }),
            });
            items.forEach(item => {
              const col = boardColumns.find(c => c.id === item.columnId);
              if (col) col.position = item.position;
            });
          } catch (error) {
            toast(error.message);
            openProject(activeProjectId);
          }
        },
      })
    );
  }
}

function updateListCounts() {
  document.querySelectorAll('.board-list').forEach(listEl => {
    const count = listEl.querySelectorAll('.task-card').length;
    const badge = listEl.querySelector('.list-count');
    if (badge) badge.textContent = String(count);
  });
}

function createCardElement(task) {
  const card = document.createElement('article');
  card.className = 'task-card';
  card.dataset.taskId = task.id;
  card.tabIndex = 0;

  if (task.priority === 'high' || task.priority === 'urgent') {
    const cover = document.createElement('div');
    cover.className = `card-cover priority-${task.priority}`;
    card.append(cover);
  }

  const title = document.createElement('h4');
  title.className = 'card-title';
  title.textContent = task.title;
  card.append(title);

  const badges = document.createElement('div');
  badges.className = 'card-badges';

  if (task.due_date) {
    const due = new Date(task.due_date);
    const overdue = due.getTime() < Date.now() && task.status !== 'completed';
    const dueBadge = document.createElement('span');
    dueBadge.className = `badge${overdue ? ' overdue' : ''}`;
    dueBadge.textContent = due.toLocaleDateString();
    badges.append(dueBadge);
  }

  if (task.description) {
    const descBadge = document.createElement('span');
    descBadge.className = 'badge';
    descBadge.title = 'Has description';
    descBadge.textContent = '≡';
    badges.append(descBadge);
  }

  if (task.assignee_id) {
    const label = memberDisplayName(task.assignee_id);
    const assigneeBadge = document.createElement('span');
    assigneeBadge.className = 'badge assignee-badge';
    assigneeBadge.title = `Assigned to ${label}`;
    assigneeBadge.textContent = label;
    badges.append(assigneeBadge);
  }

  if (badges.children.length > 0) {
    card.append(badges);
  }

  card.addEventListener('click', () => openTask(task));
  card.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openTask(task);
    }
  });
  return card;
}

function startInlineRename(titleEl, column) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'list-title-input';
  input.value = column.name;
  titleEl.replaceWith(input);
  input.focus();
  input.select();

  const finish = async () => {
    const next = input.value.trim();
    if (next && next !== column.name) {
      try {
        await api.request(`/api/projects/${activeProjectId}/columns/${column.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: next }),
        });
        column.name = next;
      } catch (error) {
        toast(error.message);
      }
    }
    titleEl.textContent = column.name;
    input.replaceWith(titleEl);
  };

  input.addEventListener('blur', finish);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') finish();
    if (e.key === 'Escape') {
      input.value = column.name;
      finish();
    }
  });
}

function openAddCardComposer(listEl, columnId) {
  const footer = listEl.querySelector('.list-footer');
  if (footer.querySelector('.inline-composer')) return;
  const addBtn = footer.querySelector('.add-card-btn');
  addBtn.hidden = true;

  const composer = document.createElement('div');
  composer.className = 'inline-composer';
  const textarea = document.createElement('textarea');
  textarea.rows = 2;
  textarea.placeholder = 'Enter a title for this card...';

  const actions = document.createElement('div');
  actions.className = 'inline-composer-actions';
  const submit = document.createElement('button');
  submit.type = 'button';
  submit.className = 'btn btn-primary';
  submit.textContent = 'Add card';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'icon-btn';
  cancel.textContent = '×';
  cancel.setAttribute('aria-label', 'Cancel');

  const close = () => {
    composer.remove();
    addBtn.hidden = false;
  };

  const save = async () => {
    const title = textarea.value.trim();
    if (!title) return;
    submit.disabled = true;
    try {
      await api.request(`/api/projects/${activeProjectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ column_id: columnId, title, priority: 'medium', status: 'todo' }),
      });
      close();
      await openProject(activeProjectId);
    } catch (error) {
      toast(error.message);
      submit.disabled = false;
    }
  };

  submit.addEventListener('click', save);
  cancel.addEventListener('click', close);
  textarea.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      close();
    }
  });

  actions.append(submit, cancel);
  composer.append(textarea, actions);
  footer.append(composer);
  textarea.focus();
}

function openAddListComposer(wrap) {
  if (wrap.querySelector('.inline-composer')) return;
  const btn = wrap.querySelector('.add-list-btn');
  btn.hidden = true;

  const composer = document.createElement('div');
  composer.className = 'inline-composer';
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Enter list title...';

  const actions = document.createElement('div');
  actions.className = 'inline-composer-actions';
  const submit = document.createElement('button');
  submit.type = 'button';
  submit.className = 'btn btn-primary';
  submit.textContent = 'Add list';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'icon-btn';
  cancel.textContent = '×';

  const close = () => {
    composer.remove();
    btn.hidden = false;
  };

  const save = async () => {
    const name = input.value.trim();
    if (!name) return;
    submit.disabled = true;
    try {
      await api.request(`/api/projects/${activeProjectId}/columns`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      close();
      await openProject(activeProjectId);
    } catch (error) {
      toast(error.message);
      submit.disabled = false;
    }
  };

  submit.addEventListener('click', save);
  cancel.addEventListener('click', close);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') save();
    if (e.key === 'Escape') close();
  });

  actions.append(submit, cancel);
  composer.append(input, actions);
  wrap.append(composer);
  input.focus();
}

async function openTask(task) {
  activeTaskId = task.id;
  document.querySelector('#task-dialog-title').textContent = task.title || 'Card details';
  const role = members.find(m => m.user_id === session?.user?.id)?.role;
  const form = document.querySelector('#task-form');
  setTaskOptions();
  form.elements.taskId.value = task.id;
  form.elements.title.value = task.title || '';
  form.elements.description.value = task.description || '';
  form.elements.columnId.value = task.column_id || '';
  form.elements.priority.value = task.priority || 'medium';
  form.elements.status.value = task.status || 'todo';
  form.elements.assigneeId.value = task.assignee_id || '';
  if (task.due_date) {
    const date = new Date(task.due_date);
    form.elements.dueDate.value = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  } else {
    form.elements.dueDate.value = '';
  }

  const canEdit = role !== 'member' || task.assignee_id === session?.user?.id;
  for (const field of form.elements) {
    if (field.name && field.name !== 'taskId') field.disabled = !canEdit;
  }
  form.querySelector('button[type="submit"]').disabled = !canEdit;
  document.querySelector('#delete-task-button').hidden = !['owner', 'admin'].includes(role);
  document.querySelector('#task-dialog').showModal();
  await refreshComments();
}

async function refreshComments() {
  if (!activeProjectId || !activeTaskId) return;
  try {
    const comments = await api.request(`/api/projects/${activeProjectId}/tasks/${activeTaskId}/comments`);
    const list = document.querySelector('#comment-list');
    list.replaceChildren();
    comments.forEach(comment => {
      const item = document.createElement('article');
      item.className = 'comment-item';
      const author = document.createElement('strong');
      author.textContent = memberDisplayName(comment.author_id);
      const text = document.createElement('p');
      text.className = 'comment-text';
      text.textContent = comment.content;
      const time = document.createElement('small');
      time.textContent = new Date(comment.created_at).toLocaleString();
      item.append(author, text, time);
      const role = members.find(member => member.user_id === session?.user?.id)?.role;
      if (comment.author_id === session?.user?.id) {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'btn btn-link comment-delete-button';
        deleteButton.textContent = 'Delete';
        deleteButton.setAttribute('aria-label', 'Delete comment');
        deleteButton.addEventListener('click', async () => {
          if (!confirm('Delete this comment?')) return;
          try {
            await api.request(`/api/tasks/${activeTaskId}/comments/${comment.id}`, { method: 'DELETE' });
            await refreshComments();
          } catch (error) {
            toast(error.message);
          }
        });
        item.append(deleteButton);
      }
      list.append(item);
    });
  } catch (error) {
    toast(error.message);
  }
}

function setTaskOptions() {
  const columnSelect = document.querySelector('[name="columnId"]');
  columnSelect.replaceChildren();
  boardColumns.forEach(column => {
    const option = document.createElement('option');
    option.value = column.id;
    option.textContent = column.name;
    columnSelect.append(option);
  });
  const assigneeSelect = document.querySelector('[name="assigneeId"]');
  assigneeSelect.replaceChildren();
  const unassigned = document.createElement('option');
  unassigned.value = '';
  unassigned.textContent = 'Unassigned';
  assigneeSelect.append(unassigned);
  members.forEach(member => {
    const option = document.createElement('option');
    option.value = member.user_id;
    option.textContent = memberDisplayName(member.user_id);
    assigneeSelect.append(option);
  });
}

function renderMembers(rows) {
  const list = document.querySelector('#member-list');
  const actorRole = rows.find(m => m.user_id === session?.user?.id)?.role;
  document.querySelector('#delete-project-button').hidden = actorRole !== 'owner';
  document.querySelector('#invitation-form').hidden = !['owner', 'admin'].includes(actorRole);
  list.replaceChildren();
  rows.forEach(member => {
    const row = document.createElement('div');
    row.className = 'member-row';
    const name = document.createElement('div');
    name.textContent = memberDisplayName(member.user_id);
    const role = document.createElement('select');
    role.className = 'field-select';
    role.setAttribute('aria-label', 'Member role');
    ['owner', 'admin', 'member'].forEach(value => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value[0].toUpperCase() + value.slice(1);
      option.selected = member.role === value;
      role.append(option);
    });
    role.disabled = member.role === 'owner' || actorRole !== 'owner';
    role.addEventListener('change', async () => {
      try {
        await api.request(`/api/projects/${activeProjectId}/members/${member.user_id}/role`, {
          method: 'PATCH',
          body: JSON.stringify({ role: role.value }),
        });
        toast('Role updated');
        openProject(activeProjectId);
      } catch (error) {
        toast(error.message);
        openProject(activeProjectId);
      }
    });
    row.append(name, role);
    list.append(row);
  });
}

function openSwitcher() {
  renderSwitcherTiles();
  document.querySelector('#switcher-dialog').showModal();
}

function renderSwitcherTiles() {
  const q = document.querySelector('#switcher-search').value.trim().toLowerCase();
  const filtered = allProjects.filter(p => {
    if (q && !p.name.toLowerCase().includes(q)) return false;
    if (switcherFilter === 'owned') return p.owner_id === session?.user?.id;
    if (switcherFilter === 'shared') return p.owner_id !== session?.user?.id;
    return true;
  });

  const makeTile = project => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'board-tile';
    const color = document.createElement('div');
    color.className = 'board-tile-color';
    const name = document.createElement('div');
    name.className = 'board-tile-name';
    name.textContent = project.name;
    btn.append(color, name);
    btn.addEventListener('click', () => {
      document.querySelector('#switcher-dialog').close();
      openProject(project.id);
    });
    return btn;
  };

  const recent = document.querySelector('#switcher-recent');
  const workspace = document.querySelector('#switcher-workspace');
  recent.replaceChildren(...filtered.slice(0, 2).map(makeTile));
  workspace.replaceChildren(...filtered.map(makeTile));
}

function showLanding() {
  if (projectSocket) {
    projectSocket.close();
    projectSocket = null;
  }
  activeProjectId = null;
  activeTaskId = null;
  members = [];
  memberNames.clear();
  boardColumns = [];
  document.querySelector('#landing-view').hidden = false;
  document.querySelector('#auth-view').hidden = true;
  document.querySelector('#dashboard-view').hidden = true;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

function showAuth() {
  if (projectSocket) {
    projectSocket.close();
    projectSocket = null;
  }
  activeProjectId = null;
  activeTaskId = null;
  members = [];
  memberNames.clear();
  boardColumns = [];
  document.querySelector('#landing-view').hidden = true;
  document.querySelector('#auth-view').hidden = false;
  document.querySelector('#dashboard-view').hidden = true;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

function showDashboard() {
  document.querySelector('#landing-view').hidden = true;
  document.querySelector('#auth-view').hidden = true;
  document.querySelector('#dashboard-view').hidden = false;
  updateAvatar();
  refreshNotificationBadge();
}

async function refreshNotificationBadge() {
  try {
    const notifications = await api.request('/api/notifications');
    const unread = notifications.filter(n => !n.read_at).length;
    const badge = document.querySelector('#notifications-badge');
    if (badge) {
      badge.textContent = String(unread);
      badge.hidden = unread === 0;
    }
  } catch {}
}

// Auth listeners
document.querySelector('#auth-form').addEventListener('submit', async event => {
  event.preventDefault();
  const email = document.querySelector('#email').value.trim();
  const password = document.querySelector('#password').value;
  const submitButton = document.querySelector('#login-button');
  if (submitButton.disabled) return; // Prevent duplicate submissions
  const originalText = submitButton.textContent;
  submitButton.disabled = true;
  submitButton.textContent = registering ? 'Creating account...' : 'Signing in...';
  try {
    const result = await api.request(registering ? '/api/auth/register' : '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, display_name: registering ? email.split('@')[0] : undefined }),
    });
    if (registering) {
      registering = false;
      document.querySelector('#login-button').textContent = 'Sign in';
      document.querySelector('#register-button').textContent = 'Create account';
      if (result.session) {
        session = { ...result.session, user: result.user };
        saveSession(session);
        toast('Account created successfully.');
        showDashboard();
        await loadProjects();
      } else {
        toast('Account created. Verify your email before signing in.');
      }
    } else {
      session = { ...result.session, user: result.user };
      saveSession(session);
      toast('Signed in successfully.');
      showDashboard();
      await loadProjects();
    }
  } catch (error) {
    toast(error.message);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = originalText;
  }
});

document.querySelector('#register-button').addEventListener('click', () => {
  registering = !registering;
  document.querySelector('#login-button').textContent = registering ? 'Create account' : 'Sign in';
  document.querySelector('#register-button').textContent = registering ? 'Back to sign in' : 'Create account';
});

function openAuth(registerMode = false) {
  registering = registerMode;
  document.querySelector('#login-button').textContent = registering ? 'Create account' : 'Sign in';
  document.querySelector('#register-button').textContent = registering ? 'Back to sign in' : 'Create account';
  showAuth();
}

document.querySelector('#landing-get-started').addEventListener('click', () => openAuth(true));
document.querySelector('#hero-get-started').addEventListener('click', () => openAuth(true));
document.querySelector('#landing-get-started-2').addEventListener('click', () => openAuth(true));
document.querySelector('#landing-signin').addEventListener('click', (e) => { e.preventDefault(); openAuth(false); });
document.querySelector('#hero-signin').addEventListener('click', (e) => { e.preventDefault(); openAuth(false); });
document.querySelector('#landing-signin-2').addEventListener('click', (e) => { e.preventDefault(); openAuth(false); });
document.querySelector('#footer-signin').addEventListener('click', (e) => { e.preventDefault(); openAuth(false); });

document.querySelector('#logout-button').addEventListener('click', async () => {
  try {
    await api.request('/api/auth/logout', { method: 'POST' });
  } catch (error) {
    toast(error.message);
  } finally {
    session = null;
    clearSession();
    showAuth();
  }
});

// Top bar & Navigation
document.querySelector('#app-grid-button').addEventListener('click', openSwitcher);
document.querySelector('#board-title-button').addEventListener('click', openSwitcher);
document.querySelector('#logo-home-link').addEventListener('click', e => {
  e.preventDefault();
  showView('quickstart');
});
document.querySelector('#global-search').addEventListener('input', e => {
  searchQuery = e.target.value;
  renderBoard(boardTasks);
});
document.querySelector('#mobile-search-button').addEventListener('click', openSwitcher);

document.querySelector('#avatar-button').addEventListener('click', () => {
  const menu = document.querySelector('#avatar-menu');
  const next = !menu.hidden;
  menu.hidden = next;
  document.querySelector('#avatar-button').setAttribute('aria-expanded', String(!next));
});

document.addEventListener('click', e => {
  const wrap = document.querySelector('.avatar-wrap');
  if (wrap && !wrap.contains(e.target)) {
    document.querySelector('#avatar-menu').hidden = true;
  }
});

document.querySelectorAll('.bottom-nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const nav = btn.dataset.nav;
    if (nav === 'board') {
      if (activeProjectId) showView('board');
      else if (allProjects.length) openProject(allProjects[0].id);
      else showView('quickstart');
    } else if (nav === 'quickstart') {
      showView('quickstart');
    } else if (nav === 'notifications') {
      document.querySelector('#notifications-button').click();
    } else if (nav === 'profile') {
      document.querySelector('#profile-button').click();
    }
  });
});

// Quick-start
document.querySelector('#quickstart-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = document.querySelector('#quickstart-input').value.trim();
  if (!name) return;
  try {
    const project = await api.request('/api/projects', { method: 'POST', body: JSON.stringify({ name }) });
    document.querySelector('#quickstart-input').value = '';
    await loadProjects();
    await openProject(project.id);
  } catch (error) {
    toast(error.message);
  }
});

document.querySelectorAll('.template-card').forEach(card => {
  card.addEventListener('click', async () => {
    try {
      const project = await api.request('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name: card.dataset.template }),
      });
      await loadProjects();
      await openProject(project.id);
    } catch (error) {
      toast(error.message);
    }
  });
});

document.querySelector('#skip-manual-board').addEventListener('click', () => {
  document.querySelector('#project-dialog').showModal();
});

// Board header actions
document.querySelector('#board-share-button').addEventListener('click', () => {
  document.querySelector('#share-dialog').showModal();
});

document.querySelector('#board-menu-button').addEventListener('click', async () => {
  if (!activeProjectId) return;
  try {
    const project = await api.request(`/api/projects/${activeProjectId}`);
    const form = document.querySelector('#edit-project-form');
    form.elements.name.value = project.name || '';
    form.elements.description.value = project.description || '';
    document.querySelector('#edit-project-dialog').showModal();
  } catch (error) {
    toast(error.message);
  }
});

// Switcher search & chips
document.querySelector('#switcher-search').addEventListener('input', renderSwitcherTiles);
document.querySelectorAll('#switcher-chips .chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('#switcher-chips .chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    switcherFilter = chip.dataset.filter;
    renderSwitcherTiles();
  });
});

// Dialogs: close buttons & overlay click
document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => document.querySelector(`#${btn.dataset.close}`).close());
});
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
});

// Create/Edit/Delete Project
document.querySelector('#create-project-button').addEventListener('click', () => document.querySelector('#project-dialog').showModal());
document.querySelector('#project-form').addEventListener('submit', async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  try {
    const project = await api.request('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name: form.get('name'), description: form.get('description') }),
    });
    formElement.reset();
    document.querySelector('#project-dialog').close();
    await loadProjects();
    openProject(project.id);
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#edit-project-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    await api.request(`/api/projects/${activeProjectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: form.get('name'), description: form.get('description') }),
    });
    document.querySelector('#edit-project-dialog').close();
    await Promise.all([openProject(activeProjectId), loadProjects()]);
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#delete-project-button').addEventListener('click', async () => {
  if (!confirm('Delete this board and all of its data?')) return;
  try {
    await api.request(`/api/projects/${activeProjectId}`, { method: 'DELETE' });
    activeProjectId = null;
    document.querySelector('#edit-project-dialog').close();
    await loadProjects();
  } catch (error) {
    toast(error.message);
  }
});

// Task form & comments
document.querySelector('#task-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const taskId = form.get('taskId');
  const body = {
    column_id: form.get('columnId'),
    title: form.get('title'),
    description: form.get('description'),
    priority: form.get('priority'),
    status: form.get('status'),
    due_date: form.get('dueDate') ? new Date(form.get('dueDate')).toISOString() : null,
    assignee_id: form.get('assigneeId') || null,
  };
  try {
    await api.request(taskId ? `/api/projects/${activeProjectId}/tasks/${taskId}` : `/api/projects/${activeProjectId}/tasks`, {
      method: taskId ? 'PATCH' : 'POST',
      body: JSON.stringify(body),
    });
    document.querySelector('#task-dialog').close();
    openProject(activeProjectId);
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#delete-task-button').addEventListener('click', async () => {
  if (!activeTaskId || !confirm('Delete this card?')) return;
  try {
    await api.request(`/api/projects/${activeProjectId}/tasks/${activeTaskId}`, { method: 'DELETE' });
    document.querySelector('#task-dialog').close();
    openProject(activeProjectId);
  } catch (error) {
    toast(error.message);
  }
});

const postInlineComment = async () => {
  const input = document.querySelector('#inline-comment-input');
  const content = input.value.trim();
  if (!content || !activeTaskId) return;
  try {
    await api.request(`/api/tasks/${activeTaskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    input.value = '';
    await refreshComments();
  } catch (error) {
    toast(error.message);
  }
};
document.querySelector('#inline-comment-submit').addEventListener('click', postInlineComment);
document.querySelector('#inline-comment-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    postInlineComment();
  }
});

// Invitations, Profile, Notifications
document.querySelector('#invitation-form').addEventListener('submit', async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  try {
    const invitation = await api.request(`/api/projects/${activeProjectId}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ email: form.get('email') }),
    });
    formElement.reset();
    document.querySelector('#invitation-token').value = invitation.token;
    document.querySelector('#invitation-token-panel').hidden = false;
    toast('Invitation created.');
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#copy-invitation-token').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(document.querySelector('#invitation-token').value);
    toast('Invitation token copied');
  } catch {
    toast('Copy unavailable.');
  }
});

document.querySelector('#profile-button').addEventListener('click', async () => {
  document.querySelector('#avatar-menu').hidden = true;
  try {
    const profile = await api.request('/api/auth/profile');
    const form = document.querySelector('#profile-form');
    form.elements.displayName.value = profile?.display_name || '';
    form.elements.avatarUrl.value = profile?.avatar_url || '';
    document.querySelector('#profile-dialog').showModal();
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const body = { display_name: form.get('displayName'), avatar_url: form.get('avatarUrl') || null };
  try {
    const profile = await api.request('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(body) });
    if (!profile || typeof profile.display_name !== 'string') {
      throw new Error('The saved profile was not returned by the server.');
    }
    session = {
      ...session,
      user: {
        ...session.user,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
      },
    };
    saveSession(session);
    updateAvatar();
    members = members.map(member => member.user_id === session.user.id
      ? {
          ...member,
          profiles: {
            ...(member.profiles || {}),
            id: session.user.id,
            display_name: session.user.display_name,
            avatar_url: session.user.avatar_url,
          },
        }
      : member);
    memberNames = buildMemberNameMap(members);
    if (activeProjectId) {
      renderBoard(boardTasks);
      renderMembers(members);
      if (document.querySelector('#task-dialog').open) {
        setTaskOptions();
        await refreshComments();
      }
    }
    document.querySelector('#profile-dialog').close();
    toast('Profile updated');
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#accept-invitation-button').addEventListener('click', () => {
  document.querySelector('#avatar-menu').hidden = true;
  document.querySelector('#accept-invitation-dialog').showModal();
});

document.querySelector('#accept-invitation-form').addEventListener('submit', async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  try {
    const result = await api.request('/api/projects/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token: form.get('token') }),
    });
    formElement.reset();
    document.querySelector('#accept-invitation-dialog').close();
    await loadProjects();
    if (result.project_id) openProject(result.project_id);
    toast('Invitation accepted');
  } catch (error) {
    toast(error.message);
  }
});

document.querySelector('#notifications-button').addEventListener('click', async () => {
  try {
    const notifications = await api.request('/api/notifications');
    const list = document.querySelector('#notification-list');
    list.replaceChildren();
    if (!notifications.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No notifications';
      list.append(empty);
    }
    notifications.forEach(notification => {
      const item = document.createElement('article');
      item.className = `notification-item${notification.read_at ? '' : ' unread'}`;
      const title = document.createElement('strong');
      title.textContent = notification.title;
      const body = document.createElement('p');
      body.textContent = notification.body || '';
      item.append(title, body);
      if (!notification.read_at) {
        const read = document.createElement('button');
        read.type = 'button';
        read.className = 'btn btn-secondary';
        read.textContent = 'Mark read';
        read.addEventListener('click', async () => {
          try {
            await api.request(`/api/notifications/${notification.id}/read`, { method: 'PATCH' });
            item.remove();
            refreshNotificationBadge();
          } catch (error) {
            toast(error.message);
          }
        });
        item.append(read);
      }
      list.append(item);
    });
    document.querySelector('#notifications-dialog').showModal();
  } catch (error) {
    toast(error.message);
  }
});

function subscribeRealtime(projectId) {
  if (projectSocket && subscribedProjectId === projectId && projectSocket.readyState <= 1) {
    return;
  }
  if (projectSocket) {
    projectSocket.close();
    projectSocket = null;
  }
  subscribedProjectId = projectId;
  if (!session?.access_token) return;
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  projectSocket = new WebSocket(`${protocol}://${location.host}/`);
  projectSocket.addEventListener('open', () => projectSocket.send(JSON.stringify({ type: 'authenticate', token: session.access_token })));
  projectSocket.addEventListener('message', event => {
    try {
      const message = JSON.parse(event.data);
      if (message.type === 'authenticated') {
        projectSocket.send(JSON.stringify({ type: 'subscribe', projectId }));
        return;
      }
      if (['task.created', 'task.updated', 'task.deleted', 'comment.created', 'column.updated'].includes(message.type) && activeProjectId) {
        openProject(activeProjectId);
        refreshNotificationBadge();
        if (message.type === 'comment.created' && document.querySelector('#task-dialog')?.open && activeTaskId) {
          refreshComments();
        }
      }
    } catch {}
  });
}

// Init
(async () => {
  if (!session?.access_token) {
    showLanding();
    return;
  }
  try {
    const current = await api.request('/api/auth/session');
    session = { ...session, user: current.user };
    saveSession(session);
    showDashboard();
    await loadProjects();
  } catch (error) {
    if (!session || error?.status === 401) {
      session = null;
      clearSession();
      showAuth();
      return;
    }
    showLanding();
    toast('Could not restore your session. Check your connection and try again.');
  }
})();
