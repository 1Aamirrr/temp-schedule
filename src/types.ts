export interface TimetableEntry {
  id: number
  day_of_week: string
  start_time: string
  end_time: string
  title: string
  description: string | null
  location: string | null
  tags: string[]
  notified: boolean | null
  routine_id?: number | null
  valid_from?: string | null
  valid_until?: string | null
  created_at: string
}

export interface Routine {
  id: number
  name: string
  is_active: boolean
  entry_count: number
  created_at: string
}

export interface RoutineList {
  routines: Routine[]
  active_id: number | null
}

export interface Exam {
  id: number
  subject: string
  exam_date: string
  start_time: string | null
  notes: string | null
  created_at: string
}

export type TaskPriority = 'low' | 'medium' | 'high'
export type TaskStatus = 'pending' | 'done'
export type Recurrence = 'daily' | 'weekly' | 'monthly' | null

export interface TaskItem {
  id: number
  title: string
  description: string | null
  due_at: string | null
  priority: TaskPriority
  status: TaskStatus
  recurrence: Recurrence
  tags: string[]
  planned_start: string | null
  planned_end: string | null
  notified: boolean | null
  archived?: boolean
  created_at: string
}

export interface StudySession {
  id: number
  subject: string
  start_time: string | null
  end_time: string | null
  created_at: string
}

export interface UserSettings {
  id: number
  telegram_bot_token: string | null
  telegram_chat_id: string | null
  created_at: string
  updated_at: string
}

export interface HabitLog {
  id: number
  habit_id: number
  log_date: string
  created_at: string
}

export interface Habit {
  id: number
  name: string
  created_at: string
  logs: HabitLog[]
}

export interface GradeItem {
  id: number
  subject: string
  title: string
  max_marks: number
  obtained_marks: number | null
  weight: number
  due_at: string | null
  created_at: string
}

export interface SubjectGrade {
  subject: string
  count: number
  maxTotal: number
  obtainedTotal: number
  percentage: number | null
  weighted: number | null
  grade: string
}

export interface GradesOverview {
  subjects: SubjectGrade[]
  overall: {
    count: number
    maxTotal: number
    obtainedTotal: number
    percentage: number | null
    weighted: number | null
    grade: string
  }
}

export interface WeeklyCount {
  date: string
  label: string
  count: number
}

export interface AnalyticsOverview {
  streak: number
  weekly: WeeklyCount[]
  priorityCounts: { low: number; medium: number; high: number }
  classesPerWeekday: { day: string; count: number }[]
  totalCompletions: number
}

export interface NotifySummary {
  configured: boolean
  message: string
  classesNotified: string[]
  tasksNotified: string[]
  skippedClasses: number
  skippedTasks: number
  dailySummarySent: boolean
  errors: string[]
}

export type ViewMode = 'month' | 'week' | 'day'

export type Tab = 'calendar' | 'tasks' | 'routine' | 'habits' | 'grades' | 'exams' | 'prep' | 'analytics' | 'settings'

export type SyllabusStatus = 'not_started' | 'in_progress' | 'done'

export interface SyllabusItem {
  id: number
  subject: string
  chapter: string
  status: SyllabusStatus
  order_index: number
  target_date: string | null
  notes: string | null
  created_at: string
}

export interface RevisionItem {
  id: number
  subject: string
  chapter: string
  revision_date: string
  done: boolean
  created_at: string
}

export interface PrepSubject {
  subject: string
  total: number
  done: number
  inProgress: number
  percent: number
  nextChapter: { id: number; chapter: string; order_index: number } | null
}

export interface SyllabusOverview {
  subjects: PrepSubject[]
  revisions: RevisionItem[]
  overdueRevisions: number
}

export type CalendarEvent =
  | { kind: 'class'; data: TimetableEntry }
  | { kind: 'task'; data: TaskItem }
