import { useEffect, useMemo, useState } from 'react';

const STATUS_META = {
  todo: { label: 'Todo', tone: 'sand' },
  'in-progress': { label: 'In Progress', tone: 'amber' },
  done: { label: 'Done', tone: 'mint' },
};

const STATUS_ORDER = ['todo', 'in-progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const STORAGE_KEY = 'altshift-kanban-session';

const emptyForm = {
  title: '',
  description: '',
  priority: 'medium',
  status: 'todo',
  assignee: '',
  dueDate: '',
};

function sortTasks(tasks) {
  return [...tasks].sort((left, right) => {
    const leftTime = left.dueDate ? new Date(left.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const rightTime = right.dueDate ? new Date(right.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    return leftTime - rightTime;
  });
}

function getStoredSession() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

function App() {
  const [board, setBoard] = useState({ tasks: [] });
  const [analytics, setAnalytics] = useState(null);
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [commentText, setCommentText] = useState('');
  const [draggingTaskId, setDraggingTaskId] = useState(null);
  const [dragOverStatus, setDragOverStatus] = useState('');
  const [session, setSession] = useState(getStoredSession());
  const [authForm, setAuthForm] = useState({ name: '', username: 'admin', password: 'admin123' });
  const [authMode, setAuthMode] = useState('login');

  async function apiFetch(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    const token = session?.token;

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    return fetch(path, { ...options, headers });
  }

  async function loadBoard() {
    setLoading(true);
    setError('');

    try {
      const response = await apiFetch('/api/board');
      if (!response.ok) {
        if (response.status === 401) {
          logout();
          return;
        }
        throw new Error('Failed to load board data.');
      }
      const data = await response.json();
      setBoard(data);

      const [analyticsResponse, remindersResponse] = await Promise.all([
        apiFetch('/api/analytics'),
        apiFetch('/api/reminders'),
      ]);

      if (analyticsResponse.ok) {
        setAnalytics(await analyticsResponse.json());
      }

      if (remindersResponse.ok) {
        const reminderBody = await remindersResponse.json();
        setReminders(reminderBody.reminders || []);
      }
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let mounted = true;

    async function bootstrapSession() {
      if (!session?.token) {
        if (mounted) {
          setLoading(false);
        }
        return;
      }

      const profileResponse = await apiFetch('/api/auth/me');
      if (!profileResponse.ok) {
        if (mounted) {
          await logout();
        }
        return;
      }

      const profile = await profileResponse.json();
      if (mounted) {
        setSession((current) => (current ? { ...current, user: profile.user } : current));
        await loadBoard();
      }
    }

    bootstrapSession();

    return () => {
      mounted = false;
    };
  }, [session?.token]);

  const visibleTasks = useMemo(() => {
    const query = search.trim().toLowerCase();

    return sortTasks(
      board.tasks.filter((task) => {
        const text = [task.title, task.description, task.assignee].join(' ').toLowerCase();
        const matchesSearch = !query || text.includes(query);
        const matchesStatus = statusFilter === 'all' || task.status === statusFilter;
        const matchesPriority = priorityFilter === 'all' || task.priority === priorityFilter;
        return matchesSearch && matchesStatus && matchesPriority;
      }),
    );
  }, [board.tasks, search, statusFilter, priorityFilter]);

  const totals = useMemo(() => {
    const counts = { todo: 0, 'in-progress': 0, done: 0 };
    for (const task of board.tasks) {
      counts[task.status] += 1;
    }
    return counts;
  }, [board.tasks]);

  const activeFilters = [
    search.trim(),
    statusFilter !== 'all' ? statusFilter : '',
    priorityFilter !== 'all' ? priorityFilter : '',
  ].filter(Boolean).length;

  const totalTasks = board.tasks.length;

  function clearFilters() {
    setSearch('');
    setStatusFilter('all');
    setPriorityFilter('all');
  }

  function openCreateDialog() {
    setEditingId(null);
    setForm(emptyForm);
    setDialogOpen(true);
  }

  function openEditDialog(task) {
    setEditingId(task.id);
    setForm({
      title: task.title,
      description: task.description || '',
      priority: task.priority,
      status: task.status,
      assignee: task.assignee || '',
      dueDate: task.dueDate || '',
    });
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  }

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function submitTask(event) {
    event.preventDefault();
    setSaving(true);
    setError('');

    const payload = {
      ...form,
      title: form.title.trim(),
      description: form.description.trim(),
      assignee: form.assignee.trim(),
      dueDate: form.dueDate,
    };

    try {
      const response = await apiFetch(editingId ? `/api/tasks/${editingId}` : '/api/tasks', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || 'Unable to save the task.');
      }

      await loadBoard();
      closeDialog();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeTask(task) {
    if (!window.confirm(`Delete "${task.title}"?`)) {
      return;
    }

    setError('');

    try {
      const response = await apiFetch(`/api/tasks/${task.id}`, { method: 'DELETE' });
      if (!response.ok) {
        throw new Error('Unable to delete task.');
      }
      await loadBoard();
      if (selectedTask?.id === task.id) {
        setSelectedTask(null);
      }
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  async function moveTask(task, direction) {
    const currentIndex = STATUS_ORDER.indexOf(task.status);
    const nextStatus = STATUS_ORDER[currentIndex + direction];
    if (!nextStatus) {
      return;
    }

    await updateTaskStatus(task, nextStatus);
  }

  async function updateTaskStatus(task, status) {
    try {
      const response = await apiFetch(`/api/tasks/${task.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...task, status }),
      });

      if (!response.ok) {
        throw new Error('Unable to update task status.');
      }

      await loadBoard();
    } catch (moveError) {
      setError(moveError.message);
    }
  }

  function handleTaskDragStart(taskId) {
    setDraggingTaskId(taskId);
  }

  function handleTaskDragEnd() {
    setDraggingTaskId(null);
    setDragOverStatus('');
  }

  function handleColumnDragOver(status, event) {
    event.preventDefault();
    setDragOverStatus(status);
  }

  async function handleColumnDrop(status, event) {
    event.preventDefault();
    setDragOverStatus('');

    const taskId = event.dataTransfer.getData('text/plain') || draggingTaskId;
    const task = board.tasks.find((item) => item.id === taskId);

    if (!task || task.status === status) {
      setDraggingTaskId(null);
      return;
    }

    setDraggingTaskId(null);
    await updateTaskStatus(task, status);
  }

  async function submitAuth(event) {
    event.preventDefault();
    setError('');

    try {
      const isRegisterMode = authMode === 'register';
      const response = await fetch(isRegisterMode ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authForm),
      });

      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.message || 'Login failed.');
      }

      const nextSession = body;
      setSession(nextSession);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
      setLoading(true);
    } catch (authError) {
      setError(authError.message);
    }
  }

  async function logout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network/logout failures and clear local session anyway.
    }

    setSession(null);
    localStorage.removeItem(STORAGE_KEY);
    setBoard({ tasks: [] });
    setAnalytics(null);
    setReminders([]);
    setSelectedTask(null);
  }

  const statusBars = useMemo(() => {
    if (!analytics?.byStatus) {
      return [];
    }

    return STATUS_ORDER.map((status) => {
      const count = analytics.byStatus[status] || 0;
      const percent = analytics.taskCount ? Math.round((count / analytics.taskCount) * 100) : 0;
      return {
        status,
        label: STATUS_META[status].label,
        count,
        percent,
      };
    });
  }, [analytics]);

  async function submitComment(event) {
    event.preventDefault();
    if (!selectedTask) {
      return;
    }

    const message = commentText.trim();
    if (!message) {
      return;
    }

    const response = await apiFetch(`/api/tasks/${selectedTask.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      setError(body.message || 'Unable to add comment.');
      return;
    }

    const body = await response.json();
    setCommentText('');
    await loadBoard();
    setSelectedTask(body.task);
  }

  if (!session?.token) {
    return (
      <div className="shell auth-shell">
        <main className="auth-card">
          <p className="eyebrow">Alt Life Labs assignment</p>
          <h1>{authMode === 'register' ? 'Create your workspace account.' : 'Sign in to the Kanban workspace.'}</h1>
          <p className="hero-copy">Use the seeded admin account or create a new member account instantly.</p>
          <form className="task-form" onSubmit={submitAuth}>
            {authMode === 'register' ? (
              <label>
                Display name
                <input
                  value={authForm.name}
                  onChange={(event) => setAuthForm((current) => ({ ...current, name: event.target.value }))}
                />
              </label>
            ) : null}
            <label>
              Username
              <input
                value={authForm.username}
                onChange={(event) => setAuthForm((current) => ({ ...current, username: event.target.value }))}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={authForm.password}
                onChange={(event) => setAuthForm((current) => ({ ...current, password: event.target.value }))}
              />
            </label>
            <button className="primary-button" type="submit">
              {authMode === 'register' ? 'Create account' : 'Sign in'}
            </button>
            <button
              className="ghost-button"
              type="button"
              onClick={() => setAuthMode((current) => (current === 'login' ? 'register' : 'login'))}
            >
              {authMode === 'register' ? 'I already have an account' : 'Need an account? Register'}
            </button>
          </form>
          {error ? <div className="notice error">{error}</div> : null}
          <p className="toolbar-note">Demo account: admin / admin123</p>
        </main>
      </div>
    );
  }

  return (
    <div className="shell">
      <div className="halo halo-one" />
      <div className="halo halo-two" />

      <main className="app">
        <header className="hero">
          <div>
            <p className="eyebrow">Alt Life Labs assignment</p>
            <h1>Kanban board with auth, comments, reminders, and analytics.</h1>
            <p className="hero-copy">Track tasks, inspect activity, and keep the team aligned from one dashboard.</p>
          </div>

          <div className="hero-panel">
            <div>
              <span>Todo</span>
              <strong>{totals.todo}</strong>
            </div>
            <div>
              <span>In Progress</span>
              <strong>{totals['in-progress']}</strong>
            </div>
            <div>
              <span>Done</span>
              <strong>{totals.done}</strong>
            </div>
            <div className="hero-panel-wide">
              <span>Total tasks</span>
              <strong>{totalTasks}</strong>
            </div>
          </div>
        </header>

        <section className="toolbar">
          <div className="filters">
            <input
              type="search"
              placeholder="Search tasks, people, or notes"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              {STATUS_ORDER.map((status) => (
                <option key={status} value={status}>
                  {STATUS_META[status].label}
                </option>
              ))}
            </select>
            <select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
              <option value="all">All priorities</option>
              {PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>{priority[0].toUpperCase() + priority.slice(1)}</option>
              ))}
            </select>
          </div>

          <div className="toolbar-actions">
            <span className="user-pill">Signed in as {session?.user?.name || session?.user?.username || 'Member'}</span>
            <button className="ghost-button" type="button" onClick={() => void logout()}>Logout</button>
            <button className="ghost-button" type="button" onClick={clearFilters} disabled={activeFilters === 0}>Clear filters</button>
            <button className="primary-button" type="button" onClick={openCreateDialog}>Add task</button>
          </div>
        </section>

        <section className="dashboard-grid">
          <article className="dashboard-panel">
            <h2>Analytics</h2>
            {analytics ? (
              <>
                <div className="analytics-grid">
                  <div><span>Completion</span><strong>{analytics.completionRate}%</strong></div>
                  <div><span>Overdue</span><strong>{analytics.overdueCount}</strong></div>
                  <div><span>Due soon</span><strong>{analytics.dueSoonCount}</strong></div>
                  <div><span>Comments</span><strong>{analytics.commentsCount}</strong></div>
                </div>
                <div className="status-chart" aria-label="Task distribution by status">
                  {statusBars.map((item) => (
                    <div key={item.status} className="status-row">
                      <span>{item.label}</span>
                      <div className="status-track">
                        <div className={`status-fill status-fill-${item.status}`} style={{ width: `${item.percent}%` }} />
                      </div>
                      <strong>{item.count}</strong>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="toolbar-note">Analytics loading...</p>
            )}
          </article>

          <article className="dashboard-panel">
            <h2>Reminders</h2>
            <ul className="reminder-list">
              {reminders.map((task) => (
                <li key={task.id}>{task.title} — {task.reminderState.replace('-', ' ')}</li>
              ))}
              {reminders.length === 0 ? <li>No reminders due right now.</li> : null}
            </ul>
          </article>
        </section>

        <p className="toolbar-note">
          Showing {visibleTasks.length} of {totalTasks} tasks{activeFilters ? ` across ${activeFilters} active filter${activeFilters === 1 ? '' : 's'}` : ''}.
        </p>

        {error ? <div className="notice error">{error}</div> : null}
        {loading ? <div className="notice">Loading board...</div> : null}

        <section className="board">
          {STATUS_ORDER.map((status) => {
            const tasksForColumn = visibleTasks.filter((task) => task.status === status);
            return (
              <article
                key={status}
                className={`column column-${STATUS_META[status].tone} ${dragOverStatus === status ? 'column-drop-active' : ''}`}
                onDragOver={(event) => handleColumnDragOver(status, event)}
                onDrop={(event) => handleColumnDrop(status, event)}
              >
                <header>
                  <div>
                    <h2>{STATUS_META[status].label}</h2>
                    <p>{tasksForColumn.length} task(s)</p>
                  </div>
                  <span className="status-badge">{status}</span>
                </header>

                <div className="task-list">
                  {tasksForColumn.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      onEdit={() => openEditDialog(task)}
                      onDelete={() => removeTask(task)}
                      onOpen={() => setSelectedTask(task)}
                      onMoveLeft={() => moveTask(task, -1)}
                      onMoveRight={() => moveTask(task, 1)}
                      onDragStart={() => handleTaskDragStart(task.id)}
                      onDragEnd={handleTaskDragEnd}
                      draggable
                      isDragging={draggingTaskId === task.id}
                    />
                  ))}
                  {tasksForColumn.length === 0 ? <p className="empty-state">No tasks here yet.</p> : null}
                </div>
              </article>
            );
          })}
        </section>
      </main>

      {selectedTask ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setSelectedTask(null)}>
          <section className="modal" role="dialog" aria-modal="true" aria-label="Task activity" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">Activity log</p>
                <h3>{selectedTask.title}</h3>
              </div>
              <button className="ghost-button" type="button" onClick={() => setSelectedTask(null)}>Close</button>
            </div>

            <div className="task-meta task-meta-card">
              <span>{selectedTask.assignee || 'Unassigned'}</span>
              <span>{selectedTask.dueDate || 'No due date'}</span>
              <span>{selectedTask.priority}</span>
            </div>

            <section className="activity-panel">
              <h4>Comments</h4>
              <ul className="activity-list">
                {(selectedTask.comments || []).map((comment) => (
                  <li key={comment.id}><strong>{comment.author}:</strong> {comment.message}</li>
                ))}
                {(selectedTask.comments || []).length === 0 ? <li>No comments yet.</li> : null}
              </ul>

              <form className="comment-form" onSubmit={submitComment}>
                <textarea rows="3" value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Add a comment" />
                <button className="primary-button" type="submit">Post comment</button>
              </form>

              <h4>Activity log</h4>
              <ul className="activity-list">
                {(selectedTask.activity || []).map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.type}:</strong> {entry.detail}
                    <div className="activity-time">{new Date(entry.timestamp).toLocaleString()}</div>
                  </li>
                ))}
                {(selectedTask.activity || []).length === 0 ? <li>No activity yet.</li> : null}
              </ul>
            </section>
          </section>
        </div>
      ) : null}

      {dialogOpen ? (
        <div className="modal-backdrop" role="presentation" onClick={closeDialog}>
          <section className="modal" role="dialog" aria-modal="true" aria-label={editingId ? 'Edit task' : 'Create task'} onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">Task details</p>
                <h3>{editingId ? 'Edit task' : 'Create task'}</h3>
              </div>
              <button className="ghost-button" type="button" onClick={closeDialog}>Close</button>
            </div>

            <form className="task-form" onSubmit={submitTask}>
              <label>
                Title
                <input name="title" value={form.title} onChange={updateField} required />
              </label>

              <label>
                Description
                <textarea name="description" rows="4" value={form.description} onChange={updateField} />
              </label>

              <div className="form-grid">
                <label>
                  Priority
                  <select name="priority" value={form.priority} onChange={updateField}>
                    {PRIORITIES.map((priority) => (
                      <option key={priority} value={priority}>{priority[0].toUpperCase() + priority.slice(1)}</option>
                    ))}
                  </select>
                </label>

                <label>
                  Status
                  <select name="status" value={form.status} onChange={updateField}>
                    {STATUS_ORDER.map((status) => (
                      <option key={status} value={status}>{STATUS_META[status].label}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="form-grid">
                <label>
                  Assignee
                  <input name="assignee" value={form.assignee} onChange={updateField} />
                </label>

                <label>
                  Due date
                  <input name="dueDate" type="date" value={form.dueDate} onChange={updateField} />
                </label>
              </div>

              <div className="modal-actions">
                <button className="ghost-button" type="button" onClick={closeDialog}>Cancel</button>
                <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : editingId ? 'Update task' : 'Create task'}</button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function TaskCard({ task, onEdit, onDelete, onOpen, onMoveLeft, onMoveRight, onDragStart, onDragEnd, draggable, isDragging }) {
  return (
    <article
      className={`task-card priority-${task.priority} ${isDragging ? 'task-card-dragging' : ''}`}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', task.id);
        onDragStart?.(event);
      }}
      onDragEnd={onDragEnd}
      onDoubleClick={onOpen}
    >
      <div className="task-card-top">
        <span className={`priority-tag priority-${task.priority}`}>{task.priority}</span>
        <button className="icon-button" type="button" onClick={onEdit} aria-label={`Edit ${task.title}`}>Edit</button>
      </div>

      <h3>{task.title}</h3>
      {task.description ? <p>{task.description}</p> : null}

      <div className="task-meta">
        <span>{task.assignee || 'Unassigned'}</span>
        <span>{task.dueDate || 'No due date'}</span>
      </div>

      <div className="task-status-line">
        <span>{STATUS_META[task.status].label}</span>
        <span>{task.updatedAt ? `Updated ${new Date(task.updatedAt).toLocaleDateString()}` : 'New task'}</span>
      </div>

      <div className="task-actions">
        <button className="ghost-button" type="button" onClick={onMoveLeft} disabled={task.status === 'todo'}>←</button>
        <button className="ghost-button" type="button" onClick={onMoveRight} disabled={task.status === 'done'}>→</button>
        <button className="danger-button" type="button" onClick={onDelete}>Delete</button>
      </div>
    </article>
  );
}

export default App;
