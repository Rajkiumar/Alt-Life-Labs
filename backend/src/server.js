const express = require('express');
const cors = require('cors');
const {
  STATUSES,
  PRIORITIES,
  buildTask,
  buildAnalytics,
  buildTaskSummary,
  createUser,
  createActivityEntry,
  findUserByCredentials,
  getPublicUser,
  getDueReminderState,
  loadBoard,
  saveBoard,
} = require('./store');
const { randomUUID } = require('node:crypto');

const app = express();
const port = Number(process.env.PORT || 3001);
const sessionTokens = new Map();

app.use(cors());
app.use(express.json());

let boardPromise = loadBoard();

function findTaskIndex(board, id) {
  return board.tasks.findIndex((task) => task.id === id);
}

function createSession(user) {
  const token = randomUUID();
  const publicUser = getPublicUser(user);
  sessionTokens.set(token, publicUser);
  return { token, user: publicUser };
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'altshift-kanban-backend', timestamp: new Date().toISOString() });
});

app.get('/api/meta', (req, res) => {
  res.json({ statuses: STATUSES, priorities: PRIORITIES });
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '').trim();
  const user = findUserByCredentials(username, password);

  if (!user) {
    return res.status(401).json({ message: 'Invalid username or password.' });
  }

  res.json(createSession(user));
});

app.post('/api/auth/register', (req, res, next) => {
  try {
    const user = createUser(req.body);
    res.status(201).json(createSession(user));
  } catch (error) {
    next(error);
  }
});

app.get('/api/auth/me', (req, res, next) => {
  try {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.get('x-auth-token');
    const user = token ? sessionTokens.get(token) : null;

    if (!user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }

    res.json({ user });
  } catch (error) {
    next(error);
  }
});

function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.get('x-auth-token');
  const user = token ? sessionTokens.get(token) : null;

  if (!user) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  req.user = user;
  req.token = token;
  next();
}

app.use('/api', requireAuth);

app.post('/api/auth/logout', (req, res) => {
  if (req.token) {
    sessionTokens.delete(req.token);
  }
  res.status(204).end();
});

app.get('/api/board', async (req, res, next) => {
  try {
    const board = await boardPromise;
    res.json(board);
  } catch (error) {
    next(error);
  }
});

app.get('/api/analytics', async (req, res, next) => {
  try {
    const board = await boardPromise;
    res.json(buildAnalytics(board));
  } catch (error) {
    next(error);
  }
});

app.get('/api/reminders', async (req, res, next) => {
  try {
    const board = await boardPromise;
    const reminders = board.tasks
      .map((task) => ({ ...buildTaskSummary(task), reminderState: getDueReminderState(task.dueDate) }))
      .filter((task) => task.reminderState !== 'none');

    res.json({ reminders });
  } catch (error) {
    next(error);
  }
});

app.post('/api/tasks', async (req, res, next) => {
  try {
    const board = await boardPromise;
    const task = buildTask(req.body, { status: 'todo' });
    task.activity = [createActivityEntry('created', req.user.name, 'Created task.')];
    board.tasks.unshift(task);
    await saveBoard(board);
    res.status(201).json(task);
  } catch (error) {
    next(error);
  }
});

app.put('/api/tasks/:id', async (req, res, next) => {
  try {
    const board = await boardPromise;
    const index = findTaskIndex(board, req.params.id);

    if (index === -1) {
      return res.status(404).json({ message: 'Task not found.' });
    }

    const previousTask = board.tasks[index];
    const updatedTask = buildTask(req.body, previousTask);
    updatedTask.comments = previousTask.comments || [];
    updatedTask.activity = [...(previousTask.activity || []), createActivityEntry('updated', req.user.name, 'Updated task details.')];

    if (previousTask.status !== updatedTask.status) {
      updatedTask.activity.push(createActivityEntry('moved', req.user.name, `Changed status from ${previousTask.status} to ${updatedTask.status}.`));
    }

    board.tasks[index] = updatedTask;
    await saveBoard(board);
    res.json(updatedTask);
  } catch (error) {
    next(error);
  }
});

app.post('/api/tasks/:id/comments', async (req, res, next) => {
  try {
    const board = await boardPromise;
    const index = findTaskIndex(board, req.params.id);

    if (index === -1) {
      return res.status(404).json({ message: 'Task not found.' });
    }

    const message = String(req.body?.message ?? '').trim();

    if (!message) {
      return res.status(400).json({ message: 'Comment message is required.' });
    }

    const task = board.tasks[index];
    const comment = {
      id: randomUUID(),
      author: req.user.name,
      message,
      createdAt: new Date().toISOString(),
    };

    task.comments = Array.isArray(task.comments) ? [...task.comments, comment] : [comment];
    task.activity = Array.isArray(task.activity) ? [...task.activity, createActivityEntry('commented', req.user.name, 'Added a comment.')] : [createActivityEntry('commented', req.user.name, 'Added a comment.')];
    task.updatedAt = new Date().toISOString();

    await saveBoard(board);
    res.status(201).json({ comment, task });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/tasks/:id', async (req, res, next) => {
  try {
    const board = await boardPromise;
    const index = findTaskIndex(board, req.params.id);

    if (index === -1) {
      return res.status(404).json({ message: 'Task not found.' });
    }

    board.tasks.splice(index, 1);
    await saveBoard(board);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.use((error, req, res, next) => {
  const isValidationError = [
    'Task title is required.',
    'Username and password are required.',
    'Username is already taken.',
  ].includes(error.message);
  const status = isValidationError ? 400 : 500;
  res.status(status).json({ message: error.message || 'Unexpected server error.' });
});

app.listen(port, () => {
  console.log(`Kanban backend listening on port ${port}`);
});
