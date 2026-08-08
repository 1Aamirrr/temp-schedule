import { useCallback, useEffect, useRef, useState } from 'react'
import { GraduationCap, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { GradeItem, GradesOverview } from '../types'
import { api } from '../api'
import { buildDateTimeLocalISO, formatDue, toDateTimeLocal } from '../calendar'
import { SkeletonCard } from './Skeleton'
import type { ToastType } from './Toast'

interface GradeForm {
  subject: string
  title: string
  max_marks: string
  obtained_marks: string
  weight: string
  due: string
}

const EMPTY_FORM: GradeForm = { subject: '', title: '', max_marks: '100', obtained_marks: '', weight: '1', due: '' }

function fmtPct(v: number | null): string {
  return v === null ? '—' : `${v.toFixed(1)}%`
}

export default function GradesTab({
  notify,
}: {
  notify: (msg: string, type?: ToastType) => void
}) {
  const [grades, setGrades] = useState<GradeItem[]>([])
  const [overview, setOverview] = useState<GradesOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<GradeItem | null>(null)
  const [form, setForm] = useState<GradeForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const seqRef = useRef(0)
  const titleRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const [g, ov] = await Promise.all([api.getGrades(), api.gradesOverview()])
      if (seq !== seqRef.current) return
      setGrades(g)
      setOverview(ov)
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e instanceof Error ? e.message : 'Failed to load grades', 'error')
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
      const t = window.setTimeout(() => titleRef.current?.focus(), 50)
      return () => window.clearTimeout(t)
    }
  }, [modalOpen])

  const openAdd = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setModalOpen(true)
  }

  const openEdit = (g: GradeItem) => {
    setEditing(g)
    setForm({
      subject: g.subject,
      title: g.title,
      max_marks: String(g.max_marks),
      obtained_marks: g.obtained_marks === null ? '' : String(g.obtained_marks),
      weight: String(g.weight),
      due: g.due_at ? toDateTimeLocal(g.due_at) : '',
    })
    setModalOpen(true)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const max = Number(form.max_marks)
    if (!form.subject.trim() || !form.title.trim()) {
      notify('Subject and title are required', 'error')
      return
    }
    if (!Number.isFinite(max) || max <= 0) {
      notify('Max marks must be greater than 0', 'error')
      return
    }
    const weight = Number(form.weight)
    if (!Number.isFinite(weight) || weight <= 0) {
      notify('Weight must be greater than 0', 'error')
      return
    }
    let obtained: number | null = null
    if (form.obtained_marks.trim() !== '') {
      obtained = Number(form.obtained_marks)
      if (!Number.isFinite(obtained) || obtained < 0) {
        notify('Obtained marks must be a number >= 0', 'error')
        return
      }
      if (obtained > max) {
        notify('Obtained marks cannot exceed max marks', 'error')
        return
      }
    }
    let due: string | null = null
    if (form.due) {
      const iso = buildDateTimeLocalISO(form.due)
      if (!iso) {
        notify('Invalid due date', 'error')
        return
      }
      due = iso
    }

    setSaving(true)
    const payload = {
      subject: form.subject.trim(),
      title: form.title.trim(),
      max_marks: max,
      obtained_marks: obtained,
      weight,
      due_at: due,
    }
    try {
      if (editing) {
        await api.updateGrade(editing.id, payload)
        notify('Grade updated')
      } else {
        await api.addGrade(payload)
        notify('Grade added')
      }
      setModalOpen(false)
      await load()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save grade', 'error')
    } finally {
      setSaving(false)
    }
  }

  const removeGrade = async (g: GradeItem) => {
    try {
      await api.deleteGrade(g.id)
      notify('Grade deleted')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete grade', 'error')
    }
  }

  const overall = overview?.overall
  const overallWidth = overall?.weighted !== null && overall?.weighted !== undefined ? Math.max(0, Math.min(100, overall.weighted)) : 0

  return (
    <section>
      <div className="tasks-header">
        <h2 className="section-title">Grades</h2>
        <button className="btn ghost small" onClick={openAdd}>
          <Plus size={16} aria-hidden="true" /> Add grade
        </button>
      </div>

      {loading ? (
        <>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={3} />
        </>
      ) : grades.length === 0 ? (
        <div className="empty-state">
          <GraduationCap size={40} aria-hidden="true" />
          <p className="empty-title">No grades yet</p>
          <p className="empty-hint">Track assignments and marks to see your overall standing.</p>
          <button className="btn primary" onClick={openAdd}>
            <Plus size={16} aria-hidden="true" /> Add your first grade
          </button>
        </div>
      ) : (
        <>
          {overall && (
            <div className="stat-row">
              <div className="stat-card">
                <div className="stat-value">
                  {fmtPct(overall.weighted)} <span className="stat-grade">{overall.grade}</span>
                </div>
                <div className="stat-label">Weighted overall</div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${overallWidth}%` }} />
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-value">
                  {overall.obtainedTotal} / {overall.maxTotal}
                </div>
                <div className="stat-label">Marks earned</div>
              </div>
            </div>
          )}

          {overview && overview.subjects.length > 0 && (
            <section className="subject-grid">
              {overview.subjects.map((s) => {
                const w = s.weighted !== null ? Math.max(0, Math.min(100, s.weighted)) : 0
                return (
                  <div className="card subject-card" key={s.subject}>
                    <div className="subject-head">
                      <span className="card-title">{s.subject}</span>
                      <span className="stat-grade">{s.grade}</span>
                    </div>
                    <div className="card-meta">
                      {s.count} assignment{s.count === 1 ? '' : 's'} · {fmtPct(s.weighted)} weighted
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${w}%` }} />
                    </div>
                  </div>
                )
              })}
            </section>
          )}

    <section data-tour="grades-list">
            <h3 className="section-title">Assignments</h3>
            {grades.map((g) => (
              <div className="card grade-row" key={g.id}>
                <div className="card-main">
                  <div className="card-title">{g.title}</div>
                  <div className="card-meta">{g.subject} · weight {g.weight}</div>
                  {g.due_at && <div className="card-meta">Due {formatDue(g.due_at)}</div>}
                </div>
                <div className="grade-marks">
                  <span className="grade-obtained">{g.obtained_marks === null ? '—' : g.obtained_marks}</span>
                  <span className="grade-max">/ {g.max_marks}</span>
                </div>
                <button className="icon-btn" onClick={() => openEdit(g)} aria-label="Edit grade">
                  <Pencil size={18} />
                </button>
                <button className="icon-btn" onClick={() => removeGrade(g)} aria-label="Delete grade">
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </section>
        </>
      )}

      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
            <div className="modal-header">
              <h3>{editing ? 'Edit grade' : 'Add grade'}</h3>
              <button type="button" className="icon-btn" onClick={() => setModalOpen(false)} aria-label="Close">
                <X size={20} />
              </button>
            </div>
            <label className="field">
              Subject
              <input
                ref={titleRef}
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder="e.g. Physics"
                required
              />
            </label>
            <label className="field">
              Title
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Midterm exam"
                required
              />
            </label>
            <div className="row">
              <label className="field">
                Max marks
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.max_marks}
                  onChange={(e) => setForm({ ...form, max_marks: e.target.value })}
                />
              </label>
              <label className="field">
                Obtained
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.obtained_marks}
                  onChange={(e) => setForm({ ...form, obtained_marks: e.target.value })}
                  placeholder="—"
                />
              </label>
            </div>
            <div className="row">
              <label className="field">
                Weight
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.weight}
                  onChange={(e) => setForm({ ...form, weight: e.target.value })}
                />
              </label>
              <label className="field">
                Due date
                <input type="datetime-local" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Add grade'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
