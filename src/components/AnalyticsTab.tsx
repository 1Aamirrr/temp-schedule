import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../api'
import type { AnalyticsOverview, StudySession } from '../types'
import { buildDateTimeLocalISO } from '../calendar'
import type { ToastType } from './Toast'
import { ChartSkeleton, SkeletonCard } from './Skeleton'

const KOLKATA_TZ = 'Asia/Kolkata'
const SESSION_FMT = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: KOLKATA_TZ,
})

const PRIORITY_COLORS: Record<string, string> = {
  low: '#525252',
  medium: '#a3a3a3',
  high: '#ffffff',
}

const CHART_TICK = { fill: '#ffffff', fontSize: 12 }
const CHART_TICK_SMALL = { fill: '#ffffff', fontSize: 11 }
const CHART_GRID = 'rgba(255, 255, 255, 0.25)'
const CHART_AXIS = '#ffffff'
const CHART_BAR = '#ffffff'
const CHART_CURSOR = '#2a2a2a'
const TOOLTIP_STYLE = {
  backgroundColor: '#111111',
  border: '1px solid #2a2a2a',
  color: '#ffffff',
  borderRadius: 8,
}
const TOOLTIP_ITEM = { color: '#ffffff' }
const TOOLTIP_LABEL = { color: '#ffffff' }

function hoursBetween(start: string, end: string): number {
  const a = new Date(start).getTime()
  const b = new Date(end).getTime()
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return 0
  return (b - a) / 3_600_000
}

function formatHours(total: number): string {
  const h = Math.floor(total)
  const m = Math.round((total - h) * 60)
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

export default function AnalyticsTab({ notify }: { notify: (msg: string, type?: ToastType) => void }) {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null)
  const [sessions, setSessions] = useState<StudySession[]>([])
  const [loading, setLoading] = useState(true)
  const [subject, setSubject] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [saving, setSaving] = useState(false)
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const [ov, ss] = await Promise.all([api.analyticsOverview(), api.getStudySessions()])
      if (seq !== seqRef.current) return
      setOverview(ov)
      setSessions(ss)
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e instanceof Error ? e.message : 'Failed to load analytics', 'error')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    return () => {
      seqRef.current += 1
    }
  }, [])

  const weeklyTotal = sessions.reduce((sum, s) => sum + hoursBetween(s.start_time ?? '', s.end_time ?? ''), 0)

  const priorityData = overview
    ? Object.entries(overview.priorityCounts).map(([name, value]) => ({ name, value }))
    : []

  const addSession = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subject.trim() || !start || !end) {
      notify('Fill in subject, start and end', 'error')
      return
    }
    const startIso = buildDateTimeLocalISO(start)
    const endIso = buildDateTimeLocalISO(end)
    if (!startIso || !endIso) {
      notify('Invalid start or end time', 'error')
      return
    }
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      notify('End time must be after start time', 'error')
      return
    }
    setSaving(true)
    try {
      await api.addStudySession({
        subject: subject.trim(),
        start_time: startIso,
        end_time: endIso,
      })
      setSubject('')
      setStart('')
      setEnd('')
      notify('Session logged')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save session', 'error')
    } finally {
      setSaving(false)
    }
  }

  const removeSession = async (id: number) => {
    try {
      await api.deleteStudySession(id)
      notify('Session deleted')
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete session', 'error')
    }
  }

  return (
    <section>
      <div className="stat-row" data-tour="analytics-stats">
        <div className="stat-card">
          <div className="stat-value">{overview ? overview.streak : '—'}</div>
          <div className="stat-label">Day streak</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{overview ? overview.totalCompletions : '—'}</div>
          <div className="stat-label">Tasks done</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{formatHours(weeklyTotal)}</div>
          <div className="stat-label">Study this week</div>
        </div>
      </div>

      {loading ? (
        <>
          <ChartSkeleton />
          <ChartSkeleton />
          <ChartSkeleton />
        </>
      ) : (
        <>
          <div className="chart-card">
            <h3 className="section-title">Completions — last 7 days</h3>
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview?.weekly ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                  <XAxis dataKey="label" tick={CHART_TICK} axisLine={{ stroke: CHART_AXIS }} tickLine={{ stroke: CHART_AXIS }} />
                  <YAxis allowDecimals={false} tick={CHART_TICK} axisLine={{ stroke: CHART_AXIS }} tickLine={{ stroke: CHART_AXIS }} />
                  <Tooltip cursor={{ fill: CHART_CURSOR }} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM} labelStyle={TOOLTIP_LABEL} />
                  <Bar dataKey="count" name="Tasks done" fill={CHART_BAR} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="chart-card">
            <h3 className="section-title">Priority distribution</h3>
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={priorityData} dataKey="value" nameKey="name" innerRadius={40} outerRadius={70} paddingAngle={3}>
                    {priorityData.map((p) => (
                      <Cell key={p.name} fill={PRIORITY_COLORS[p.name] ?? '#737373'} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM} labelStyle={TOOLTIP_LABEL} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pie-legend">
                {priorityData.map((p) => (
                  <div key={p.name} className="pie-legend-item">
                    <span className="dot" style={{ background: PRIORITY_COLORS[p.name] ?? '#737373' }} />
                    {p.name} — {p.value}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="chart-card">
            <h3 className="section-title">Classes per weekday</h3>
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview?.classesPerWeekday ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                  <XAxis dataKey="day" tick={CHART_TICK_SMALL} axisLine={{ stroke: CHART_AXIS }} tickLine={{ stroke: CHART_AXIS }} />
                  <YAxis allowDecimals={false} tick={CHART_TICK} axisLine={{ stroke: CHART_AXIS }} tickLine={{ stroke: CHART_AXIS }} />
                  <Tooltip cursor={{ fill: CHART_CURSOR }} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM} labelStyle={TOOLTIP_LABEL} />
                  <Bar dataKey="count" name="Classes" fill={CHART_BAR} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      <div className="card">
        <h3 className="section-title">Log a study session</h3>
        <form onSubmit={addSession}>
          <label className="field">
            Subject
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Math" />
          </label>
          <div className="row">
            <label className="field">
              Start
              <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="field">
              End
              <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Saving…' : 'Log session'}
          </button>
        </form>
      </div>

      {loading ? (
        <SkeletonCard lines={2} />
      ) : sessions.length === 0 ? (
        <p className="hint">No study sessions logged yet.</p>
      ) : (
        <section>
          <h3 className="section-title">Recent sessions</h3>
          {sessions.map((s) => (
            <div className="card" key={s.id}>
              <div className="card-main">
                <div className="card-title">{s.subject}</div>
                <div className="card-meta">
                  {s.start_time ? SESSION_FMT.format(new Date(s.start_time)) : '—'} ·{' '}
                  {formatHours(hoursBetween(s.start_time ?? '', s.end_time ?? ''))}
                </div>
              </div>
              <button className="icon-btn" onClick={() => removeSession(s.id)} aria-label="Delete session">
                <X size={20} />
              </button>
            </div>
          ))}
        </section>
      )}
    </section>
  )
}
