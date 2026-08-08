import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { Tab, ViewMode } from '../../types'

const SEEN_KEY = 'tutorial_seen'

export interface TourStep {
  id: string
  tab: Tab
  view?: ViewMode
  target?: string
  cardPosition?: 'top' | 'bottom'
  title: string
  description: string
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'calendar-month',
    tab: 'calendar',
    view: 'month',
    target: '[data-tour="month-view"]',
    title: 'Calendar',
    description:
      'This is your month view. Use the chevron buttons to move between months, tap a day to open its Day view, and tap the + inside a day to add a class or task. Event chips show what is scheduled, with a "+N more" chip when a day is full.',
  },
  {
    id: 'view-switch',
    tab: 'calendar',
    view: 'week',
    target: '[data-tour="view-switch"]',
    title: 'Week & Day views',
    description:
      'Switch between Month, Week and Day with this toggle. Week and Day views use a time grid: classes appear as timed blocks and tasks are pinned to their due time. Drag any class or task to move it to another day or time.',
  },
  {
    id: 'add-events',
    tab: 'calendar',
    view: 'week',
    target: '[data-tour="fab"]',
    cardPosition: 'top',
    title: 'Adding events',
    description:
      'Tap the + button to add anything. A modal opens where you toggle between Class and Task, then fill in the day, times, title, location or due date, priority and tags. Tasks can also repeat daily, weekly or monthly. Opening it from a slot prefills the day and time.',
  },
  {
    id: 'tasks',
    tab: 'tasks',
    target: '[data-tour="tasks-list"]',
    title: 'Tasks',
    description:
      'All your tasks live here. Tick the circle to mark a task done, use the badge to see priority at a glance, and delete tasks with the X. “Auto plan” slots your pending tasks into today’s free time between classes, and “Clear plan” removes them. Use the Active/Archived chips and tag chips to filter.',
  },
  {
    id: 'routine',
    tab: 'routine',
    target: '[data-tour="tab-routine"]',
    title: 'Routine',
    description:
      'Switch between weekly routines with the chips at the top — the calendar follows whichever routine is active. Create, rename or delete routines, and assign imported or quick-added classes to one. Paste a whole schedule as text and import it at once; rows can be marked “This week only” to apply just for the current week, and any overlapping classes are flagged for you to Keep or Drop before saving.',
  },
  {
    id: 'habits',
    tab: 'habits',
    target: '[data-tour="habits-list"]',
    title: 'Habits',
    description:
      'Track daily habits like reading or exercise. Add a habit, then tap a day cell to log it — tap again to remove. Switch between the last 7 or 30 days and watch your streak grow.',
  },
  {
    id: 'grades',
    tab: 'grades',
    target: '[data-tour="grades-list"]',
    title: 'Grades',
    description:
      'Record assignments and exams with max marks, marks obtained and a weight per subject. You get a weighted overall score and a grade letter for each subject.',
  },
  {
    id: 'exams',
    tab: 'exams',
    target: '[data-tour="exams-list"]',
    title: 'Exams',
    description:
      'Keep track of upcoming exam dates. The header shows your next exam with a countdown, upcoming exams are sorted by date, and finished exams move to a dimmed “Past” section. Exam days also show a GraduationCap marker on the Calendar.',
  },
  {
    id: 'prep',
    tab: 'prep',
    target: '[data-tour="prep-list"]',
    title: 'Prep',
    description:
      'Plan your exam prep here. Add chapters per subject and track them as you study. Mark a chapter done and “Plan Sunday revisions” auto-schedules revision slots on the next Sunday for every finished chapter.',
  },
  {
    id: 'analytics',
    tab: 'analytics',
    target: '[data-tour="analytics-stats"]',
    title: 'Analytics',
    description:
      'Track your study habits: day streak, weekly completion chart, priority distribution and classes per weekday. You can also log study sessions at the bottom.',
  },
  {
    id: 'settings',
    tab: 'settings',
    target: '[data-tour="settings-telegram"]',
    title: 'Settings',
    description:
      'Connect Telegram for 5-minute class alerts, 1-hour task reminders and an 8 AM daily summary. Reminders are sent by a server-side cron, so they work even when this app is closed. Export or import your data here — the theme is intentionally black-only. Replay this tutorial anytime from here or the ? button.',
  },
]

interface Spotlight {
  top: number
  left: number
  width: number
  height: number
}

function markTutorialSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    /* ignore storage errors */
  }
}

export default function TutorialOverlay({
  open,
  currentTab,
  currentView,
  onClose,
  onNavigateTab,
  onSetView,
}: {
  open: boolean
  currentTab: Tab
  currentView: ViewMode
  onClose: () => void
  onNavigateTab: (tab: Tab) => void
  onSetView: (view: ViewMode) => void
}) {
  const [phase, setPhase] = useState<'welcome' | 'tour'>('welcome')
  const [stepIndex, setStepIndex] = useState(0)
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null)
  const pendingRef = useRef<{ timers: number[]; frames: number[] }>({ timers: [], frames: [] })
  const openRef = useRef(open)
  openRef.current = open

  const cancelPending = useCallback(() => {
    pendingRef.current.timers.forEach((t) => window.clearTimeout(t))
    pendingRef.current.frames.forEach((f) => window.cancelAnimationFrame(f))
    pendingRef.current.timers = []
    pendingRef.current.frames = []
  }, [])

  useEffect(() => {
    if (open) {
      setPhase('welcome')
      setStepIndex(0)
      setSpotlight(null)
    } else {
      cancelPending()
    }
  }, [open, cancelPending])

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      if (document.body.style.overflow === 'hidden') document.body.style.overflow = prev
    }
  }, [open])

  const close = useCallback(() => {
    cancelPending()
    markTutorialSeen()
    setSpotlight(null)
    onClose()
  }, [cancelPending, onClose])

  const position = useCallback(
    (target?: string) => {
      cancelPending()
      if (!target) {
        setSpotlight(null)
        return
      }
      let tries = 0
      const attempt = () => {
        if (!openRef.current) return
        const el = document.querySelector<HTMLElement>(target)
        if (el) {
          el.scrollIntoView({ block: 'center', behavior: 'auto' })
          const frame = window.requestAnimationFrame(() => {
            if (!openRef.current) return
            const r = el.getBoundingClientRect()
            setSpotlight({ top: r.top, left: r.left, width: r.width, height: r.height })
          })
          pendingRef.current.frames.push(frame)
          return
        }
        tries += 1
        if (tries < 10) {
          const t = window.setTimeout(attempt, 120)
          pendingRef.current.timers.push(t)
        } else {
          // Target never appeared (e.g. its tab was unmounted). Bail out so the
          // app is never left behind a stuck, click-swallowing overlay.
          setSpotlight(null)
          close()
        }
      }
      attempt()
    },
    [cancelPending, close],
  )

  useEffect(() => {
    if (phase !== 'tour') return
    const step = TOUR_STEPS[stepIndex]
    let changed = false
    if (step.tab !== currentTab) {
      onNavigateTab(step.tab)
      changed = true
    }
    if (step.view && step.view !== currentView) {
      onSetView(step.view)
      changed = true
    }
    if (changed) return
    position(step.target)
  }, [phase, stepIndex, currentTab, currentView, onNavigateTab, onSetView, position])

  useEffect(() => {
    if (phase !== 'tour') return
    const step = TOUR_STEPS[stepIndex]
    const onResize = () => position(step.target)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [phase, stepIndex, position])

  const next = useCallback(() => {
    if (stepIndex >= TOUR_STEPS.length - 1) {
      close()
      return
    }
    setStepIndex(stepIndex + 1)
  }, [stepIndex, close])

  const back = useCallback(() => setStepIndex((i) => Math.max(0, i - 1)), [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      } else if (phase === 'tour') {
        if (e.key === 'ArrowRight' || e.key === 'Enter') {
          e.preventDefault()
          next()
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          back()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, phase, next, back, close])

  if (!open) return null

  if (phase === 'welcome') {
    return (
      <div className="tutorial-overlay" role="dialog" aria-modal="true" aria-label="Welcome to Schedule" onClick={close}>
        <div className="tutorial-card" onClick={(e) => e.stopPropagation()}>
          <div className="tut-icon">
            <CalendarDays size={44} aria-hidden="true" />
          </div>
          <h1>Schedule</h1>
          <p>Your schedule, classes and assignments — in one place.</p>
          <div className="tut-actions">
            <button className="btn primary" onClick={() => setPhase('tour')}>
              Start tour
            </button>
            <button className="btn ghost" onClick={close}>
              Skip
            </button>
          </div>
        </div>
      </div>
    )
  }

  const step = TOUR_STEPS[stepIndex]
  const isFirst = stepIndex === 0
  const isLast = stepIndex === TOUR_STEPS.length - 1
  const spotlightStyle = spotlight
    ? { top: spotlight.top, left: spotlight.left, width: spotlight.width, height: spotlight.height }
    : undefined

  return (
    <div
      className={`tour-overlay${spotlight ? '' : ' dim'}`}
      role="dialog"
      aria-modal="true"
      aria-label={step.title}
      onClick={close}
    >
      {spotlight && <div className="tour-spotlight" style={spotlightStyle} />}
      <div className={`tour-card${step.cardPosition === 'top' ? ' top' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="tour-head">
          <span className="tour-kicker">Tip</span>
          <button className="tour-close" onClick={close} aria-label="Skip tutorial">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <h3>{step.title}</h3>
        <p>{step.description}</p>
        <div className="tour-controls">
          <button className="tour-skip" onClick={close}>
            Skip
          </button>
          <span className="tour-count">
            {stepIndex + 1} / {TOUR_STEPS.length}
          </span>
          <div className="tour-nav">
            <button className="tour-btn ghost" onClick={back} disabled={isFirst}>
              <ChevronLeft size={18} aria-hidden="true" /> Back
            </button>
            <button className="tour-btn" onClick={next}>
              {isLast ? (
                <>
                  <Check size={18} aria-hidden="true" /> Got it — finish
                </>
              ) : (
                <>
                  Next <ChevronRight size={18} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
