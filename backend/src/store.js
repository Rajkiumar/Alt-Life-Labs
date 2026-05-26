const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const STATUSES = ['todo', 'in-progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const REMINDER_WINDOW_DAYS = 3;

const USERS = [
  {
    id: 'admin-1',
    username: 'admin',
    password: 'admin123',
    name: 'AltShift Admin',
    role: 'admin',
  },
];

const seedTasks = [
  {
    title: 'Define submission scope',
    description: 'Document the feature set, validation steps, and delivery checklist.',
    priority: 'high',
    status: 'todo',
    assignee: 'Team',
    dueDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
  },
  {
    title: 'Build Docker workflow',
    description: 'Package frontend and backend as containers and run them with Compose.',
    priority: 'medium',
    status: 'in-progress',
    assignee: 'Dev',
    dueDate: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
  },
  {
    title: 'Capture validation screenshots',
    description: 'Record the working app, the API health check, and the container logs.',
    priority: 'low',
    status: 'done',
    assignee: 'QA',
    dueDate: new Date(Date.now() + 86400000 * 4).toISOString().slice(0, 10),
  },
];

function getDataFile() {
  const baseDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  return {
    baseDir,
    filePath: path.join(baseDir, 'board.json'),
  };
}

function normalizeStatus(value, fallback = 'todo') {
  return STATUSES.includes(value) ? value : fallback;
}

function normalizePriority(value, fallback = 'medium') {
  return PRIORITIES.includes(value) ? value : fallback;
}

function normalizeText(value) {
  return String(value ?? '').trim();
}

function createActivityEntry(type, actor, detail) {
  return {
    id: randomUUID(),
    type,
    actor,
    detail,
    timestamp: new Date().toISOString(),
  };
}

function getDueReminderState(dueDate) {
  if (!dueDate) {
    return 'none';
  }

  const dueTime = new Date(dueDate).getTime();
  if (Number.isNaN(dueTime)) {
    return 'none';
  }

  const diffDays = (dueTime - Date.now()) / 86400000;
  if (diffDays < 0) {
    return 'overdue';
  }

  if (diffDays <= REMINDER_WINDOW_DAYS) {
    return 'due-soon';
  }

  return 'none';
}

function buildTask(payload = {}, existing = {}) {
  const now = new Date().toISOString();
  const title = normalizeText(payload.title ?? existing.title);

  if (!title) {
    throw new Error('Task title is required.');
  }

  return {
    id: existing.id || randomUUID(),
    title,
    description: normalizeText(payload.description ?? existing.description),
    priority: normalizePriority(payload.priority ?? existing.priority),
    status: normalizeStatus(payload.status ?? existing.status),
    assignee: normalizeText(payload.assignee ?? existing.assignee),
    dueDate: normalizeText(payload.dueDate ?? existing.dueDate),
    comments: Array.isArray(existing.comments) ? existing.comments : [],
    activity: Array.isArray(existing.activity) ? existing.activity : [],
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
}

async function ensureBoardFile() {
  const { baseDir, filePath } = getDataFile();
  await fs.mkdir(baseDir, { recursive: true });

  try {
    await fs.access(filePath);
  } catch {
    const board = {
      tasks: seedTasks.map((task) => {
        const builtTask = buildTask(task);
        builtTask.activity = [createActivityEntry('created', 'System', 'Seed task created.')];
        return builtTask;
      }),
    };
    await fs.writeFile(filePath, JSON.stringify(board, null, 2), 'utf8');
  }
}

async function loadBoard() {
  await ensureBoardFile();
  const { filePath } = getDataFile();
  const raw = await fs.readFile(filePath, 'utf8');
  const board = JSON.parse(raw);

  if (!board.tasks || !Array.isArray(board.tasks)) {
    return { tasks: [] };
  }

  return board;
}

async function saveBoard(board) {
  const { filePath } = getDataFile();
  await fs.writeFile(filePath, JSON.stringify(board, null, 2), 'utf8');
}

function buildAnalytics(board) {
  const taskCount = board.tasks.length;
  const completedCount = board.tasks.filter((task) => task.status === 'done').length;
  const overdueTasks = board.tasks.filter((task) => getDueReminderState(task.dueDate) === 'overdue');
  const dueSoonTasks = board.tasks.filter((task) => getDueReminderState(task.dueDate) === 'due-soon');
  const commentsCount = board.tasks.reduce((total, task) => total + (Array.isArray(task.comments) ? task.comments.length : 0), 0);
  const byStatus = STATUSES.reduce((counts, status) => {
    counts[status] = board.tasks.filter((task) => task.status === status).length;
    return counts;
  }, {});

  return {
    taskCount,
    completedCount,
    completionRate: taskCount ? Math.round((completedCount / taskCount) * 100) : 0,
    overdueCount: overdueTasks.length,
    dueSoonCount: dueSoonTasks.length,
    commentsCount,
    byStatus,
    overdueTasks,
    dueSoonTasks,
  };
}

function buildTaskSummary(task) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    assignee: task.assignee,
    commentCount: Array.isArray(task.comments) ? task.comments.length : 0,
    reminderState: getDueReminderState(task.dueDate),
  };
}

function normalizeUsername(username) {
  return normalizeText(username).toLowerCase();
}

function findUserByUsername(username) {
  const normalized = normalizeUsername(username);
  return USERS.find((user) => user.username.toLowerCase() === normalized) || null;
}

function findUserByCredentials(username, password) {
  const normalized = normalizeUsername(username);
  return USERS.find((user) => user.username.toLowerCase() === normalized && user.password === password) || null;
}

function createUser(payload = {}) {
  const username = normalizeUsername(payload.username);
  const password = normalizeText(payload.password);
  const name = normalizeText(payload.name) || username;

  if (!username || !password) {
    throw new Error('Username and password are required.');
  }

  if (findUserByUsername(username)) {
    throw new Error('Username is already taken.');
  }

  const user = {
    id: randomUUID(),
    username,
    password,
    name,
    role: 'member',
  };

  USERS.push(user);
  return user;
}

function getPublicUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
  };
}

module.exports = {
  STATUSES,
  PRIORITIES,
  USERS,
  buildTask,
  buildAnalytics,
  buildTaskSummary,
  createUser,
  createActivityEntry,
  findUserByCredentials,
  findUserByUsername,
  getPublicUser,
  getDueReminderState,
  loadBoard,
  saveBoard,
};
