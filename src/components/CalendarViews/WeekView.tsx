import { useMemo } from 'react'
import type { CalendarEvent, TaskItem, TimetableEntry } from '../../types'
import { weekDays } from '../../calendar'
import type { ToastType } from '../Toast'
import TimeGrid from './TimeGrid'

export default function WeekView({
  cursor,
  timetable,
  tasks,
  notify,
  onSlotClick,
  onEventClick,
  onMoveEvent,
}: {
  cursor: Date
  timetable: TimetableEntry[]
  tasks: TaskItem[]
  notify?: (msg: string, type?: ToastType) => void
  onSlotClick: (day: Date, time: string) => void
  onEventClick: (ev: CalendarEvent) => void
  onMoveEvent?: (ev: CalendarEvent, day: Date, minutes: number) => void
}) {
  const days = useMemo(() => weekDays(cursor), [cursor])
  return (
    <div className="week-view">
      <TimeGrid
        days={days}
        timetable={timetable}
        tasks={tasks}
        notify={notify}
        onSlotClick={onSlotClick}
        onEventClick={onEventClick}
        onMoveEvent={onMoveEvent}
      />
    </div>
  )
}
