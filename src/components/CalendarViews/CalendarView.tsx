import { useCallback, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ClipboardList, Clock, GraduationCap, Plus } from 'lucide-react'
import type { CalendarEvent, Exam, Routine, TaskItem, TimetableEntry, ViewMode } from '../../types'
import { api } from '../../api'
import {
  addDays,
  addMonths,
  buildDueISO,
  daysBetween,
  formatClock,
  formatDayTitle,
  formatMonthTitle,
  formatWeekTitle,
  istDateKey,
  nowMinutes,
  padTime,
  startOfDay,
  timeToMinutes,
  todayKey,
  todayWeekday,
  weekdayName,
} from '../../calendar'
import type { ToastType } from '../Toast'
import MonthView from './MonthView'
import WeekView from './WeekView'
import DayView from './DayView'
import EventModal, { type ModalConfig, type SubmitPayload } from './EventModal'
import EventPopover from './EventPopover'

const VIEW_LABELS: { id: ViewMode; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
]

export default function CalendarView({
  view,
  onViewChange,
  cursor,
  onCursorChange,
  timetable,
  tasks,
  routines,
  exams,
  notify,
  onChanged,
}: {
  view: ViewMode
  onViewChange: (v: ViewMode) => void
  cursor: Date
  onCursorChange: (d: Date) => void
  timetable: TimetableEntry[]
  tasks: TaskItem[]
  routines: Routine[]
  exams: Exam[]
  notify: (msg: string, type?: ToastType) => void
  onChanged: () => Promise<void>
}) {
  const [modal, setModal] = useState<ModalConfig | null>(null)
  const [popover, setPopover] = useState<CalendarEvent | null>(null)

  const title =
    view === 'month' ? formatMonthTitle(cursor) : view === 'week' ? formatWeekTitle(cursor) : formatDayTitle(cursor)

  const summary = useMemo(() => {
    const today = todayKey()
    const weekday = todayWeekday()
    const now = nowMinutes()
    const classesToday = timetable.filter((c) => c.day_of_week === weekday)
    const nextClass = classesToday
      .filter((c) => timeToMinutes(c.start_time) > now)
      .sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time))[0]
    const tasksDue = tasks.filter((t) => t.due_at && istDateKey(new Date(t.due_at)) === today)
    const nextExam = exams
      .filter((ex) => {
        const d = daysBetween(today, ex.exam_date)
        return d >= 0 && d <= 14
      })
      .sort((a, b) => a.exam_date.localeCompare(b.exam_date))[0]
    return { hasClasses: classesToday.length > 0, nextClass, tasksDueCount: tasksDue.length, nextExam }
  }, [timetable, tasks, exams])

  const showSummary = summary.hasClasses || summary.tasksDueCount > 0 || Boolean(summary.nextExam)

  const goPrev = () => {
    if (view === 'month') onCursorChange(addMonths(cursor, -1))
    else if (view === 'week') onCursorChange(addDays(cursor, -7))
    else onCursorChange(addDays(cursor, -1))
  }

  const goNext = () => {
    if (view === 'month') onCursorChange(addMonths(cursor, 1))
    else if (view === 'week') onCursorChange(addDays(cursor, 7))
    else onCursorChange(addDays(cursor, 1))
  }

  const goToday = () => onCursorChange(startOfDay(new Date()))

  const openAdd = useCallback((prefill: { day?: Date; time?: string; kind?: 'class' | 'task' } = {}) => {
    setPopover(null)
    setModal({
      mode: 'add',
      kind: prefill.kind ?? 'class',
      prefillDay: prefill.day ?? startOfDay(new Date()),
      prefillTime: prefill.time,
    })
  }, [])

  const openEdit = useCallback((event: CalendarEvent) => {
    setPopover(null)
    setModal({ mode: 'edit', kind: event.kind, event })
  }, [])

  const handleSubmit = async (payload: SubmitPayload) => {
    try {
      if (modal?.mode === 'edit' && modal.event) {
        const id = modal.event.data.id
        if (payload.kind === 'class') await api.updateTimetable(id, payload.data as Record<string, never>)
        else await api.updateTask(id, payload.data as Record<string, never>)
        notify('Updated')
      } else {
        if (payload.kind === 'class') await api.addTimetable(payload.data as never)
        else await api.addTask(payload.data as { title: string })
        notify('Added')
      }
      setModal(null)
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save', 'error')
    }
  }

  const handleDelete = async (event: CalendarEvent) => {
    try {
      if (event.kind === 'class') await api.deleteTimetable(event.data.id)
      else await api.deleteTask(event.data.id)
      notify('Deleted')
      setPopover(null)
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete', 'error')
    }
  }

  const handleToggleDone = async (id: number, next: 'pending' | 'done') => {
    try {
      await api.setTaskStatus(id, next)
      notify(next === 'done' ? 'Task completed' : 'Task reopened')
      setPopover(null)
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to update task', 'error')
    }
  }

  const openSlot = (day: Date, time: string) => {
    setModal({ mode: 'add', kind: 'class', prefillDay: day, prefillTime: time })
  }

  const handleMoveEvent = async (ev: CalendarEvent, day: Date, minutes: number) => {
    try {
      if (ev.kind === 'class') {
        const c = ev.data
        const dur = Math.max(timeToMinutes(c.end_time) - timeToMinutes(c.start_time), 30)
        await api.updateTimetable(c.id, {
          day_of_week: weekdayName(day),
          start_time: padTime(minutes),
          end_time: padTime(minutes + dur),
        })
        notify('Class moved')
      } else {
        const iso = buildDueISO(day, padTime(minutes))
        if (!iso) throw new Error('Invalid drop time')
        await api.updateTask(ev.data.id, { due_at: iso })
        notify('Task moved')
      }
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to move', 'error')
    }
  }

  return (
    <div className="cal-view">
      {showSummary && (
        <div className="today-summary card">
          <div className="today-summary-item">
            <Clock size={15} aria-hidden="true" />
            <span>
              {summary.nextClass ? (
                <>
                  Next class: <strong>{summary.nextClass.title}</strong> at {formatClock(summary.nextClass.start_time)} IST (
                  {Math.max(timeToMinutes(summary.nextClass.start_time) - nowMinutes(), 0)}m)
                </>
              ) : (
                'No classes today'
              )}
            </span>
          </div>
          {summary.tasksDueCount > 0 && (
            <div className="today-summary-item">
              <ClipboardList size={15} aria-hidden="true" />
              <span>
                {summary.tasksDueCount} task{summary.tasksDueCount > 1 ? 's' : ''} due today
              </span>
            </div>
          )}
          {summary.nextExam && (
            <div className="today-summary-item">
              <GraduationCap size={15} aria-hidden="true" />
              <span>
                Exam: <strong>{summary.nextExam.subject}</strong> in {daysBetween(todayKey(), summary.nextExam.exam_date)}{' '}
                day{daysBetween(todayKey(), summary.nextExam.exam_date) === 1 ? '' : 's'}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="cal-toolbar">
        <div className="view-switch" role="group" aria-label="View" data-tour="view-switch">
          {VIEW_LABELS.map((v) => (
            <button
              key={v.id}
              className={`view-btn${view === v.id ? ' active' : ''}`}
              onClick={() => onViewChange(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="cal-nav">
          <button className="cal-nav-btn" onClick={goPrev} aria-label="Previous">
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button className="cal-today" onClick={goToday}>
            Today
          </button>
          <button className="cal-nav-btn" onClick={goNext} aria-label="Next">
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="cal-title">{title}</div>
      </div>

      <div className="cal-content">
        {view === 'month' && (
          <MonthView
            cursor={cursor}
            timetable={timetable}
            tasks={tasks}
            exams={exams}
            onSelectDay={(d) => {
              onCursorChange(d)
              onViewChange('day')
            }}
            onAddAt={(d) => openAdd({ day: d })}
            onEventClick={setPopover}
          />
        )}
        {view === 'week' && (
          <WeekView
            cursor={cursor}
            timetable={timetable}
            tasks={tasks}
            notify={notify}
            onSlotClick={openSlot}
            onEventClick={setPopover}
            onMoveEvent={handleMoveEvent}
          />
        )}
        {view === 'day' && (
          <DayView
            day={cursor}
            timetable={timetable}
            tasks={tasks}
            exams={exams}
            notify={notify}
            onSlotClick={openSlot}
            onEventClick={setPopover}
            onAddAt={(d, t) => openAdd({ day: d, time: t })}
            onAddTask={(d) => openAdd({ day: d, time: '09:00', kind: 'task' })}
            onMoveEvent={handleMoveEvent}
          />
        )}
      </div>

      <button className="fab" onClick={() => openAdd({ day: startOfDay(new Date()) })} aria-label="Add" data-tour="fab">
        <Plus size={28} aria-hidden="true" />
      </button>

      {modal && (
        <EventModal
          config={modal}
          onClose={() => setModal(null)}
          onSubmit={handleSubmit}
          routines={routines}
          existingTimetable={timetable}
        />
      )}
      {popover && (
        <EventPopover
          event={popover}
          onClose={() => setPopover(null)}
          onEdit={openEdit}
          onDelete={handleDelete}
          onToggleDone={handleToggleDone}
        />
      )}
    </div>
  )
}
