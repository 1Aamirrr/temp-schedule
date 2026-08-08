import { useMemo, useState } from 'react'
import { AlertTriangle, CalendarRange, Check, ClipboardList, Layers, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Routine, TaskItem, TimetableEntry, Tab } from '../types'
import { api } from '../api'
import { WEEKDAYS, currentWeekRange, formatClock, nextWeekdayISO } from '../calendar'
import { findConflicts, type ConflictCheckItem } from '../conflicts'
import type { ParsedKind, ParsedScheduleItem, ParsedPriority } from '../parseSchedule'
import { parseSchedule } from '../parseSchedule'
import EventModal from './CalendarViews/EventModal'
import type { ToastType } from './Toast'

const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

type PreviewItem = ParsedScheduleItem & {
  included: boolean
  key: string
  routineId: number | null
  thisWeekOnly: boolean
  kept: boolean
}

function dateForDay(day: string): Date {
  const idx = WEEKDAYS.findIndex((d) => d === day)
  const today = new Date()
  const diff = (idx - today.getDay() + 7) % 7
  const d = new Date(today)
  d.setDate(today.getDate() + diff)
  return d
}

const PLACEHOLDER = `Paste your weekly schedule, one entry per line. For example:

Monday 9:00-10:00 Math Room 5 #Math #core
Mon 9-10 Physics, Lab B2
Tuesday 10:30 AM - 11:30 AM Chemistry Lab 3
Wednesday 2pm-4pm Economics
Thursday 9:00-10:00 English | Reading session
Friday 6pm Math homework due #task high`

export default function RoutineTab({
  timetable,
  tasks,
  routines,
  notify,
  onChanged,
  onNavigate,
}: {
  timetable: TimetableEntry[]
  tasks: TaskItem[]
  routines: Routine[]
  notify: (msg: string, type?: ToastType) => void
  onChanged: () => Promise<void>
  onNavigate: (tab: Tab) => void
}) {
  const [text, setText] = useState('')
  const [items, setItems] = useState<PreviewItem[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [quickDay, setQuickDay] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [renameId, setRenameId] = useState<number | null>(null)
  const [renameName, setRenameName] = useState('')
  const [deleteId, setDeleteId] = useState<Routine | null>(null)

  const activeId = useMemo(() => routines.find((r) => r.is_active)?.id ?? null, [routines])

  const selectedCount = useMemo(
    () => items.filter((i) => i.included).length,
    [items],
  )

  const conflictsMap = useMemo(() => {
    const map = new Map<string, ConflictCheckItem[]>()
    const classRows = items.filter((i) => i.kind === 'class' && i.included)
    const existing: ConflictCheckItem[] = timetable.map((t) => ({
      day_of_week: t.day_of_week,
      start: t.start_time,
      end: t.end_time,
      title: t.title,
    }))
    for (const row of classRows) {
      const others: ConflictCheckItem[] = classRows
        .filter((r) => r.key !== row.key)
        .map((r) => ({ day_of_week: r.day, start: r.start, end: r.end, title: r.title }))
      map.set(
        row.key,
        findConflicts({ day_of_week: row.day, start: row.start, end: row.end, title: row.title }, [...existing, ...others]),
      )
    }
    return map
  }, [items, timetable])

  const conflictCount = useMemo(
    () => items.filter((i) => i.included && i.kind === 'class' && (conflictsMap.get(i.key)?.length ?? 0) > 0).length,
    [items, conflictsMap],
  )

  const savableCount = useMemo(
    () =>
      items.filter(
        (i) => i.included && (i.kind === 'task' || (conflictsMap.get(i.key)?.length ?? 0) === 0 || i.kept),
      ).length,
    [items, conflictsMap],
  )

  const classesByDay = useMemo(() => {
    const map = new Map<string, TimetableEntry[]>()
    for (const day of DAY_ORDER) map.set(day, [])
    for (const c of timetable) {
      const list = map.get(c.day_of_week)
      if (list) list.push(c)
    }
    for (const list of map.values()) list.sort((a, b) => a.start_time.localeCompare(b.start_time))
    return map
  }, [timetable])

  const handleParse = () => {
    const res = parseSchedule(text, timetable, tasks)
    const defaultRoutine = routines.find((r) => r.is_active)?.id ?? null
    setItems(
      res.items.map((it, i) => ({
        ...it,
        included: true,
        key: `r${i}`,
        routineId: it.kind === 'class' ? defaultRoutine : null,
        thisWeekOnly: false,
        kept: false,
      })),
    )
    setWarnings(res.warnings)
  }

  const clearText = () => {
    setText('')
    setItems([])
    setWarnings([])
  }

  const updateItem = (key: string, patch: Partial<PreviewItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)))
  }

  const toggleItem = (key: string) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, included: !it.included } : it)))
  }

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((it) => it.key !== key))
  }

  const save = async () => {
    const weekRange = currentWeekRange()
    const rows = items.filter(
      (i) => i.included && (i.kind === 'task' || (conflictsMap.get(i.key)?.length ?? 0) === 0 || i.kept),
    )
    setSaving(true)
    let savedClasses = 0
    let savedTasks = 0
    const errors: string[] = []
    for (const it of rows) {
      try {
        if (it.kind === 'class') {
          await api.addTimetable({
            day_of_week: it.day,
            start_time: it.start,
            end_time: it.end,
            title: it.title,
            description: it.description,
            location: it.location,
            tags: it.tags,
            routine_id: it.routineId ?? null,
            valid_from: it.thisWeekOnly ? weekRange.from : null,
            valid_until: it.thisWeekOnly ? weekRange.to : null,
          })
          savedClasses++
        } else {
          const due = nextWeekdayISO(it.day, it.start)
          if (!due) throw new Error('Invalid task time')
          await api.addTask({
            title: it.title,
            description: it.description,
            due_at: due,
            priority: it.priority,
            recurrence: null,
            tags: it.tags,
          })
          savedTasks++
        }
      } catch (e) {
        errors.push(`${it.title}: ${e instanceof Error ? e.message : 'failed to save'}`)
      }
    }
    setSaving(false)

    if (errors.length) {
      notify(errors[0], 'error')
    }
    if (savedClasses > 0 || savedTasks > 0) {
      const warn = warnings.length ? ` (${warnings.length} warning${warnings.length > 1 ? 's' : ''})` : ''
      notify(
        `Imported ${savedClasses} class${savedClasses === 1 ? '' : 'es'}, ${savedTasks} task${savedTasks === 1 ? '' : 's'}${warn}`,
      )
      setItems([])
      setWarnings([])
      setText('')
      await onChanged()
      onNavigate('calendar')
    }
  }

  const handleSelectRoutine = async (r: Routine) => {
    if (r.is_active) return
    try {
      await api.updateRoutine(r.id, { is_active: true })
      notify(`Routine “${r.name}” activated`)
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to activate routine', 'error')
    }
  }

  const handleNoRoutine = async () => {
    const active = routines.find((r) => r.is_active)
    if (!active) return
    try {
      await api.updateRoutine(active.id, { is_active: false })
      notify('No routine — showing “Always” classes only')
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to deactivate routine', 'error')
    }
  }

  const handleCreate = async () => {
    const name = newName.trim()
    if (!name) {
      notify('Routine name required', 'error')
      return
    }
    if (routines.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      notify('A routine with that name already exists', 'error')
      return
    }
    try {
      await api.createRoutine(name)
      notify('Routine created')
      setNewName('')
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to create routine', 'error')
    }
  }

  const startRename = (r: Routine) => {
    setRenameId(r.id)
    setRenameName(r.name)
  }

  const cancelRename = () => {
    setRenameId(null)
    setRenameName('')
  }

  const handleRename = async () => {
    const name = renameName.trim()
    if (renameId === null) return
    if (!name) {
      notify('Routine name required', 'error')
      return
    }
    if (routines.some((r) => r.id !== renameId && r.name.toLowerCase() === name.toLowerCase())) {
      notify('A routine with that name already exists', 'error')
      return
    }
    try {
      await api.updateRoutine(renameId, { name })
      notify('Routine renamed')
      cancelRename()
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to rename routine', 'error')
    }
  }

  const handleDelete = async () => {
    if (!deleteId) return
    try {
      await api.deleteRoutine(deleteId.id)
      notify('Routine deleted')
      setDeleteId(null)
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete routine', 'error')
    }
  }

  const quickAdd = async (payload: { kind: 'class' | 'task'; data: Record<string, unknown> }) => {
    try {
      if (payload.kind === 'class') await api.addTimetable(payload.data as never)
      else await api.addTask(payload.data as never)
      notify('Added')
      setQuickDay(null)
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save', 'error')
    }
  }

  const kindLabel: Record<ParsedKind, string> = { class: 'Class', task: 'Task' }
  const priorityLabel: Record<ParsedPriority, string> = { low: 'Low', medium: 'Medium', high: 'High' }

  return (
    <section data-tour="routine-paste">
      <div className="tasks-header">
        <h2 className="section-title">Routine</h2>
      </div>

      <div className="card" data-tour="routine-switcher">
        <div className="routine-subhead">
          <Layers size={18} aria-hidden="true" />
          Routines
        </div>
        <p className="card-hint">
          Switch which routine your calendar follows. Classes assigned to a routine only show when it is active; “Always”
          classes show in every routine.
        </p>
        <div className="routine-chips">
          <button
            type="button"
            className={`routine-chip${activeId === null ? ' active' : ''}`}
            onClick={handleNoRoutine}
            aria-pressed={activeId === null}
          >
            No routine
          </button>
          {routines.map((r) =>
            renameId === r.id ? (
              <div key={r.id} className="routine-chip-wrap">
                <input
                  className="routine-rename-input"
                  value={renameName}
                  onChange={(e) => setRenameName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleRename()
                    }
                    if (e.key === 'Escape') cancelRename()
                  }}
                  autoFocus
                  aria-label="Rename routine"
                />
                <button type="button" className="icon-btn small" onClick={handleRename} aria-label="Save rename">
                  <Check size={16} aria-hidden="true" />
                </button>
                <button type="button" className="icon-btn small" onClick={cancelRename} aria-label="Cancel rename">
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div key={r.id} className="routine-chip-wrap">
                <button
                  type="button"
                  className={`routine-chip${r.id === activeId ? ' active' : ''}`}
                  onClick={() => handleSelectRoutine(r)}
                  aria-pressed={r.id === activeId}
                >
                  {r.name}
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  onClick={() => startRename(r)}
                  aria-label={`Rename ${r.name}`}
                  title={`Rename ${r.name}`}
                >
                  <Pencil size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  onClick={() => setDeleteId(r)}
                  aria-label={`Delete ${r.name}`}
                  title={`Delete ${r.name}`}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            ),
          )}
        </div>
        {routines.length === 0 && <p className="routine-hint">Create routines below</p>}
        {deleteId && (
          <div className="confirm-inline">
            <span>
              Delete “{deleteId.name}” and its classes?
            </span>
            <div className="confirm-inline-actions">
              <button type="button" className="btn ghost small" onClick={() => setDeleteId(null)}>
                Cancel
              </button>
              <button type="button" className="btn primary small" onClick={handleDelete}>
                Delete
              </button>
            </div>
          </div>
        )}
        <form
          className="routine-create"
          onSubmit={(e) => {
            e.preventDefault()
            handleCreate()
          }}
        >
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Routine name"
            aria-label="New routine name"
          />
          <button type="submit" className="btn primary">
            <Plus size={16} aria-hidden="true" /> Add
          </button>
        </form>
      </div>

      <div className="card">
        <div className="routine-subhead">
          <ClipboardList size={18} aria-hidden="true" />
          Paste schedule
        </div>
        <p className="card-hint">
          Paste your whole weekly schedule as plain text and import it in one go. One entry per line — day, time range,
          then title. Add <code>#tags</code> at the end, and use <code>#task</code> or the words <em>due / homework /
          assignment</em> to import a task.
        </p>
        <textarea
          className="routine-textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={8}
          aria-label="Schedule text"
        />
        <div className="routine-actions">
          <button className="btn ghost small" onClick={clearText} disabled={!text.trim()}>
            <Trash2 size={16} aria-hidden="true" /> Clear
          </button>
          <button className="btn primary" onClick={handleParse} disabled={!text.trim()}>
            <ClipboardList size={16} aria-hidden="true" /> Parse
          </button>
        </div>
      </div>

      {warnings.length > 0 && (
        <div className="card routine-warnings">
          <div className="routine-subhead">
            <AlertTriangle size={18} aria-hidden="true" />
            {warnings.length} line{warnings.length > 1 ? 's' : ''} skipped
          </div>
          {warnings.map((w) => (
            <p key={w} className="routine-warning">
              {w}
            </p>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="card">
          <div className="routine-subhead">Preview — {selectedCount} of {items.length} selected</div>
          {DAY_ORDER.map((day) => {
            const dayItems = items.filter((it) => it.day === day)
            if (dayItems.length === 0) return null
            return (
              <div key={day} className="routine-day-group">
                <h4>{day}</h4>
                {dayItems.map((it) => {
                  const conflicts = conflictsMap.get(it.key) ?? []
                  const hasConflict = it.kind === 'class' && conflicts.length > 0
                  return (
                    <div
                      key={it.key}
                      className={`preview-row${hasConflict ? (it.kept ? ' has-conflict' : ' dropped') : ''}`}
                    >
                      <input
                        type="checkbox"
                        className="preview-check"
                        checked={it.included}
                        onChange={() => toggleItem(it.key)}
                        aria-label={`Include ${it.title}`}
                      />
                      <div className="preview-body">
                        <div className="preview-line1">
                          <span className={`kind-badge${it.kind === 'task' ? ' task' : ''}`}>{kindLabel[it.kind]}</span>
                          <span className={`badge ${it.priority}`}>{priorityLabel[it.priority]}</span>
                          {it.duplicate && (
                            <span className="duplicate-flag">
                              <AlertTriangle size={13} aria-hidden="true" /> already exists
                            </span>
                          )}
                          {hasConflict && (
                            <span className="conflict-flag">
                              <AlertTriangle size={13} aria-hidden="true" /> Overlaps {conflicts.length > 1 ? `${conflicts.length} items` : conflicts[0].title}
                            </span>
                          )}
                        </div>
                        <div className="preview-inputs">
                          <select value={it.day} onChange={(e) => updateItem(it.key, { day: e.target.value })}>
                            {WEEKDAYS.map((d) => (
                              <option key={d}>{d}</option>
                            ))}
                          </select>
                          <input
                            type="time"
                            value={it.start}
                            onChange={(e) => updateItem(it.key, { start: e.target.value })}
                            aria-label="Start time"
                          />
                          <input
                            type="time"
                            value={it.end}
                            onChange={(e) => updateItem(it.key, { end: e.target.value })}
                            aria-label="End time"
                          />
                          <input
                            type="text"
                            className="preview-title-input"
                            value={it.title}
                            onChange={(e) => updateItem(it.key, { title: e.target.value })}
                            aria-label="Title"
                          />
                        </div>
                        {it.kind === 'class' && (
                          <div className="preview-routine">
                            <select
                              value={it.routineId === null ? '' : it.routineId}
                              onChange={(e) => updateItem(it.key, { routineId: e.target.value ? Number(e.target.value) : null })}
                              aria-label="Routine"
                            >
                              <option value="">Always</option>
                              {routines.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </select>
                            <label className="this-week-label">
                              <input
                                type="checkbox"
                                checked={it.thisWeekOnly}
                                onChange={(e) => updateItem(it.key, { thisWeekOnly: e.target.checked })}
                              />
                              <span>This week only</span>
                            </label>
                          </div>
                        )}
                        {hasConflict && (
                          <div className="conflict-row">
                            <span className="conflict-title">
                              <AlertTriangle size={13} aria-hidden="true" /> Overlaps
                            </span>
                            <div className="conflict-toggle" role="group" aria-label="Keep or drop conflicting class">
                              <button
                                type="button"
                                className={it.kept ? 'active' : ''}
                                onClick={() => updateItem(it.key, { kept: true })}
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                className={!it.kept ? 'active' : ''}
                                onClick={() => updateItem(it.key, { kept: false })}
                              >
                                Drop
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="preview-meta">
                          {it.location && (
                            <span className="preview-loc">
                              <MapPin size={12} aria-hidden="true" /> {it.location}
                            </span>
                          )}
                          {it.tags.map((t) => (
                            <span key={t} className="preview-tag">
                              #{t}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button className="icon-btn" onClick={() => removeItem(it.key)} aria-label={`Remove ${it.title}`}>
                        <X size={20} aria-hidden="true" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )
          })}
          <div className="routine-actions">
            <button className="btn primary" onClick={save} disabled={saving || savableCount === 0}>
              <Check size={16} aria-hidden="true" />
              {saving
                ? 'Saving…'
                : `Save ${savableCount} item${savableCount === 1 ? '' : 's'}${
                    conflictCount > 0 ? ` (${conflictCount} conflict${conflictCount > 1 ? 's' : ''} — review)` : ''
                  }`}
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="routine-subhead">
          <CalendarRange size={18} aria-hidden="true" />
          Quick add grid
        </div>
        <p className="card-hint">Tap a day to add a class for it, or review what is already scheduled.</p>
        {DAY_ORDER.map((day) => {
          const list = classesByDay.get(day) ?? []
          return (
            <div key={day} className="routine-day">
              <button className="routine-day-head" onClick={() => setQuickDay(day)}>
                <span>{day}</span>
                <Plus size={16} aria-hidden="true" />
              </button>
              {list.length === 0 && <p className="routine-day-empty">No classes</p>}
              {list.map((c) => (
                <div key={c.id} className="routine-day-class">
                  <span className="rc-time">
                    {formatClock(c.start_time)} – {formatClock(c.end_time)}
                  </span>
                  <span className="rc-title">{c.title}</span>
                  {c.location && (
                    <span className="rc-loc">
                      <MapPin size={12} aria-hidden="true" /> {c.location}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )
        })}
      </div>

      {quickDay && (
        <EventModal
          config={{ mode: 'add', kind: 'class', prefillDay: dateForDay(quickDay) }}
          onClose={() => setQuickDay(null)}
          onSubmit={quickAdd}
          routines={routines}
          routineId={activeId}
          existingTimetable={timetable}
        />
      )}
    </section>
  )
}
