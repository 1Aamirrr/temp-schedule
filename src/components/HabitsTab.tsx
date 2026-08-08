import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Flame, Plus, Trash2 } from 'lucide-react'
import type { Habit } from '../types'
import { api } from '../api'
import { addDays, istDateKey, todayKey } from '../calendar'
import { SkeletonCard } from './Skeleton'
import type { ToastType } from './Toast'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function cellLabel(dateKey: string): { day: number; month: string; week: string } {
  const d = new Date(`${dateKey}T00:00:00`)
  const day = d.getDate()
  const week = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(d)
  return { day, month: MONTHS_SHORT[d.getMonth()], week: week[0] }
}

function currentStreak(logDates: Set<string>): number {
  let streak = 0
  const cursor = new Date()
  if (!logDates.has(todayKey())) cursor.setDate(cursor.getDate() - 1)
  while (logDates.has(istDateKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export default function HabitsTab({
  notify,
  onChanged,
}: {
  notify: (msg: string, type?: ToastType) => void
  onChanged: () => Promise<void>
}) {
  const [habits, setHabits] = useState<Habit[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [range, setRange] = useState<7 | 30>(7)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const h = await api.getHabits()
      if (seq !== seqRef.current) return
      setHabits(h)
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e instanceof Error ? e.message : 'Failed to load habits', 'error')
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

  const days = useMemo(() => {
    return Array.from({ length: range }, (_, i) => istDateKey(addDays(new Date(), -(range - 1 - i))))
  }, [range])

  const addHabit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      notify('Enter a habit name', 'error')
      return
    }
    setSaving(true)
    try {
      const list = await api.addHabit(name.trim())
      setHabits(list)
      setName('')
      notify('Habit added')
      await onChanged()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add habit', 'error')
    } finally {
      setSaving(false)
      inputRef.current?.focus()
    }
  }

  const toggle = async (habit: Habit, date: string) => {
    const wasActive = habit.logs.some((l) => l.log_date === date)
    try {
      const res = await api.toggleHabit(habit.id, date)
      setHabits((prev) =>
        prev.map((h) => {
          if (h.id !== habit.id) return h
          const logs = res.active
            ? [...h.logs, { id: Date.now(), habit_id: h.id, log_date: date, created_at: '' }]
            : h.logs.filter((l) => l.log_date !== date)
          return { ...h, logs }
        }),
      )
      notify(res.active ? 'Logged' : 'Removed')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update habit', 'error')
      if (wasActive) await load()
    }
  }

  const removeHabit = async (habit: Habit) => {
    if (!window.confirm(`Delete habit “${habit.name}” and all its logs?`)) return
    try {
      await api.deleteHabit(habit.id)
      setHabits((prev) => prev.filter((h) => h.id !== habit.id))
      notify('Habit deleted')
      await onChanged()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to delete habit', 'error')
    }
  }

  const habitLogDates = (h: Habit) => new Set(h.logs.map((l) => l.log_date))

  return (
    <section data-tour="habits-list">
      <div className="tasks-header">
        <h2 className="section-title">Habits</h2>
        <div className="seg seg-small" role="group" aria-label="Grid range">
          <button className={`seg-btn ${range === 7 ? 'active' : ''}`} onClick={() => setRange(7)}>
            7 days
          </button>
          <button className={`seg-btn ${range === 30 ? 'active' : ''}`} onClick={() => setRange(30)}>
            30 days
          </button>
        </div>
      </div>

      <form className="card add-habit-row" onSubmit={addHabit}>
        <input
          ref={inputRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Read 20 pages"
          aria-label="New habit name"
        />
        <button type="submit" className="btn primary" disabled={saving}>
          {saving ? 'Adding…' : <Plus size={20} aria-hidden="true" />}
        </button>
      </form>

      {loading ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </>
      ) : habits.length === 0 ? (
        <div className="empty-state">
          <Flame size={40} aria-hidden="true" />
          <p className="empty-title">No habits yet</p>
          <p className="empty-hint">Add a habit above and tap the cells each day you keep it up.</p>
        </div>
      ) : (
        <div className="habit-grid-wrap">
          <div className="habit-grid" style={{ gridTemplateColumns: `minmax(120px, 1fr) repeat(${days.length}, 26px)` }}>
            <div className="habit-head habit-corner">Habit</div>
            {days.map((d) => {
              const { day, month, week } = cellLabel(d)
              return (
                <div key={d} className="habit-head" title={d}>
                  <span className="hg-week">{week}</span>
                  <span className="hg-day">{day}</span>
                  <span className="hg-month">{month}</span>
                </div>
              )
            })}
            <div className="habit-head habit-corner">Streak</div>

            {habits.map((h) => {
              const logDates = habitLogDates(h)
              return (
                <>
                  <div className="habit-name" key={`n-${h.id}`}>
                    <span className="habit-name-text">{h.name}</span>
                    <div className="habit-count">
                      {currentStreak(logDates)} streak · {logDates.size} total
                    </div>
                  </div>
                  {days.map((d) => {
                    const active = logDates.has(d)
                    return (
                      <button
                        key={`${h.id}-${d}`}
                        className={`habit-cell${active ? ' active' : ''}`}
                        onClick={() => toggle(h, d)}
                        aria-label={`${h.name} — ${d}${active ? ' (logged)' : ''}`}
                        aria-pressed={active}
                        title={d}
                      />
                    )
                  })}
                  <button className="habit-del" onClick={() => removeHabit(h)} aria-label={`Delete ${h.name}`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
