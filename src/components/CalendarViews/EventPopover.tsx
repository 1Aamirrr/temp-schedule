import { CheckCircle2, Circle, Clock, MapPin } from 'lucide-react'
import type { CalendarEvent } from '../../types'
import { formatClock, formatDue } from '../../calendar'

export default function EventPopover({
  event,
  onClose,
  onEdit,
  onDelete,
  onToggleDone,
}: {
  event: CalendarEvent
  onClose: () => void
  onEdit: (event: CalendarEvent) => void
  onDelete: (event: CalendarEvent) => void
  onToggleDone?: (id: number, next: 'pending' | 'done') => void
}) {
  const isClass = event.kind === 'class'
  const classData = isClass ? event.data : null
  const taskData = !isClass ? event.data : null
  const d = event.data

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal event-popover" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isClass ? 'Class' : 'Task'}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="event-title">{d.title}</div>

        {isClass && classData && (
          <>
            <div className="event-meta">
              <Clock size={16} aria-hidden="true" />
              <span>{classData.day_of_week}</span>
            </div>
            <div className="event-meta">
              <Clock size={16} aria-hidden="true" />
              <span>
                {formatClock(classData.start_time)} – {formatClock(classData.end_time)}
              </span>
            </div>
            {classData.location && (
              <div className="event-meta">
                <MapPin size={16} aria-hidden="true" />
                <span>{classData.location}</span>
              </div>
            )}
          </>
        )}

        {taskData && (
          <>
            <div className="event-meta">
              <Clock size={16} aria-hidden="true" />
              <span>Due {formatDue(taskData.due_at)}</span>
            </div>
            <div className="event-meta">
              <span className={`badge ${taskData.priority}`}>{taskData.priority}</span>
              <span className={`badge ${taskData.status === 'done' ? 'done' : 'pending'}`}>{taskData.status}</span>
            </div>
          </>
        )}

        {d.description && <div className="event-desc">{d.description}</div>}

        <div className="modal-actions">
          {taskData && onToggleDone && (
            <button
              className="btn ghost"
              onClick={() => onToggleDone(taskData.id, taskData.status === 'done' ? 'pending' : 'done')}
            >
              {taskData.status === 'done' ? <Circle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
              {taskData.status === 'done' ? 'Mark pending' : 'Mark done'}
            </button>
          )}
          <button className="btn ghost" onClick={() => onEdit(event)}>
            Edit
          </button>
          <button className="btn ghost danger" onClick={() => onDelete(event)}>
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}
