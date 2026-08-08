import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, GraduationCap, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Exam } from '../types'
import { api } from '../api'
import { daysBetween, formatClock, todayKey } from '../calendar'
import { SkeletonCard } from './Skeleton'
import type { ToastType } from './Toast'

interface ExamForm {
  subject: string
  exam_date: string
  start_time: string
  notes: string
}

const EMPTY_FORM: ExamForm = { subject: '', exam_date: '', start_time: '', notes: '' }

function shortTime(t: string | null): string {
  if (!t) return ''
  return t.length >= 5 ? t.slice(0, 5) : t
}

function formatExamDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`)
  if (Number.isNaN(d.getTime())) return dateStr
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short' }).format(d)
}

function countdownLabel(days: number): string {
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  return `In ${days} days`
}

export default function ExamsTab({
  notify,
}: {
  notify: (msg: string, type?: ToastType) => void
}) {
  const [exams, setExams] = useState<Exam[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Exam | null>(null)
  const [form, setForm] = useState<ExamForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const seqRef = useRef(0)
  const subjectRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const data = await api.getExams()
      if (seq !== seqRef.current) return
      setExams(data)
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e instanceof Error ? e.message : 'Failed to load exams', 'error')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    load()
    return () => {
      seqRef.current += 1
    }
  }, [load])

  useEffect(() => {
    if (modalOpen) {
      const t = window.setTimeout(() => subjectRef.current?.focus(), 50)
      return () => window.clearTimeout(t)
    }
  }, [modalOpen])

  const openAdd = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setModalOpen(true)
  }

  const openEdit = (exam: Exam) => {
    setEditing(exam)
    setForm({
      subject: exam.subject,
      exam_date: exam.exam_date,
      start_time: shortTime(exam.start_time),
      notes: exam.notes ?? '',
    })
    setModalOpen(true)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const subject = form.subject.trim()
    if (!subject) {
      notify('Subject is required', 'error')
      return
    }
    if (!form.exam_date) {
      notify('Exam date is required', 'error')
      return
    }
    setSaving(true)
    const payload = {
      subject,
      exam_date: form.exam_date,
      start_time: form.start_time.trim() ? shortTime(form.start_time.trim()) : null,
      notes: form.notes.trim() || null,
    }
    try {
      if (editing) {
        await api.updateExam(editing.id, payload)
        notify('Exam updated')
      } else {
        await api.createExam(payload)
        notify('Exam added')
      }
      setModalOpen(false)
      await load()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save exam', 'error')
    } finally {
      setSaving(false)
    }
  }

  const removeExam = async (exam: Exam) => {
    if (!window.confirm(`Delete exam “${exam.subject}”?`)) return
    try {
      await api.deleteExam(exam.id)
      notify('Exam deleted')
      await load()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete exam', 'error')
    }
  }

  const today = todayKey()
  const upcoming = exams
    .filter((ex) => daysBetween(today, ex.exam_date) >= 0)
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date) || (a.start_time ?? '').localeCompare(b.start_time ?? ''))
  const past = exams
    .filter((ex) => daysBetween(today, ex.exam_date) < 0)
    .sort((a, b) => b.exam_date.localeCompare(a.exam_date) || (b.start_time ?? '').localeCompare(a.start_time ?? ''))
  const next = upcoming[0]

  const renderRow = (exam: Exam, isPast: boolean) => {
    const days = daysBetween(today, exam.exam_date)
    return (
      <div className={`card exam-row${isPast ? ' past' : ''}`} key={exam.id}>
        <div className="card-main">
          <div className="card-title">
            {exam.subject}
            {isPast && (
              <span className="badge done-badge">
                <CalendarDays size={12} aria-hidden="true" /> Done
              </span>
            )}
          </div>
          <div className="card-meta">
            <CalendarDays size={14} aria-hidden="true" />
            {formatExamDate(exam.exam_date)}
            {exam.start_time && <> · {formatClock(shortTime(exam.start_time))}</>}
            {isPast ? ' · past' : ` · ${countdownLabel(days)}`}
          </div>
          {exam.notes && <div className="card-meta">{exam.notes}</div>}
        </div>
        <button className="icon-btn" onClick={() => openEdit(exam)} aria-label="Edit exam">
          <Pencil size={18} aria-hidden="true" />
        </button>
        <button className="icon-btn" onClick={() => removeExam(exam)} aria-label="Delete exam">
          <Trash2 size={18} aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <section data-tour="exams-list">
      <div className="tasks-header">
        <h2 className="section-title">Exams</h2>
        <div className="tasks-actions">
          <button className="btn ghost small" onClick={openAdd}>
            <Plus size={16} aria-hidden="true" /> Add exam
          </button>
        </div>
      </div>

      {loading ? (
        <>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={3} />
        </>
      ) : exams.length === 0 ? (
        <div className="empty-state">
          <GraduationCap size={40} aria-hidden="true" />
          <p className="empty-title">No exams yet</p>
          <p className="empty-hint">Add your first exam date to keep countdowns and upcoming exams in one place.</p>
          <button className="btn primary" onClick={openAdd}>
            <Plus size={16} aria-hidden="true" /> Add your first exam
          </button>
        </div>
      ) : (
        <>
          {next && (
            <div className="stat-row">
              <div className="stat-card next-exam-card">
                <div className="next-exam-icon">
                  <GraduationCap size={20} aria-hidden="true" />
                </div>
                <div className="stat-value">{next.subject}</div>
                <div className="stat-label">
                  {formatExamDate(next.exam_date)}
                  {next.start_time && <> · {formatClock(shortTime(next.start_time))}</>} ·{' '}
                  {countdownLabel(daysBetween(today, next.exam_date))}
                </div>
              </div>
            </div>
          )}

          {upcoming.length > 0 && (
            <section>
              <h3 className="section-title">Upcoming</h3>
              {upcoming.map((ex) => renderRow(ex, false))}
            </section>
          )}

          {past.length > 0 && (
            <section>
              <h3 className="section-title">Past</h3>
              {past.map((ex) => renderRow(ex, true))}
            </section>
          )}
        </>
      )}

      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
            <div className="modal-header">
              <h3>{editing ? 'Edit exam' : 'Add exam'}</h3>
              <button type="button" className="icon-btn" onClick={() => setModalOpen(false)} aria-label="Close">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <label className="field">
              Subject
              <input
                ref={subjectRef}
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder="e.g. Physics"
                required
              />
            </label>
            <label className="field">
              Exam date
              <input
                type="date"
                value={form.exam_date}
                onChange={(e) => setForm({ ...form, exam_date: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Start time
              <input
                type="time"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
              />
            </label>
            <label className="field">
              Notes
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={2}
                placeholder="Room, topics, etc."
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Add exam'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
