import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, CalendarRange, GraduationCap, HelpCircle } from 'lucide-react'
import { api } from './api'
import type { Exam, Routine, Tab, TaskItem, TimetableEntry, ViewMode } from './types'
import AnalyticsTab from './components/AnalyticsTab'
import SettingsTab from './components/SettingsTab'
import TasksTab from './components/TasksTab'
import HabitsTab from './components/HabitsTab'
import GradesTab from './components/GradesTab'
import ExamsTab from './components/ExamsTab'
import PrepTab from './components/PrepTab'
import RoutineTab from './components/RoutineTab'
import CalendarView from './components/CalendarViews/CalendarView'
import { SkeletonCard } from './components/Skeleton'
import { ToastStack, type ToastItem, type ToastType } from './components/Toast'
import TutorialOverlay from './components/Tutorial/TutorialOverlay'
import { startOfDay } from './calendar'

const TABS: { id: Tab; label: string }[] = [
  { id: 'calendar', label: 'Calendar' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'routine', label: 'Routine' },
  { id: 'habits', label: 'Habits' },
  { id: 'grades', label: 'Grades' },
  { id: 'exams', label: 'Exams' },
  { id: 'prep', label: 'Prep' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'settings', label: 'Settings' },
]

export default function App() {
  const [tab, setTab] = useState<Tab>('calendar')
  const [view, setView] = useState<ViewMode>('month')
  const [cursor, setCursor] = useState<Date>(() => startOfDay(new Date()))
  const [timetable, setTimetable] = useState<TimetableEntry[]>([])
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [routines, setRoutines] = useState<Routine[]>([])
  const [exams, setExams] = useState<Exam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastId = useRef(0)
  const toastTimers = useRef<number[]>([])
  const loadSeq = useRef(0)
  const contentRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    return () => {
      toastTimers.current.forEach((t) => window.clearTimeout(t))
      toastTimers.current = []
    }
  }, [])

  useEffect(() => {
    if (tutorialOpen) return
    contentRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }, [tab, tutorialOpen])

  const notify = useCallback((message: string, type: ToastType = 'success') => {
    const id = ++toastId.current
    setToasts((prev) => [...prev, { id, message, type }])
    const timer = window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3200)
    toastTimers.current.push(timer)
  }, [])

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setError(null)
    try {
      const [tt, tk, rl, ex] = await Promise.all([
        api.getTimetable(),
        api.getTasks(),
        api.getRoutines(),
        api.getExams(),
      ])
      if (seq !== loadSeq.current) return
      setTimetable(tt)
      setTasks(tk)
      setRoutines(rl.routines)
      setExams(ex)
    } catch (e) {
      if (seq !== loadSeq.current) return
      setError(e instanceof Error ? e.message : 'Failed to load data')
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
    api
      .cleanupTasks()
      .then(() => {
        if (seq !== loadSeq.current) return
        api.getTasks().then((fresh) => {
          if (seq === loadSeq.current) setTasks(fresh)
        }).catch(() => {
          /* refresh best-effort */
        })
      })
      .catch(() => {
        /* cleanup is best-effort */
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (loading) return
    let seen = false
    try {
      seen = localStorage.getItem('tutorial_seen') === '1'
    } catch {
      /* ignore storage errors */
    }
    if (!seen) setTutorialOpen(true)
  }, [loading])

  const replayTutorial = () => {
    try {
      localStorage.removeItem('tutorial_seen')
    } catch {
      /* ignore storage errors */
    }
    setTutorialOpen(true)
  }

  const refresh = async () => {
    const seq = ++loadSeq.current
    try {
      const [tt, tk, rl, ex] = await Promise.all([
        api.getTimetable(),
        api.getTasks(),
        api.getRoutines(),
        api.getExams(),
      ])
      if (seq !== loadSeq.current) return
      setTimetable(tt)
      setTasks(tk)
      setRoutines(rl.routines)
      setExams(ex)
      setError(null)
    } catch (e) {
      if (seq !== loadSeq.current) return
      setError(e instanceof Error ? e.message : 'Failed to refresh')
    }
  }
  return (
    <div className="app">
      <header className="app-header">
        <div className="header-top">
          <h1>Schedule</h1>
          <button className="icon-btn" onClick={() => setTutorialOpen(true)} aria-label="Help" title="Help">
            <HelpCircle size={20} aria-hidden="true" />
          </button>
        </div>
        <nav className="tabs" aria-label="Tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab ${tab === t.id ? 'active' : ''}`}
              data-tour={`tab-${t.id}`}
              onClick={() => setTab(t.id)}
            >
              {t.id === 'routine' && <CalendarRange size={14} aria-hidden="true" />}
              {t.id === 'exams' && <GraduationCap size={14} aria-hidden="true" />}
              {t.id === 'prep' && <BookOpen size={14} aria-hidden="true" />}
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {error && (
        <div className="banner error">
          <span>{error}</span>
          <button onClick={load}>Retry</button>
        </div>
      )}

      <main ref={contentRef} className={`content${tab === 'calendar' ? ' calendar' : ''}`}>
        {loading && tab === 'calendar' && (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </>
        )}

        {!loading && tab === 'calendar' && (
          <CalendarView
            view={view}
            onViewChange={setView}
            cursor={cursor}
            onCursorChange={setCursor}
            timetable={timetable}
            tasks={tasks}
            routines={routines}
            exams={exams}
            notify={notify}
            onChanged={refresh}
          />
        )}

        {loading && tab === 'tasks' && (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </>
        )}

        {loading && tab === 'routine' && (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </>
        )}

        {loading && tab === 'exams' && (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </>
        )}

        {!loading && tab === 'tasks' && <TasksTab tasks={tasks} notify={notify} onChanged={refresh} />}

        {!loading && tab === 'routine' && (
          <RoutineTab
            timetable={timetable}
            tasks={tasks}
            routines={routines}
            notify={notify}
            onChanged={refresh}
            onNavigate={setTab}
          />
        )}

        {tab === 'habits' && <HabitsTab notify={notify} onChanged={refresh} />}
        {tab === 'grades' && <GradesTab notify={notify} />}
        {tab === 'exams' && <ExamsTab notify={notify} />}
        {tab === 'prep' && <PrepTab notify={notify} />}
        {tab === 'analytics' && <AnalyticsTab notify={notify} />}
        {tab === 'settings' && <SettingsTab notify={notify} onReplayTutorial={replayTutorial} />}
      </main>

      <ToastStack toasts={toasts} />

      <TutorialOverlay
        open={tutorialOpen}
        currentTab={tab}
        currentView={view}
        onClose={() => setTutorialOpen(false)}
        onNavigateTab={setTab}
        onSetView={setView}
      />
    </div>
  )
}
