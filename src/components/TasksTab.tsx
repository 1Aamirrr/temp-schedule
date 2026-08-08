import { useCallback, useEffect, useMemo, useState } from 'react'
import { Archive, CheckCircle2, Circle, ClipboardList, Clock, Plus, Repeat, Sparkles, Wand2, X } from 'lucide-react'
import type { TaskItem } from '../types'
import { api } from '../api'
import { formatDue, formatISTClock } from '../calendar'
import EventModal from './CalendarViews/EventModal'
import type { ToastType } from './Toast'

type Scope = 'active' | 'archived'

export default function TasksTab({
  tasks,
  notify,
  onChanged,
}: {
  tasks: TaskItem[]
  notify: (msg: string, type?: ToastType) => void
  onChanged: () => Promise<void>
}) {
  const [filter, setFilter] = useState<string>('all')
  const [scope, setScope] = useState<Scope>('active')
  const [archivedTasks, setArchivedTasks] = useState<TaskItem[]>([])
  const [archivedLoading, setArchivedLoading] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<TaskItem | null>(null)
  const [planning, setPlanning] = useState(false)

  const loadArchived = useCallback(async () => {
    setArchivedLoading(true)
    try {
      const data = await api.getTasks({ archived: true })
      setArchivedTasks(data)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to load archived tasks', 'error')
    } finally {
      setArchivedLoading(false)
    }
  }, [notify])

  useEffect(() => {
    if (scope === 'archived') loadArchived()
  }, [scope, loadArchived])

  const switchScope = (next: Scope) => {
    if (next === scope) return
    setScope(next)
    setFilter('all')
  }

  const sourceTasks = scope === 'active' ? tasks : archivedTasks

  const allTags = useMemo(() => {
    const s = new Set<string>()
    for (const t of sourceTasks) for (const tag of t.tags ?? []) s.add(tag)
    return [...s].sort()
  }, [sourceTasks])

  const filtered = useMemo(() => {
    const list = [...sourceTasks].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1
      if (a.due_at && b.due_at) return new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
      if (a.due_at) return -1
      if (b.due_at) return 1
      return b.id - a.id
    })
    if (filter === 'all') return list
    return list.filter((t) => (t.tags ?? []).includes(filter))
  }, [sourceTasks, filter])

  const pending = filtered.filter((t) => t.status === 'pending')
  const done = filtered.filter((t) => t.status === 'done')

  const toggleDone = async (task: TaskItem) => {
    try {
      const next = task.status === 'done' ? 'pending' : 'done'
      await api.setTaskStatus(task.id, next)
      notify(next === 'done' ? 'Task completed' : 'Task reopened')
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to update task', 'error')
    }
  }

  const deleteTask = async (id: number) => {
    try {
      await api.deleteTask(id)
      notify('Task deleted')
      await onChanged()
      if (scope === 'archived') await loadArchived()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete task', 'error')
    }
  }

  const autoPlan = async () => {
    setPlanning(true)
    try {
      const res = await api.autoPlan()
      notify(res.planned > 0 ? `${res.planned} task${res.planned > 1 ? 's' : ''} planned for today` : 'No free time left today', res.planned > 0 ? 'success' : 'info')
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Auto-plan failed', 'error')
    } finally {
      setPlanning(false)
    }
  }

  const clearPlan = async () => {
    setPlanning(true)
    try {
      const res = await api.clearPlan()
      notify(res.cleared > 0 ? 'Plan cleared' : 'Nothing to clear')
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to clear plan', 'error')
    } finally {
      setPlanning(false)
    }
  }

  const renderTask = (t: TaskItem) => {
    const archived = Boolean(t.archived)
    return (
      <div className={`card task-card${t.status === 'done' ? ' done' : ''}${archived ? ' archived' : ''}`} key={t.id}>
        {archived ? (
          <span className="toggle-btn archived" aria-hidden="true">
            <Archive size={24} />
          </span>
        ) : (
          <button
            className={`toggle-btn${t.status === 'done' ? ' done' : ''}`}
            onClick={() => toggleDone(t)}
            aria-label={t.status === 'done' ? 'Mark as pending' : 'Mark as done'}
          >
            {t.status === 'done' ? <CheckCircle2 size={24} /> : <Circle size={24} />}
          </button>
        )}
        <div className="card-main">
          {archived && (
            <span className="badge archived-badge">
              <Archive size={12} aria-hidden="true" /> Archived
            </span>
          )}
          {archived ? (
            <div className="card-title">{t.title}</div>
          ) : (
            <button className="card-title task-title-btn" onClick={() => setEditing(t)}>
              {t.title}
            </button>
          )}
          <div className="card-meta">
            <Clock size={14} aria-hidden="true" />
            Due {formatDue(t.due_at)}
          </div>
          {t.recurrence && (
            <div className="card-meta">
              <Repeat size={14} aria-hidden="true" />
              <span className="recur-label">{t.recurrence}</span>
            </div>
          )}
          {t.planned_start && (
            <div className="card-meta planned-meta">
              <Sparkles size={14} aria-hidden="true" />
              Planned {formatISTClock(t.planned_start)} IST
            </div>
          )}
          {t.description && <div className="card-meta">{t.description}</div>}
          {(t.tags ?? []).length > 0 && (
            <div className="tag-row">
              {t.tags.map((tag) => (
                <button key={tag} className="tag-chip" onClick={() => setFilter(tag)}>
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>
        <span className={`badge ${t.priority}`}>{t.priority}</span>
        <button className="icon-btn" onClick={() => deleteTask(t.id)} aria-label="Delete task">
          <X size={20} />
        </button>
      </div>
    )
  }

  return (
    <section data-tour="tasks-list">
      <div className="tasks-header">
        <h2 className="section-title">Tasks</h2>
        <div className="tasks-actions">
          {scope === 'active' && (
            <>
              <button className="btn ghost small" onClick={autoPlan} disabled={planning}>
                <Wand2 size={16} aria-hidden="true" />
                {planning ? 'Planning…' : 'Auto plan'}
              </button>
              <button className="btn ghost small" onClick={clearPlan} disabled={planning}>
                Clear plan
              </button>
            </>
          )}
          <button className="btn ghost small" onClick={() => setAddOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Add task
          </button>
        </div>
      </div>

      <div className="filter-row" role="group" aria-label="Filter tasks">
        <button className={`filter-chip${scope === 'active' ? ' active' : ''}`} onClick={() => switchScope('active')}>
          <Archive size={12} aria-hidden="true" /> Active
        </button>
        <button className={`filter-chip${scope === 'archived' ? ' active' : ''}`} onClick={() => switchScope('archived')}>
          <Archive size={12} aria-hidden="true" /> Archived
        </button>
        {allTags.map((tag) => (
          <button key={tag} className={`filter-chip${filter === tag ? ' active' : ''}`} onClick={() => setFilter(tag)}>
            {tag}
          </button>
        ))}
      </div>

      {scope === 'active' && tasks.length === 0 ? (
        <div className="empty-state">
          <ClipboardList size={40} aria-hidden="true" />
          <p className="empty-title">No tasks yet</p>
          <p className="empty-hint">Add your first task to start tracking deadlines.</p>
          <button className="btn primary" onClick={() => setAddOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Add your first task
          </button>
        </div>
      ) : scope === 'archived' && archivedLoading ? (
        <p className="hint">Loading archived tasks…</p>
      ) : scope === 'archived' && archivedTasks.length === 0 ? (
        <div className="empty-state">
          <Archive size={40} aria-hidden="true" />
          <p className="empty-title">No archived tasks</p>
          <p className="empty-hint">
            Tasks that stay done for a while are archived automatically to keep your list tidy.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <ClipboardList size={40} aria-hidden="true" />
          <p className="empty-title">
            {filter === 'all' ? 'No tasks here' : `No tasks with tag “${filter}”`}
          </p>
          <p className="empty-hint">Choose another tag, or add a task with this tag.</p>
          {filter !== 'all' && (
            <button className="btn ghost" onClick={() => setFilter('all')}>
              Show all
            </button>
          )}
        </div>
      ) : (
        <>
          {pending.length === 0 ? (
            <p className="hint">No pending tasks. Tap + to add one.</p>
          ) : (
            pending.map(renderTask)
          )}
          {done.length > 0 && (
            <section>
              <h3 className="section-title">Done</h3>
              {done.map(renderTask)}
            </section>
          )}
        </>
      )}

      {addOpen && (
        <EventModal
          config={{ mode: 'add', kind: 'task', prefillDay: new Date() }}
          onClose={() => setAddOpen(false)}
          onSubmit={async (payload) => {
            try {
              await api.addTask(payload.data as never)
              notify('Task added')
              setAddOpen(false)
              await onChanged()
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Failed to save', 'error')
            }
          }}
        />
      )}

      {editing && (
        <EventModal
          config={{ mode: 'edit', kind: 'task', event: { kind: 'task', data: editing } }}
          onClose={() => setEditing(null)}
          onSubmit={async (payload) => {
            try {
              await api.updateTask(editing.id, payload.data as never)
              notify('Updated')
              setEditing(null)
              await onChanged()
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Failed to save', 'error')
            }
          }}
        />
      )}
    </section>
  )
}
