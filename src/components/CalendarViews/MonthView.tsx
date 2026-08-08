import { useMemo } from 'react'
import { GraduationCap } from 'lucide-react'
import type { CalendarEvent, Exam, TaskItem, TimetableEntry } from '../../types'
import { istDateKey, isToday, monthGrid, taskMinutes, timeToMinutes, weekdayName, WEEKDAYS_SHORT } from '../../calendar'

const MAX_CHIPS = 3

type CellItem = CalendarEvent | { kind: 'exam'; data: Exam }

function itemTime(item: CellItem): number {
  if (item.kind === 'exam') return item.data.start_time ? timeToMinutes(item.data.start_time.slice(0, 5)) : 24 * 60
  if (item.kind === 'class') return timeToMinutes(item.data.start_time)
  return taskMinutes(item.data.due_at) ?? 24 * 60
}

export default function MonthView({
  cursor,
  timetable,
  tasks,
  exams,
  onSelectDay,
  onAddAt,
  onEventClick,
}: {
  cursor: Date
  timetable: TimetableEntry[]
  tasks: TaskItem[]
  exams?: Exam[]
  onSelectDay: (d: Date) => void
  onAddAt: (d: Date) => void
  onEventClick: (ev: CalendarEvent) => void
}) {
  const cells = useMemo(() => monthGrid(cursor), [cursor])
  const month = cursor.getMonth()

  const tasksByDay = useMemo(() => {
    const m = new Map<string, TaskItem[]>()
    for (const t of tasks) {
      if (!t.due_at) continue
      const k = istDateKey(new Date(t.due_at))
      if (!k) continue
      const arr = m.get(k)
      if (arr) arr.push(t)
      else m.set(k, [t])
    }
    return m
  }, [tasks])

  const classesByWeekday = useMemo(() => {
    const m = new Map<string, TimetableEntry[]>()
    for (const e of timetable) {
      const arr = m.get(e.day_of_week)
      if (arr) arr.push(e)
      else m.set(e.day_of_week, [e])
    }
    return m
  }, [timetable])

  const examsByDay = useMemo(() => {
    const m = new Map<string, Exam[]>()
    for (const ex of exams ?? []) {
      const arr = m.get(ex.exam_date)
      if (arr) arr.push(ex)
      else m.set(ex.exam_date, [ex])
    }
    return m
  }, [exams])

  return (
    <div className="month-view" data-tour="month-view">
      <div className="month-day-head">
        {WEEKDAYS_SHORT.map((d) => (
          <div key={d} className="month-day-head-cell">
            {d}
          </div>
        ))}
      </div>
      <div className="month-grid">
        {cells.map((cell) => {
          const key = istDateKey(cell)
          const classes = classesByWeekday.get(weekdayName(cell)) ?? []
          const dayTasks = tasksByDay.get(key) ?? []
          const dayExams = examsByDay.get(key) ?? []
          const events: CellItem[] = [
            ...classes.map((e) => ({ kind: 'class' as const, data: e })),
            ...dayTasks.map((t) => ({ kind: 'task' as const, data: t })),
            ...dayExams.map((ex) => ({ kind: 'exam' as const, data: ex })),
          ].sort((a, b) => itemTime(a) - itemTime(b))
          const dimmed = cell.getMonth() !== month
          const shown = events.slice(0, MAX_CHIPS)
          const more = events.length - shown.length
          return (
            <div
              key={key}
              className={`month-cell${dimmed ? ' dimmed' : ''}${isToday(cell) ? ' today' : ''}`}
              onClick={() => onSelectDay(cell)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectDay(cell)
                }
              }}
            >
              <button
                className="month-cell-add"
                onClick={(e) => {
                  e.stopPropagation()
                  onAddAt(cell)
                }}
                aria-label="Add event"
                title="Add event"
              >
                +
              </button>
              <span className="day-num">{cell.getDate()}</span>
              <div className="month-events">
                {shown.map((item) => {
                  if (item.kind === 'exam') {
                    return (
                      <span
                        key={`exam-${item.data.id}`}
                        className="chip exam"
                        title={`${item.data.subject} — ${item.data.exam_date}`}
                      >
                        <GraduationCap size={11} aria-hidden="true" />
                        {item.data.subject}
                      </span>
                    )
                  }
                  const ev = item
                  return (
                    <button
                      key={`${ev.kind}-${ev.data.id}`}
                      className={`chip ${ev.kind}${ev.kind === 'task' && ev.data.status === 'done' ? ' done' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onEventClick(ev)
                      }}
                      aria-label={`${ev.data.title} (${ev.kind === 'class' ? 'class' : 'task'})`}
                      title={ev.data.title}
                    >
                      <span className="chip-dot" />
                      {ev.data.title}
                    </button>
                  )
                })}
                {more > 0 && (
                  <button
                    className="chip-more"
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelectDay(cell)
                    }}
                    aria-label={`${more} more events`}
                  >
                    +{more} more
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
