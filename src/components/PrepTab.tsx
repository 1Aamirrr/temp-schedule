import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleAlert,
  Clock,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import type { RevisionItem, SyllabusItem, SyllabusOverview, SyllabusStatus } from '../types'
import { api } from '../api'
import { daysBetween, todayKey } from '../calendar'
import { SkeletonCard } from './Skeleton'
import type { ToastType } from './Toast'

const STATUS_LABELS: Record<SyllabusStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
}

const STATUS_ORDER: SyllabusStatus[] = ['not_started', 'in_progress', 'done']

function nextStatus(status: SyllabusStatus): SyllabusStatus {
  return STATUS_ORDER[(STATUS_ORDER.indexOf(status) + 1) % STATUS_ORDER.length]
}

function formatRevisionDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`)
  if (Number.isNaN(d.getTime())) return dateStr
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(d)
}

export default function PrepTab({
  notify,
}: {
  notify: (msg: string, type?: ToastType) => void
}) {
  const [syllabus, setSyllabus] = useState<SyllabusItem[]>([])
  const [overview, setOverview] = useState<SyllabusOverview | null>(null)
  const [revisions, setRevisions] = useState<RevisionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [newChapters, setNewChapters] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null)
  const [addSel, setAddSel] = useState('__new__')
  const [addNewSubject, setAddNewSubject] = useState('')
  const [addChapter, setAddChapter] = useState('')
  const seqRef = useRef(0)
  const expandedOnce = useRef(false)
  const addInputRef = useRef<HTMLInputElement | null>(null)
  const chapterInputs = useRef<Record<string, HTMLInputElement | null>>({})

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const [sy, ov, rev] = await Promise.all([api.getSyllabus(), api.getSyllabusOverview(), api.getRevisions()])
      if (seq !== seqRef.current) return
      setSyllabus(sy)
      setOverview(ov)
      setRevisions(rev)
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e instanceof Error ? e.message : 'Failed to load exam prep', 'error')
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
    if (!expandedOnce.current && overview && overview.subjects.length > 0) {
      expandedOnce.current = true
      setExpanded(new Set([overview.subjects[0].subject]))
    }
  }, [overview])

  const subjects = useMemo(() => (overview?.subjects ?? []).map((s) => s.subject), [overview])

  const chaptersBySubject = useMemo(() => {
    const map = new Map<string, SyllabusItem[]>()
    for (const item of syllabus) {
      const list = map.get(item.subject)
      if (list) list.push(item)
      else map.set(item.subject, [item])
    }
    for (const list of map.values()) list.sort((a, b) => a.order_index - b.order_index)
    return map
  }, [syllabus])

  const today = todayKey()

  const upcoming = useMemo(
    () =>
      revisions
        .filter((r) => r.revision_date >= today && daysBetween(today, r.revision_date) <= 14)
        .sort((a, b) => a.revision_date.localeCompare(b.revision_date)),
    [revisions, today],
  )
  const overdue = useMemo(
    () =>
      revisions
        .filter((r) => r.revision_date < today && !r.done)
        .sort((a, b) => a.revision_date.localeCompare(b.revision_date)),
    [revisions, today],
  )

  const toggleExpand = (subject: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(subject)) next.delete(subject)
      else next.add(subject)
      return next
    })
  }

  const planSunday = async () => {
    setSaving(true)
    try {
      const res = await api.generateRevisions()
      notify(`Created ${res.created} Sunday revision slots`)
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to plan Sunday revisions', 'error')
    } finally {
      setSaving(false)
    }
  }

  const addChapterTo = async (subject: string, chapter: string) => {
    if (!subject.trim()) {
      notify('Subject is required', 'error')
      return
    }
    const name = chapter.trim()
    if (!name) {
      notify('Chapter name is required', 'error')
      return
    }
    setSaving(true)
    try {
      const existing = chaptersBySubject.get(subject) ?? []
      const orderIndex = existing.reduce((max, c) => Math.max(max, c.order_index), -1) + 1
      await api.createSyllabus({ subject: subject.trim(), chapter: name, order_index: orderIndex })
      notify('Chapter added')
      setNewChapters((prev) => ({ ...prev, [subject]: '' }))
      setAddChapter('')
      setAddNewSubject('')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to add chapter', 'error')
    } finally {
      setSaving(false)
    }
  }

  const submitGlobalAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    let subject = ''
    if (subjects.length === 0) {
      subject = addNewSubject
    } else if (addSel === '__new__') {
      subject = addNewSubject
    } else {
      subject = addSel
    }
    await addChapterTo(subject, addChapter)
  }

  const cycleStatus = async (item: SyllabusItem) => {
    const target = nextStatus(item.status)
    setSaving(true)
    try {
      await api.updateSyllabus(item.id, { status: target })
      if (target === 'done') {
        const hasRevision = revisions.some((r) => r.subject === item.subject && r.chapter === item.chapter)
        notify(hasRevision ? 'Marked done — revision scheduled for Sunday' : 'Marked done')
      } else if (target === 'in_progress') {
        notify('Marked in progress')
      } else {
        notify('Marked not started')
      }
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to update chapter', 'error')
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (item: SyllabusItem) => setEditing({ id: item.id, value: item.chapter })

  const saveEdit = async () => {
    if (!editing) return
    const name = editing.value.trim()
    if (!name) {
      notify('Chapter name is required', 'error')
      setEditing(null)
      return
    }
    setSaving(true)
    try {
      await api.updateSyllabus(editing.id, { chapter: name })
      notify('Chapter renamed')
      setEditing(null)
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to rename chapter', 'error')
    } finally {
      setSaving(false)
    }
  }

  const removeChapter = async (item: SyllabusItem) => {
    if (!window.confirm(`Delete chapter “${item.chapter}”?`)) return
    setSaving(true)
    try {
      await api.deleteSyllabus(item.id)
      notify('Chapter deleted')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete chapter', 'error')
    } finally {
      setSaving(false)
    }
  }

  const toggleRevision = async (r: RevisionItem) => {
    setSaving(true)
    try {
      await api.updateRevision(r.id, !r.done)
      notify(r.done ? 'Revision reopened' : 'Revision done')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to update revision', 'error')
    } finally {
      setSaving(false)
    }
  }

  const removeRevision = async (r: RevisionItem) => {
    if (!window.confirm(`Delete revision “${r.subject} — ${r.chapter}”?`)) return
    setSaving(true)
    try {
      await api.deleteRevision(r.id)
      notify('Revision deleted')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete revision', 'error')
    } finally {
      setSaving(false)
    }
  }

  const renderSubjectCard = (subject: string, subj: SyllabusOverview['subjects'][number]) => {
    const isExpanded = expanded.has(subject)
    const chapters = chaptersBySubject.get(subject) ?? []
    return (
      <div className="card prep-subject-card" key={subject}>
        <div className="subject-head">
          <div className="prep-subject-main">
            <div className="card-title">{subject}</div>
            <div className="card-meta">
              {subj.done}/{subj.total} chapters done{subj.inProgress > 0 && <> · {subj.inProgress} in progress</>}
            </div>
          </div>
          <button
            className="icon-btn"
            onClick={() => toggleExpand(subject)}
            aria-label={isExpanded ? 'Collapse chapters' : 'Expand chapters'}
            aria-expanded={isExpanded}
          >
            <ChevronDown size={18} aria-hidden="true" className={isExpanded ? 'chev-rot' : undefined} />
          </button>
        </div>
        <div className="progress-track" role="progressbar" aria-valuenow={subj.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="progress-fill" style={{ width: `${subj.percent}%` }} />
        </div>
        <div className="card-meta prep-next">
          {subj.nextChapter ? (
            <>
              <ArrowRight size={13} aria-hidden="true" /> Next: {subj.nextChapter.chapter}
            </>
          ) : (
            'All chapters done'
          )}
        </div>
        {isExpanded && (
          <div className="prep-chapters">
            {chapters.map((item) => (
              <div className="prep-chapter-row" key={item.id}>
                <button
                  className={`prep-status${item.status === 'done' ? ' done' : ''}`}
                  onClick={() => cycleStatus(item)}
                  title={`${item.chapter}: ${STATUS_LABELS[item.status]}. Tap to cycle status.`}
                  aria-label={`Mark ${item.chapter} ${nextStatus(item.status).replace('_', ' ')}`}
                >
                  {item.status === 'not_started' && <Circle size={18} aria-hidden="true" />}
                  {item.status === 'in_progress' && <Clock size={18} aria-hidden="true" />}
                  {item.status === 'done' && <CheckCircle2 size={18} aria-hidden="true" />}
                </button>
                <div className="prep-chapter-main">
                  <span className="prep-chapter-idx">{item.order_index + 1}</span>
                  {editing?.id === item.id ? (
                    <input
                      value={editing.value}
                      onChange={(e) => setEditing({ id: item.id, value: e.target.value })}
                      onBlur={saveEdit}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          saveEdit()
                        } else if (e.key === 'Escape') {
                          setEditing(null)
                        }
                      }}
                      autoFocus
                    />
                  ) : (
                    <span className="prep-chapter-name" title={item.chapter}>
                      {item.chapter}
                    </span>
                  )}
                  {item.target_date && (
                    <span className="prep-target-date">{formatRevisionDate(item.target_date)}</span>
                  )}
                  <span className={`badge prep-badge status-${item.status}`}>{STATUS_LABELS[item.status]}</span>
                </div>
                <button className="icon-btn small" onClick={() => startEdit(item)} aria-label="Edit chapter">
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button className="icon-btn small" onClick={() => removeChapter(item)} aria-label="Delete chapter">
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            <form
              className="prep-add-row"
              onSubmit={(e) => {
                e.preventDefault()
                addChapterTo(subject, newChapters[subject] ?? '')
              }}
            >
              <input
                ref={(el) => {
                  chapterInputs.current[subject] = el
                }}
                placeholder="Add chapter…"
                value={newChapters[subject] ?? ''}
                onChange={(e) => setNewChapters((prev) => ({ ...prev, [subject]: e.target.value }))}
              />
              <button className="icon-btn small" type="submit" aria-label="Add chapter" disabled={saving}>
                <Plus size={18} aria-hidden="true" />
              </button>
            </form>
          </div>
        )}
      </div>
    )
  }

  const renderRevisionRow = (r: RevisionItem, isOverdue: boolean) => (
    <div className="card exam-row" key={r.id}>
      <button
        className={`prep-status${r.done ? ' done' : ''}`}
        onClick={() => toggleRevision(r)}
        aria-label="Toggle revision done"
      >
        {r.done ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
      </button>
      <div className="card-main">
        <div className="card-title">
          {r.subject}
          <span className="card-meta"> · {r.chapter}</span>
          {isOverdue && (
            <span className="badge prep-badge status-overdue">
              <CircleAlert size={12} aria-hidden="true" /> Overdue
            </span>
          )}
        </div>
        <div className="card-meta">
          <CalendarDays size={13} aria-hidden="true" /> {formatRevisionDate(r.revision_date)}
        </div>
      </div>
      <button className="icon-btn small" onClick={() => removeRevision(r)} aria-label="Delete revision">
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </div>
  )

  return (
    <section data-tour="prep-list">
      <div className="tasks-header">
        <h2 className="section-title">Exam Prep</h2>
        <div className="tasks-actions">
          <button className="btn ghost small" onClick={planSunday} disabled={saving}>
            <CalendarPlus size={16} aria-hidden="true" /> Plan Sunday revisions
          </button>
        </div>
      </div>

      <form className="card prep-add-form" onSubmit={submitGlobalAdd}>
        {subjects.length > 0 ? (
          <select value={addSel} onChange={(e) => setAddSel(e.target.value)} aria-label="Subject">
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value="__new__">+ New subject</option>
          </select>
        ) : (
          <input
            placeholder="Subject"
            value={addNewSubject}
            onChange={(e) => setAddNewSubject(e.target.value)}
            aria-label="Subject"
          />
        )}
        {subjects.length > 0 && addSel === '__new__' && (
          <input
            placeholder="New subject name"
            value={addNewSubject}
            onChange={(e) => setAddNewSubject(e.target.value)}
            aria-label="New subject"
          />
        )}
        <input
          ref={addInputRef}
          placeholder="Chapter name"
          value={addChapter}
          onChange={(e) => setAddChapter(e.target.value)}
          aria-label="Chapter"
        />
        <button className="btn primary small" type="submit" disabled={saving}>
          <Plus size={16} aria-hidden="true" /> Add chapter
        </button>
      </form>

      {loading ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </>
      ) : syllabus.length === 0 ? (
        <div className="empty-state">
          <BookOpen size={40} aria-hidden="true" />
          <p className="empty-title">No syllabus yet</p>
          <p className="empty-hint">Add subjects and chapters to plan your exam prep.</p>
        </div>
      ) : (
        (overview?.subjects ?? []).map((s) => renderSubjectCard(s.subject, s))
      )}

      <section className="prep-revisions">
        <div className="tasks-header">
          <h3 className="section-title">Revisions</h3>
          <div className="tasks-actions">
            <button className="btn ghost small" onClick={planSunday} disabled={saving}>
              <CalendarPlus size={16} aria-hidden="true" /> Plan Sunday revisions
            </button>
          </div>
        </div>

        {overdue.length > 0 && (
          <section>
            <h4 className="prep-rev-head">
              <CircleAlert size={14} aria-hidden="true" /> Overdue
            </h4>
            {overdue.map((r) => renderRevisionRow(r, true))}
          </section>
        )}

        <section>
          <h4 className="prep-rev-head">Upcoming</h4>
          {upcoming.length > 0 ? (
            upcoming.map((r) => renderRevisionRow(r, false))
          ) : (
            <div className="empty-state compact">
              <p className="empty-hint">
                No revisions scheduled. Mark chapters done, then “Plan Sunday revisions” to create slots.
              </p>
            </div>
          )}
        </section>
      </section>
    </section>
  )
}
