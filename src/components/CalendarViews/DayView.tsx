import { useMemo } from 'react'
import { Plus } from 'lucide-react'
import type { CalendarEvent, Exam, TaskItem, TimetableEntry } from '../../types'
import { formatDayTitleLong } from '../../calendar'
import type { ToastType } from '../Toast'
import TimeGrid from './TimeGrid'

export default function DayView({
  day,
  timetable,
  tasks,
  exams,
  notify,
  onSlotClick,
  onEventClick,
  onAddAt,
  onAddTask,
  onMoveEvent,
}: {
  day: Date
  timetable: TimetableEntry[]
  tasks: TaskItem[]
  exams?: Exam[]
  notify?: (msg: string, type?: ToastType) => void
  onSlotClick: (day: Date, time: string) => void
  onEventClick: (ev: CalendarEvent) => void
  onAddAt: (day: Date, time?: string) => void
  onAddTask: (day: Date) => void
  onMoveEvent?: (ev: CalendarEvent, day: Date, minutes: number) => void
}) {
  const days = useMemo(() => [day], [day])
  return (
    <div className="day-view">
      <div className="day-add-bar">
        <h3 className="section-title day-title">{formatDayTitleLong(day)}</h3>
        <div className="day-add-actions">
          <button className="btn ghost small" onClick={() => onAddAt(day, '09:00')}>
            <Plus size={16} aria-hidden="true" /> Class
          </button>
          <button className="btn ghost small" onClick={() => onAddTask(day)}>
            <Plus size={16} aria-hidden="true" /> Task
          </button>
        </div>
      </div>
      <TimeGrid
        days={days}
        timetable={timetable}
        tasks={tasks}
        exams={exams}
        notify={notify}
        onSlotClick={onSlotClick}
        onEventClick={onEventClick}
        onMoveEvent={onMoveEvent}
      />
    </div>
  )
}
