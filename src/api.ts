import type {
  AnalyticsOverview,
  Exam,
  GradeItem,
  GradesOverview,
  Habit,
  NotifySummary,
  Recurrence,
  RevisionItem,
  Routine,
  RoutineList,
  StudySession,
  SyllabusItem,
  SyllabusOverview,
  TaskItem,
  TimetableEntry,
  UserSettings,
} from './types'

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error((body && (body as { error?: string }).error) || `Request failed (${res.status})`)
  }
  return body as T
}

export const api = {
  getTimetable: () => request<TimetableEntry[]>('/api/timetable'),
  addTimetable: (entry: Omit<TimetableEntry, 'id' | 'created_at' | 'notified'>) =>
    request<TimetableEntry[]>('/api/timetable', { method: 'POST', body: JSON.stringify(entry) }),
  deleteTimetable: (id: number) => request<unknown>(`/api/timetable/${id}`, { method: 'DELETE' }),
  updateTimetable: (id: number, entry: Partial<Omit<TimetableEntry, 'id' | 'created_at' | 'notified'>>) =>
    request<TimetableEntry[]>(`/api/timetable/${id}`, { method: 'PATCH', body: JSON.stringify(entry) }),

  getRoutines: () => request<RoutineList>('/api/routines'),
  createRoutine: (name: string) =>
    request<Routine>('/api/routines', { method: 'POST', body: JSON.stringify({ name }) }),
  updateRoutine: (id: number, patch: { name?: string; is_active?: boolean }) =>
    request<Routine>(`/api/routines/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRoutine: (id: number) => request<unknown>(`/api/routines/${id}`, { method: 'DELETE' }),

  getExams: () => request<Exam[]>('/api/exams'),
  createExam: (exam: { subject: string; exam_date: string; start_time?: string | null; notes?: string | null }) =>
    request<Exam>('/api/exams', { method: 'POST', body: JSON.stringify(exam) }),
  updateExam: (id: number, exam: Partial<Exam>) =>
    request<Exam[]>(`/api/exams/${id}`, { method: 'PATCH', body: JSON.stringify(exam) }),
  deleteExam: (id: number) => request<unknown>(`/api/exams/${id}`, { method: 'DELETE' }),

  getTasks: (params?: { archived?: boolean; include_archived?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.archived) q.set('archived', 'true')
    if (params?.include_archived) q.set('include_archived', 'true')
    const qs = q.toString()
    return request<TaskItem[]>(`/api/tasks${qs ? `?${qs}` : ''}`)
  },
  addTask: (task: {
    title: string
    description?: string | null
    due_at?: string | null
    priority?: string
    recurrence?: Recurrence
    tags?: string[]
  }) => request<TaskItem[]>('/api/tasks', { method: 'POST', body: JSON.stringify(task) }),
  setTaskStatus: (id: number, status: 'done' | 'pending') =>
    request<TaskItem[]>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  updateTask: (id: number, task: Partial<TaskItem>) =>
    request<TaskItem[]>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(task) }),
  deleteTask: (id: number) => request<unknown>(`/api/tasks/${id}`, { method: 'DELETE' }),
  autoPlan: () => request<{ planned: number; remaining: number }>('/api/tasks/plan', { method: 'POST' }),
  clearPlan: () => request<{ cleared: number }>('/api/tasks/clear_plan', { method: 'POST' }),
  cleanupTasks: () => request<{ archived: number }>('/api/tasks/cleanup', { method: 'POST' }),

  getHabits: () => request<Habit[]>('/api/habits'),
  addHabit: (name: string) => request<Habit[]>('/api/habits', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteHabit: (id: number) => request<unknown>(`/api/habits/${id}`, { method: 'DELETE' }),
  toggleHabit: (id: number, date: string) =>
    request<{ active: boolean }>(`/api/habits/${id}/toggle`, { method: 'PUT', body: JSON.stringify({ date }) }),

  getGrades: () => request<GradeItem[]>('/api/grades'),
  addGrade: (g: Omit<GradeItem, 'id' | 'created_at'>) =>
    request<GradeItem[]>('/api/grades', { method: 'POST', body: JSON.stringify(g) }),
  updateGrade: (id: number, g: Partial<GradeItem>) =>
    request<GradeItem[]>(`/api/grades/${id}`, { method: 'PATCH', body: JSON.stringify(g) }),
  deleteGrade: (id: number) => request<unknown>(`/api/grades/${id}`, { method: 'DELETE' }),
  gradesOverview: () => request<GradesOverview>('/api/grades/overview'),

  getStudySessions: () => request<StudySession[]>('/api/study_sessions'),
  addStudySession: (s: { subject: string; start_time: string; end_time: string }) =>
    request<StudySession[]>('/api/study_sessions', { method: 'POST', body: JSON.stringify(s) }),
  deleteStudySession: (id: number) => request<unknown>(`/api/study_sessions/${id}`, { method: 'DELETE' }),

  getSettings: () => request<UserSettings | null>('/api/user_settings'),
  updateSettings: (s: { telegram_bot_token?: string | null; telegram_chat_id?: string | null }) =>
    request<UserSettings>('/api/user_settings', { method: 'PUT', body: JSON.stringify(s) }),

  notifyCheck: () => request<NotifySummary>('/api/notify/check'),
  notifyTest: () => request<{ ok: boolean; error?: string }>('/api/notify/test', { method: 'POST' }),

  analyticsOverview: () => request<AnalyticsOverview>('/api/analytics/overview'),

  getSyllabus: (subject?: string) => {
    const qs = subject ? `?subject=${encodeURIComponent(subject)}` : ''
    return request<SyllabusItem[]>(`/api/syllabus${qs}`)
  },
  getSyllabusOverview: () => request<SyllabusOverview>('/api/syllabus/overview'),
  createSyllabus: (entry: { subject: string; chapter: string; status?: string; order_index?: number; target_date?: string | null; notes?: string | null }) =>
    request<SyllabusItem>('/api/syllabus', { method: 'POST', body: JSON.stringify(entry) }),
  updateSyllabus: (id: number, patch: Partial<SyllabusItem>) =>
    request<SyllabusItem[]>(`/api/syllabus/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteSyllabus: (id: number) => request<unknown>(`/api/syllabus/${id}`, { method: 'DELETE' }),
  createRevision: (entry: { subject: string; chapter: string; revision_date: string }) =>
    request<RevisionItem>('/api/revisions', { method: 'POST', body: JSON.stringify(entry) }),
  getRevisions: () => request<RevisionItem[]>('/api/revisions'),
  updateRevision: (id: number, done: boolean) =>
    request<RevisionItem[]>(`/api/revisions/${id}`, { method: 'PATCH', body: JSON.stringify({ done }) }),
  deleteRevision: (id: number) => request<unknown>(`/api/revisions/${id}`, { method: 'DELETE' }),
  generateRevisions: (subject?: string) =>
    request<{ created: number }>('/api/syllabus/generate_revisions', {
      method: 'POST',
      body: JSON.stringify(subject ? { subject } : {}),
    }),

  exportData: () => request<Record<string, unknown[]>>('/api/export'),
  importData: (data: Record<string, unknown[]>) =>
    request<{ ok: boolean; results?: Record<string, number> }>('/api/import', { method: 'POST', body: JSON.stringify(data) }),
}
