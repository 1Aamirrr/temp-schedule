import { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { CalendarEvent, Recurrence, Routine, TimetableEntry } from '../../types'
import { WEEKDAYS, buildDateTimeLocalISO, currentWeekRange, istDateKey, toDateTimeLocal, todayWeekday } from '../../calendar'
import { findConflicts, type ConflictCheckItem } from '../../conflicts'

type Priority = 'low' | 'medium' | 'high'
type Status = 'pending' | 'done'

export interface ModalConfig {
  mode: 'add' | 'edit'
  kind: 'class' | 'task'
  event?: CalendarEvent
  prefillDay?: Date
  prefillTime?: string
}

export interface SubmitPayload {
  kind: 'class' | 'task'
  data: Record<string, unknown>
}

function nextHour(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const nh = ((Number.isNaN(h) ? 9 : h) + 1) % 24
  return `${String(nh).padStart(2, '0')}:${String(Number.isNaN(m) ? 0 : m).padStart(2, '0')}`
}

function tagsToInput(tags: string[] | null | undefined): string {
  return Array.isArray(tags) && tags.length ? tags.join(', ') : ''
}

function parseTagsInput(value: string): string[] {
  return value
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 50)
    .slice(0, 12)
}

export default function EventModal({
  config,
  onClose,
  onSubmit,
  routines,
  routineId,
  thisWeekOnly,
  existingTimetable,
}: {
  config: ModalConfig
  onClose: () => void
  onSubmit: (payload: SubmitPayload) => void
  routines?: Routine[]
  routineId?: number | null
  thisWeekOnly?: boolean
  existingTimetable?: TimetableEntry[]
}) {
  const editing = config.mode === 'edit'
  const classData = config.event?.kind === 'class' ? config.event.data : null
  const taskData = config.event?.kind === 'task' ? config.event.data : null

  const [mode, setMode] = useState<'class' | 'task'>(config.kind)
  const [title, setTitle] = useState(classData?.title ?? taskData?.title ?? '')
  const [description, setDescription] = useState(classData?.description ?? taskData?.description ?? '')
  const [location, setLocation] = useState(classData?.location ?? '')
  const [day, setDay] = useState(classData?.day_of_week ?? (config.prefillDay ? WEEKDAYS[config.prefillDay.getDay()] : todayWeekday()))
  const [start, setStart] = useState(classData?.start_time ?? config.prefillTime ?? '09:00')
  const [end, setEnd] = useState(classData?.end_time ?? nextHour(config.prefillTime ?? '09:00'))
  const [due, setDue] = useState(
    taskData?.due_at
      ? toDateTimeLocal(taskData.due_at)
      : config.prefillDay
        ? `${istDateKey(config.prefillDay)}T${config.prefillTime ?? '09:00'}`
        : '',
  )
  const [priority, setPriority] = useState<Priority>(taskData?.priority ?? 'medium')
  const [status, setStatus] = useState<Status>(taskData?.status ?? 'pending')
  const [recurrence, setRecurrence] = useState<Recurrence>(taskData?.recurrence ?? null)
  const [classTags, setClassTags] = useState(tagsToInput(classData?.tags))
  const [taskTags, setTaskTags] = useState(tagsToInput(taskData?.tags))
  const [routineSel, setRoutineSel] = useState<number | null>(
    routineId !== undefined ? routineId : (classData?.routine_id ?? (routines?.find((r) => r.is_active)?.id ?? null)),
  )
  const [thisWeek, setThisWeek] = useState(thisWeekOnly ?? false)
  const [pending, setPending] = useState<{ payload: SubmitPayload; conflicts: ConflictCheckItem[] } | null>(null)
  const titleRef = useRef<HTMLInputElement | null>(null)

  const showRoutine = Boolean(routines && routines.length > 0)

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    if (mode === 'class') {
      const range = currentWeekRange()
      const data: Record<string, unknown> = {
        title: title.trim(),
        day_of_week: day,
        start_time: start,
        end_time: end,
        location: location.trim() || null,
        description: description.trim() || null,
        tags: parseTagsInput(classTags),
        routine_id: routineSel ?? null,
      }
      if (thisWeek) {
        data.valid_from = range.from
        data.valid_until = range.to
      }
      const payload: SubmitPayload = { kind: 'class', data }
      const conflicts = findConflicts(
        { day_of_week: day, start, end, title: title.trim() },
        (existingTimetable ?? [])
          .filter((t) => t.id !== classData?.id)
          .map((t) => ({ day_of_week: t.day_of_week, start: t.start_time, end: t.end_time, title: t.title })),
      )
      if (conflicts.length > 0) {
        setPending({ payload, conflicts })
        return
      }
      onSubmit(payload)
    } else {
      onSubmit({
        kind: 'task',
        data: {
          title: title.trim(),
          description: description.trim() || null,
          due_at: due ? buildDateTimeLocalISO(due) || null : null,
          priority,
          status,
          recurrence,
          tags: parseTagsInput(taskTags),
        },
      })
    }
  }

  const confirmAnyway = () => {
    if (!pending) return
    onSubmit(pending.payload)
    setPending(null)
  }

  return (
    <>
      <div className="overlay" onClick={onClose}>
        <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
          <div className="modal-header">
            <h3>{editing ? 'Edit' : 'Add'}</h3>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="seg">
            <button
              type="button"
              className={`seg-btn ${mode === 'class' ? 'active' : ''}`}
              onClick={() => setMode('class')}
              disabled={editing}
            >
              Class
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'task' ? 'active' : ''}`}
              onClick={() => setMode('task')}
              disabled={editing}
            >
              Task
            </button>
          </div>

          <label className="field">
            Title
            <input
              ref={titleRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={mode === 'class' ? 'e.g. Calculus' : 'e.g. Finish lab report'}
              required
            />
          </label>

          {mode === 'class' ? (
            <>
              <label className="field">
                Day
                <select value={day} onChange={(e) => setDay(e.target.value)}>
                  {WEEKDAYS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <div className="row">
                <label className="field">
                  Start
                  <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
                </label>
                <label className="field">
                  End
                  <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
                </label>
              </div>
              <label className="field">
                Location
                <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Room / link" />
              </label>
              {showRoutine && (
                <label className="field">
                  Routine
                  <select
                    value={routineSel === null ? '' : routineSel}
                    onChange={(e) => setRoutineSel(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">Always (all routines)</option>
                    {routines!.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field">
                Tags
                <input value={classTags} onChange={(e) => setClassTags(e.target.value)} placeholder="Math, Physics (comma-separated)" />
              </label>
              <label className="field checkbox-field">
                <input type="checkbox" checked={thisWeek} onChange={(e) => setThisWeek(e.target.checked)} />
                <span>This week only</span>
              </label>
            </>
          ) : (
            <>
              <label className="field">
                Due date & time
                <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
              </label>
              <div className="row">
                <label className="field">
                  Priority
                  <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
                <label className="field">
                  Status
                  <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                    <option value="pending">Pending</option>
                    <option value="done">Done</option>
                  </select>
                </label>
              </div>
              <label className="field">
                Repeat
                <select value={recurrence ?? ''} onChange={(e) => setRecurrence((e.target.value || null) as Recurrence)}>
                  <option value="">None</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </label>
              <label className="field">
                Tags
                <input value={taskTags} onChange={(e) => setTaskTags(e.target.value)} placeholder="Math, Physics (comma-separated)" />
              </label>
            </>
          )}

          <label className="field">
            Description
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </label>

          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              {editing ? 'Save changes' : 'Save'}
            </button>
          </div>
        </form>
      </div>

      {pending && (
        <div className="overlay" onClick={() => setPending(null)}>
          <div className="modal confirm-modal" role="alertdialog" aria-modal="true">
            <div className="modal-header">
              <h3>
                <AlertTriangle size={20} aria-hidden="true" /> Overlap detected
              </h3>
              <button type="button" className="icon-btn" onClick={() => setPending(null)} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
            <p className="confirm-text">This class overlaps with:</p>
            <ul className="conflict-list">
              {pending.conflicts.map((c) => (
                <li key={c.title}>
                  <strong>{c.title}</strong>{' '}
                  <span className="confirm-meta">
                    ({c.start}–{c.end})
                  </span>
                </li>
              ))}
            </ul>
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setPending(null)}>
                Cancel
              </button>
              <button type="button" className="btn primary" onClick={confirmAnyway}>
                Add anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
