import { useMemo, useRef, useState } from 'react'
import { GraduationCap } from 'lucide-react'
import type { CalendarEvent, Exam, TaskItem, TimetableEntry } from '../../types'
import {
  HOUR_H,
  HOURS_PER_DAY,
  WEEKDAYS_SHORT,
  formatISTClock,
  istDateKey,
  isToday,
  nowMinutes,
  padTime,
  taskMinutes,
  timeToMinutes,
  weekdayName,
} from '../../calendar'
import { findConflicts, type ConflictCheckItem } from '../../conflicts'
import type { ToastType } from '../Toast'

interface PlacedClass {
  entry: TimetableEntry
  startMin: number
  endMin: number
  col: number
  colCount: number
}

interface PlacedTask {
  task: TaskItem
  minutes: number | null
}

interface DayCol {
  day: Date
  key: string
  weekday: string
  classes: PlacedClass[]
  tasks: PlacedTask[]
  exams: Exam[]
}

interface DragState {
  ev: CalendarEvent
  originLeft: number
  originTop: number
  width: number
  height: number
  offsetMin: number
  curX: number
  curY: number
  targetColKey: string | null
  targetMin: number
}

function layoutClasses(entries: TimetableEntry[]): PlacedClass[] {
  const evs = entries
    .map((entry) => {
      const startMin = timeToMinutes(entry.start_time)
      const endMin = Math.max(timeToMinutes(entry.end_time), startMin + 15)
      return { entry, startMin, endMin }
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin)
  const lanes: { end: number }[] = []
  const placed = evs.map((e) => {
    let idx = lanes.findIndex((l) => l.end <= e.startMin)
    if (idx === -1) {
      idx = lanes.length
      lanes.push({ end: e.endMin })
    } else {
      lanes[idx] = { end: e.endMin }
    }
    return { ...e, col: idx }
  })
  const colCount = lanes.length
  return placed.map((p) => ({ entry: p.entry, startMin: p.startMin, endMin: p.endMin, col: p.col, colCount }))
}

function hourLabel(h: number): string {
  if (h === 0) return '12 AM'
  if (h < 12) return `${h} AM`
  if (h === 12) return '12 PM'
  return `${h - 12} PM`
}

function planMinutes(task: TaskItem): number | null {
  return task.planned_start ? taskMinutes(task.planned_start) : null
}

export default function TimeGrid({
  days,
  timetable,
  tasks,
  exams,
  notify,
  onSlotClick,
  onEventClick,
  onMoveEvent,
}: {
  days: Date[]
  timetable: TimetableEntry[]
  tasks: TaskItem[]
  exams?: Exam[]
  notify?: (msg: string, type?: ToastType) => void
  onSlotClick: (day: Date, time: string) => void
  onEventClick: (ev: CalendarEvent) => void
  onMoveEvent?: (ev: CalendarEvent, day: Date, minutes: number) => void
}) {
  const cols = useMemo<DayCol[]>(() => {
    const classesByWeekday = new Map<string, TimetableEntry[]>()
    for (const e of timetable) {
      const arr = classesByWeekday.get(e.day_of_week)
      if (arr) arr.push(e)
      else classesByWeekday.set(e.day_of_week, [e])
    }
    const tasksByDay = new Map<string, TaskItem[]>()
    for (const t of tasks) {
      const due = t.due_at ? istDateKey(new Date(t.due_at)) : null
      const planned = t.planned_start ? istDateKey(new Date(t.planned_start)) : null
      const k = due || planned
      if (!k) continue
      const arr = tasksByDay.get(k)
      if (arr) arr.push(t)
      else tasksByDay.set(k, [t])
    }
    const examsByDay = new Map<string, Exam[]>()
    for (const ex of exams ?? []) {
      const arr = examsByDay.get(ex.exam_date)
      if (arr) arr.push(ex)
      else examsByDay.set(ex.exam_date, [ex])
    }
    return days.map((day) => {
      const key = istDateKey(day)
      return {
        day,
        key,
        weekday: weekdayName(day),
        classes: layoutClasses(classesByWeekday.get(weekdayName(day)) ?? []),
        tasks: (tasksByDay.get(key) ?? []).map((task) => ({
          task,
          minutes: taskMinutes(task.due_at),
        })),
        exams: examsByDay.get(key) ?? [],
      }
    })
  }, [days, timetable, tasks, exams])

  const gridRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const didDrag = useRef(false)

  const showNow = useMemo(() => days.some((d) => isToday(d)), [days])
  const nowTop = (nowMinutes() / 60) * HOUR_H
  const gridHeight = HOURS_PER_DAY * HOUR_H
  const template = `var(--gutter-width, 56px) repeat(${days.length}, minmax(0, 1fr))`

  const handleColClick = (day: Date) => (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    let h = Math.floor(y / HOUR_H)
    h = Math.min(Math.max(h, 0), HOURS_PER_DAY - 1)
    onSlotClick(day, padTime(h * 60))
  }

  const beginDrag = (ev: CalendarEvent) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const target = e.currentTarget as HTMLElement
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      /* capture unsupported */
    }
    const rect = target.getBoundingClientRect()
    const gridRect = gridRef.current?.getBoundingClientRect()
    const originMin = gridRect ? ((e.clientY - gridRect.top) / HOUR_H) * 60 : 0
    const offsetMin = originMin - (ev.kind === 'class' ? timeToMinutes(ev.data.start_time) : (taskMinutes(ev.data.due_at) ?? 0))
    const state: DragState = {
      ev,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
      offsetMin,
      curX: e.clientX,
      curY: e.clientY,
      targetColKey: null,
      targetMin: 0,
    }
    dragRef.current = state
    setDrag(state)
  }

  const updateDrag = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragRef.current
    if (!state) return
    e.preventDefault()
    const gridRect = gridRef.current?.getBoundingClientRect()
    let targetMin = 0
    if (gridRect) {
      targetMin = ((e.clientY - gridRect.top) / HOUR_H) * 60 - state.offsetMin
    }
    targetMin = Math.round(targetMin / 15) * 15
    targetMin = Math.max(0, Math.min(targetMin, HOURS_PER_DAY * 60 - 15))

    let targetColKey: string | null = null
    const el = document.elementFromPoint(e.clientX, e.clientY)
    const colEl = el?.closest?.('[data-col-key]') as HTMLElement | null
    if (colEl?.dataset.colKey) targetColKey = colEl.dataset.colKey

    const next = { ...state, curX: e.clientX, curY: e.clientY, targetMin, targetColKey }
    dragRef.current = next
    setDrag(next)
  }

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragRef.current
    dragRef.current = null
    setDrag(null)
    if (!state || !state.targetColKey) return
    try {
      ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
    } catch {
      /* ignore */
    }
    const col = cols.find((c) => c.key === state.targetColKey)
    if (!col) return
    didDrag.current = true
    window.setTimeout(() => {
      didDrag.current = false
    }, 0)
    if (state.ev.kind === 'class') {
      const c = state.ev.data
      const dur = Math.max(timeToMinutes(c.end_time) - timeToMinutes(c.start_time), 30)
      const candidate: ConflictCheckItem = {
        day_of_week: weekdayName(col.day),
        start: padTime(state.targetMin),
        end: padTime(state.targetMin + dur),
        title: c.title,
      }
      const others: ConflictCheckItem[] = [
        ...col.classes
          .filter((cl) => cl.entry.id !== c.id)
          .map((cl) => ({
            day_of_week: weekdayName(col.day),
            start: cl.entry.start_time,
            end: cl.entry.end_time,
            title: cl.entry.title,
          })),
        ...col.tasks.flatMap((t) => {
          const ps = t.task.planned_start ?? t.task.due_at
          const pe = t.task.planned_end ?? t.task.due_at
          if (!ps || !pe) return []
          return [{ planned_start: ps, planned_end: pe, title: t.task.title }]
        }),
      ]
      const overlaps = findConflicts(candidate, others)
      if (overlaps.length > 0) {
        notify?.(`Overlaps ${overlaps[0].title}`, 'error')
        return
      }
    }
    onMoveEvent?.(state.ev, col.day, state.targetMin)
  }

  const cancelDrag = () => {
    dragRef.current = null
    setDrag(null)
  }

  const clickGuard = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation()
    if (didDrag.current) return
    fn()
  }

  const colHasDragTarget = (key: string) => drag?.targetColKey === key
  const dropTop = drag ? Math.min((drag.targetMin / 60) * HOUR_H, gridHeight - 2) : 0

  return (
    <div className="time-grid-wrap">
      <div className="time-head" style={{ gridTemplateColumns: template }}>
        <div className="time-head-spacer" />
        {cols.map((col) => (
          <div key={col.key} className={`time-head-cell${isToday(col.day) ? ' today' : ''}`}>
            <span className="hd-week">{WEEKDAYS_SHORT[col.day.getDay()]}</span>
            <span className="hd-num">{col.day.getDate()}</span>
            {col.exams.length > 0 && (
              <span
                className="head-exam"
                title={col.exams.map((ex) => `${ex.subject} — ${ex.exam_date}`).join('\n')}
              >
                <GraduationCap size={11} aria-hidden="true" />
                {col.exams.length > 1 ? `${col.exams.length} exams` : col.exams[0].subject}
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="time-grid" ref={gridRef} style={{ gridTemplateColumns: template }}>
        <div className="time-gutter">
          {Array.from({ length: HOURS_PER_DAY }, (_, h) => (
            <span key={h} className="time-label" style={{ top: h * HOUR_H }}>
              {hourLabel(h)}
            </span>
          ))}
        </div>

        {cols.map((col) => (
          <div
            key={col.key}
            data-col-key={col.key}
            className={`time-col${isToday(col.day) ? ' today' : ''}${colHasDragTarget(col.key) ? ' drop-target' : ''}`}
            style={{ height: gridHeight }}
            onClick={handleColClick(col.day)}
          >
            {Array.from({ length: HOURS_PER_DAY }, (_, h) => (
              <div key={h} className="hour-line" style={{ top: h * HOUR_H }} />
            ))}

            {colHasDragTarget(col.key) && <div className="drop-line" style={{ top: dropTop }} />}

            {col.tasks
              .filter((t) => t.minutes === null && !t.task.planned_start)
              .map((t) => (
                <button
                  key={`task-${t.task.id}`}
                  className={`time-task no-time${t.task.status === 'done' ? ' done' : ''}${onMoveEvent ? ' draggable' : ''}`}
                  onPointerDown={onMoveEvent ? beginDrag({ kind: 'task', data: t.task }) : undefined}
                  onPointerMove={onMoveEvent ? updateDrag : undefined}
                  onPointerUp={onMoveEvent ? endDrag : undefined}
                  onPointerCancel={cancelDrag}
                  onClick={clickGuard(() => onEventClick({ kind: 'task', data: t.task }))}
                  title={t.task.title}
                >
                  {t.task.title}
                </button>
              ))}

            {col.classes.map((c) => {
              const top = (c.startMin / 60) * HOUR_H
              const height = Math.max(((c.endMin - c.startMin) / 60) * HOUR_H, 20)
              const width = 100 / c.colCount
              return (
                <div
                  key={`class-${c.entry.id}`}
                  className={`ev-block${onMoveEvent ? ' draggable' : ''}`}
                  style={{
                    top,
                    height,
                    left: `calc(${(c.col / c.colCount) * 100}% + 1px)`,
                    width: `calc(${width}% - 3px)`,
                  }}
                  onPointerDown={onMoveEvent ? beginDrag({ kind: 'class', data: c.entry }) : undefined}
                  onPointerMove={onMoveEvent ? updateDrag : undefined}
                  onPointerUp={onMoveEvent ? endDrag : undefined}
                  onPointerCancel={cancelDrag}
                  onClick={clickGuard(() => onEventClick({ kind: 'class', data: c.entry }))}
                  title={`${c.entry.title} · ${c.entry.start_time}–${c.entry.end_time}`}
                >
                  <div className="ev-title">{c.entry.title}</div>
                  <div className="ev-time">
                    {c.entry.start_time} – {c.entry.end_time}
                  </div>
                </div>
              )
            })}

            {col.tasks
              .filter((t) => t.minutes === null && t.task.planned_start)
              .map((t) => {
                const top = Math.min(((planMinutes(t.task) ?? 0) / 60) * HOUR_H, gridHeight - 22)
                return (
                  <button
                    key={`task-${t.task.id}`}
                    className={`time-task planned${t.task.status === 'done' ? ' done' : ''}${onMoveEvent ? ' draggable' : ''}`}
                    style={{ top }}
                    onPointerDown={onMoveEvent ? beginDrag({ kind: 'task', data: t.task }) : undefined}
                    onPointerMove={onMoveEvent ? updateDrag : undefined}
                    onPointerUp={onMoveEvent ? endDrag : undefined}
                    onPointerCancel={cancelDrag}
                    onClick={clickGuard(() => onEventClick({ kind: 'task', data: t.task }))}
                    title={t.task.title}
                  >
                    {t.task.title}
                  </button>
                )
              })}

            {col.tasks
              .filter((t) => t.minutes !== null)
              .map((t) => {
                const minutes = t.minutes as number
                const top = Math.min((minutes / 60) * HOUR_H, gridHeight - 22)
                const plannedLabel = t.task.planned_start ? ` · plan ${formatISTClock(t.task.planned_start)}` : ''
                return (
                  <button
                    key={`task-${t.task.id}`}
                    className={`time-task${t.task.status === 'done' ? ' done' : ''}${onMoveEvent ? ' draggable' : ''}`}
                    style={{ top }}
                    onPointerDown={onMoveEvent ? beginDrag({ kind: 'task', data: t.task }) : undefined}
                    onPointerMove={onMoveEvent ? updateDrag : undefined}
                    onPointerUp={onMoveEvent ? endDrag : undefined}
                    onPointerCancel={cancelDrag}
                    onClick={clickGuard(() => onEventClick({ kind: 'task', data: t.task }))}
                    title={t.task.title}
                  >
                    {t.task.title}
                    {plannedLabel && <span className="planned-label">{plannedLabel}</span>}
                  </button>
                )
              })}
          </div>
        ))}

        {showNow && <div className="now-line" style={{ top: nowTop }} />}
      </div>

      {drag && (
        <div
          className="drag-ghost"
          style={{
            left: drag.originLeft,
            top: drag.originTop,
            width: drag.width,
            height: drag.height,
            transform: `translate(${drag.curX - (drag.originLeft + drag.width / 2)}px, ${drag.curY - (drag.originTop + drag.height / 2)}px)`,
          }}
        >
          {drag.ev.data.title} · {padTime(drag.targetMin)}
        </div>
      )}
    </div>
  )
}
