import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import dotenv from 'dotenv'

dotenv.config()

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

const KOLKATA_TZ = 'Asia/Kolkata'

function badEnv(): Response {
  return new Response(
    JSON.stringify({ error: 'Server missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env' }),
    { status: 500, headers: { 'Content-Type': 'application/json' } },
  )
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface IstParts {
  date: string
  hour: number
  minute: number
  weekday: string
  minutesOfDay: number
}

function istParts(): IstParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: KOLKATA_TZ,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'long',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  let hour = Number(get('hour'))
  if (hour === 24) hour = 0
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour,
    minute: Number(get('minute')),
    weekday: get('weekday'),
    minutesOfDay: hour * 60 + Number(get('minute')),
  }
}

function istDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: KOLKATA_TZ }).format(d)
}

function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return (Number(h) || 0) * 60 + (Number(m) || 0)
}

function formatTime(t: string): string {
  const hr = Number(t.split(':')[0]) || 0
  const min = Number(t.split(':')[1]) || 0
  const suffix = hr >= 12 ? 'PM' : 'AM'
  const h12 = hr % 12 === 0 ? 12 : hr % 12
  return `${h12}:${String(min).padStart(2, '0')} ${suffix}`
}

function formatDueTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: KOLKATA_TZ }).format(d)
}

const DAY_ORDER = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const PRIORITIES = ['low', 'medium', 'high']
const STATUSES = ['pending', 'done']
const RECURRENCES = ['daily', 'weekly', 'monthly']
const SYLLABUS_STATUSES = ['not_started', 'in_progress', 'done']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/
const TITLE_MAX = 200
const TEXT_MAX = 1000
const IMPORT_TABLES = ['timetable', 'tasks', 'task_completions', 'study_sessions', 'user_settings', 'habits', 'habit_logs', 'grades']
const IMPORT_MAX_ROWS = 10000

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isStr(v: unknown): v is string {
  return typeof v === 'string'
}

function isIso(v: unknown): v is string {
  return isStr(v) && !Number.isNaN(new Date(v).getTime())
}

function validTime(v: unknown): v is string {
  return isStr(v) && TIME_RE.test(v)
}

function isValidDateStr(v: unknown): v is string {
  return isStr(v) && DATE_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())
}

function parseTags(v: unknown): string[] | null {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) return null
  const tags: string[] = []
  for (const t of v) {
    if (!isStr(t)) return null
    const s = t.trim()
    if (s && s.length <= 50 && !tags.includes(s)) tags.push(s)
  }
  return tags
}

// Fields clients may edit on a timetable row via PATCH /api/timetable/:id.
// `notified` is intentionally NOT here: it is owned by the notification flow,
// which writes it through the service-role client with its own allow-list.
const PUBLIC_TIMETABLE_FIELDS = ['title', 'day_of_week', 'start_time', 'end_time', 'description', 'location', 'tags']
const NOTIFY_TIMETABLE_FIELDS = ['notified']

/**
 * Validate + build a timetable PATCH body, applying only the fields in
 * `allowedFields`. Callers with the service-role client (e.g. the notify
 * flow) pass their own allow-list, so internal columns like `notified` can be
 * set even though the public whitelist excludes them.
 */
function buildTimetablePatch(
  body: Record<string, unknown>,
  allowedFields: readonly string[],
): { error: string | null; patch: Record<string, unknown> } {
  const patch: Record<string, unknown> = {}
  const allow = (field: string) => allowedFields.includes(field)
  if (allow('title') && 'title' in body) {
    const e = reqStr(body.title, 'title')
    if (e) return { error: e, patch }
    patch.title = (body.title as string).trim()
  }
  if (allow('day_of_week') && 'day_of_week' in body) {
    if (!isStr(body.day_of_week) || !WEEKDAYS.includes(body.day_of_week)) return { error: 'day_of_week must be a valid weekday', patch }
    patch.day_of_week = body.day_of_week
  }
  if (allow('start_time') && 'start_time' in body) {
    if (!validTime(body.start_time)) return { error: 'start_time must be HH:MM', patch }
    patch.start_time = body.start_time
  }
  if (allow('end_time') && 'end_time' in body) {
    if (!validTime(body.end_time)) return { error: 'end_time must be HH:MM', patch }
    patch.end_time = body.end_time
  }
  if (allow('description') && 'description' in body) {
    const e = optStr(body.description)
    if (e) return { error: `description ${e}`, patch }
    patch.description = trimOrNull(body.description)
  }
  if (allow('location') && 'location' in body) {
    const e = optStr(body.location)
    if (e) return { error: `location ${e}`, patch }
    patch.location = trimOrNull(body.location)
  }
  if (allow('tags') && 'tags' in body) {
    const tags = parseTags(body.tags)
    if (tags === null) return { error: 'tags must be an array of strings', patch }
    patch.tags = tags
  }
  if (allow('notified') && 'notified' in body) {
    if (typeof body.notified !== 'boolean') return { error: 'notified must be a boolean', patch }
    patch.notified = body.notified
  }
  return { error: null, patch }
}

function buildIsoFromIST(dateKey: string, minutesOfDay: number): string {
  const h = Math.floor(minutesOfDay / 60)
  const m = minutesOfDay % 60
  const d = new Date(`${dateKey}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}

/** Advance an ISO timestamp by one day/week/month keeping the IST wall time. */
function advanceDueIso(iso: string, recurrence: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: KOLKATA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  let year = Number(get('year'))
  let month = Number(get('month')) - 1
  let day = Number(get('day'))
  const hour = get('hour') === '24' ? 0 : Number(get('hour'))
  const minute = Number(get('minute'))
  if (recurrence === 'daily') {
    const nx = new Date(Date.UTC(year, month, day + 1))
    year = nx.getUTCFullYear()
    month = nx.getUTCMonth()
    day = nx.getUTCDate()
  } else if (recurrence === 'weekly') {
    const nx = new Date(Date.UTC(year, month, day + 7))
    year = nx.getUTCFullYear()
    month = nx.getUTCMonth()
    day = nx.getUTCDate()
  } else {
    month = month + 1
    const dim = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    day = Math.min(day, dim) // Jan 31 + 1 month -> Feb 28/29
  }
  return new Date(Date.UTC(year, month, day, hour, minute) - 5.5 * 3600 * 1000).toISOString()
}

function gradeLetter(pct: number): string {
  if (pct >= 90) return 'A+'
  if (pct >= 80) return 'A'
  if (pct >= 70) return 'B+'
  if (pct >= 60) return 'B'
  if (pct >= 50) return 'C'
  if (pct >= 40) return 'D'
  return 'F'
}

interface GradeAgg {
  count: number
  maxTotal: number
  gradedCount: number
  obtainedTotal: number
  gradedMaxTotal: number
  wTotal: number
  wMaxTotal: number
}

function newGradeAgg(): GradeAgg {
  return { count: 0, maxTotal: 0, gradedCount: 0, obtainedTotal: 0, gradedMaxTotal: 0, wTotal: 0, wMaxTotal: 0 }
}

function accumulateGrade(agg: GradeAgg, r: {
  max_marks: unknown
  obtained_marks: unknown
  weight: unknown
}): void {
  const max = Number(r.max_marks)
  const w = Number.isFinite(Number(r.weight)) && Number(r.weight) > 0 ? Number(r.weight) : 1
  agg.count += 1
  if (Number.isFinite(max)) agg.maxTotal += max
  if (r.obtained_marks !== null && r.obtained_marks !== undefined && Number.isFinite(max) && max > 0) {
    const ob = Number(r.obtained_marks)
    if (Number.isFinite(ob)) {
      agg.gradedCount += 1
      agg.obtainedTotal += ob
      agg.gradedMaxTotal += max
      agg.wTotal += ob * w
      agg.wMaxTotal += max * w
    }
  }
}

function finishGradeAgg(agg: GradeAgg): { percentage: number | null; weighted: number | null; grade: string } {
  const percentage = agg.gradedCount > 0 ? (agg.obtainedTotal / agg.gradedMaxTotal) * 100 : null
  const weighted = agg.gradedCount > 0 ? (agg.wTotal / agg.wMaxTotal) * 100 : null
  const grade = weighted === null ? '—' : gradeLetter(weighted)
  return { percentage, weighted, grade }
}

async function handleGradesOverview(supabase: SupabaseClient): Promise<Response> {
  const { data, error } = await supabase.from('grades').select('*')
  if (error) return serverError('Failed to load grades', error)
  const rows = (data ?? []) as { subject: string; max_marks: unknown; obtained_marks: unknown; weight: unknown }[]
  const bySubject = new Map<string, GradeAgg>()
  const overall = newGradeAgg()
  for (const r of rows) {
    let agg = bySubject.get(r.subject)
    if (!agg) {
      agg = newGradeAgg()
      bySubject.set(r.subject, agg)
    }
    accumulateGrade(agg, r)
    accumulateGrade(overall, r)
  }
  const subjects = [...bySubject.entries()]
    .map(([subject, agg]) => ({ subject, count: agg.count, maxTotal: agg.maxTotal, obtainedTotal: agg.obtainedTotal, ...finishGradeAgg(agg) }))
    .sort((a, b) => (b.weighted ?? -1) - (a.weighted ?? -1))
  return json({
    subjects,
    overall: { count: overall.count, maxTotal: overall.maxTotal, obtainedTotal: overall.obtainedTotal, ...finishGradeAgg(overall) },
  })
}

/** Date key (YYYY-MM-DD) `n` days after `dateKey`, computed on UTC calendar days. */
function addDaysKey(dateKey: string, n: number): string {
  const d = new Date(`${dateKey}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Next Sunday (Asia/Kolkata) after the given IST date key, as YYYY-MM-DD. */
function nextSundayKey(dateKey: string): string {
  const d = new Date(`${dateKey}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  const day = d.getUTCDay() // 0 = Sunday
  d.setUTCDate(d.getUTCDate() + (day === 0 ? 7 : 7 - day))
  return d.toISOString().slice(0, 10)
}

interface SyllabusRow {
  id: number
  subject: string
  chapter: string
  status: string
  order_index: number
  target_date: string | null
  notes: string | null
}

interface RevisionRow {
  id: number
  subject: string
  chapter: string
  revision_date: string
  done: boolean
}

async function handleSyllabusOverview(supabase: SupabaseClient): Promise<Response> {
  const { data: syllabus, error: sErr } = await supabase.from('syllabus').select('*')
  if (sErr) return serverError('Failed to load syllabus', sErr)
  const { data: revisions, error: rErr } = await supabase.from('revisions').select('*')
  if (rErr) return serverError('Failed to load revisions', rErr)

  const rows = (syllabus ?? []) as SyllabusRow[]
  const revs = (revisions ?? []) as RevisionRow[]

  const bySubject = new Map<string, SyllabusRow[]>()
  for (const r of rows) {
    const list = bySubject.get(r.subject)
    if (list) list.push(r)
    else bySubject.set(r.subject, [r])
  }

  const today = istParts().date
  const future = addDaysKey(today, 14)

  const subjects = [...bySubject.entries()]
    .map(([subject, items]) => {
      items.sort((a, b) => a.order_index - b.order_index)
      const total = items.length
      const done = items.filter((i) => i.status === 'done').length
      const inProgress = items.filter((i) => i.status === 'in_progress').length
      const percent = total ? Math.round((done / total) * 100) : 0
      const next = items.find((i) => i.status !== 'done') ?? null
      return {
        subject,
        total,
        done,
        inProgress,
        percent,
        nextChapter: next ? { id: next.id, chapter: next.chapter, order_index: next.order_index } : null,
      }
    })
    .sort((a, b) => a.subject.localeCompare(b.subject))

  const upcoming = revs
    .filter((r) => r.revision_date >= today && r.revision_date <= future)
    .sort((a, b) => a.revision_date.localeCompare(b.revision_date))

  const overdueRevisions = revs.filter((r) => r.revision_date < today && !r.done).length

  return json({ subjects, revisions: upcoming, overdueRevisions })
}

function validateGradeBody(body: Record<string, unknown>): string | null {
  if ('subject' in body && body.subject !== undefined && body.subject !== null) {
    const e = reqStr(body.subject, 'subject')
    if (e) return e
  }
  if ('title' in body && body.title !== undefined && body.title !== null) {
    const e = reqStr(body.title, 'title')
    if (e) return e
  }
  if ('max_marks' in body && body.max_marks !== undefined && body.max_marks !== null) {
    const max = Number(body.max_marks)
    if (!Number.isFinite(max) || max <= 0) return 'max_marks must be a number > 0'
  }
  if ('obtained_marks' in body && body.obtained_marks !== undefined && body.obtained_marks !== null) {
    const ob = Number(body.obtained_marks)
    if (!Number.isFinite(ob) || ob < 0) return 'obtained_marks must be a number >= 0'
    if ('max_marks' in body && body.max_marks !== undefined && body.max_marks !== null) {
      const max = Number(body.max_marks)
      if (Number.isFinite(max) && ob > max) return 'obtained_marks cannot exceed max_marks'
    }
  }
  if ('weight' in body && body.weight !== undefined && body.weight !== null) {
    const w = Number(body.weight)
    if (!Number.isFinite(w) || w <= 0) return 'weight must be a number > 0'
  }
  if ('due_at' in body && body.due_at !== undefined && body.due_at !== null && !isIso(body.due_at)) {
    return 'due_at must be a valid ISO date'
  }
  return null
}

function toId(v: string): number | null {
  if (!/^\d+$/.test(v)) return null
  const n = Number(v)
  return Number.isSafeInteger(n) ? n : null
}

function reqStr(v: unknown, name: string, max = TITLE_MAX): string | null {
  if (!isStr(v) || !v.trim()) return `${name} is required`
  if (v.trim().length > max) return `${name} is too long`
  return null
}

function optStr(v: unknown, max = TEXT_MAX): string | null {
  if (v === undefined || v === null) return null
  if (!isStr(v)) return 'must be a string'
  if (v.length > max) return 'is too long'
  return null
}

function trimOrNull(v: unknown): string | null {
  if (v === undefined || v === null) return null
  return typeof v === 'string' ? v.trim() : null
}

function bad(message: string): Response {
  return json({ error: message }, 400)
}

function serverError(message: string, e: unknown): Response {
  console.error(`${message}:`, e)
  return json({ error: message }, 500)
}

function parseBody(text: string | null): unknown {
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function handleAnalyticsOverview(
  supabase: SupabaseClient,
): Promise<Response> {
  const { data: completions, error: cErr } = await supabase
    .from('task_completions')
    .select('task_id, completed_at')
    .order('completed_at', { ascending: true })
  if (cErr) return serverError('Failed to load completions', cErr)

  const { data: tasks, error: tErr } = await supabase.from('tasks').select('priority')
  if (tErr) return serverError('Failed to load tasks', tErr)

  const { data: classes, error: clErr } = await supabase.from('timetable').select('day_of_week')
  if (clErr) return serverError('Failed to load timetable', clErr)

  const done = (completions ?? []) as { task_id: number; completed_at: string }[]

  const doneDates = new Set(done.map((c) => istDate(c.completed_at)))
  let streak = 0
  const cursor = new Date()
  if (!doneDates.has(istDate(cursor.toISOString()))) cursor.setDate(cursor.getDate() - 1)
  while (doneDates.has(istDate(cursor.toISOString()))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }

  const weekly: { date: string; label: string; count: number }[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = istDate(d.toISOString())
    const label = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: KOLKATA_TZ }).format(d)
    weekly.push({ date: key, label, count: done.filter((c) => istDate(c.completed_at) === key).length })
  }

  const priorityCounts = { low: 0, medium: 0, high: 0 }
  for (const t of (tasks ?? []) as { priority: string }[]) {
    if (t.priority in priorityCounts) {
      priorityCounts[t.priority as keyof typeof priorityCounts] += 1
    }
  }

  const classesPerWeekday = DAY_ORDER.map((day) => ({
    day,
    count: ((classes ?? []) as { day_of_week: string }[]).filter((c) => c.day_of_week === day).length,
  }))

  return json({ streak, weekly, priorityCounts, classesPerWeekday, totalCompletions: done.length })
}

async function handleNotifyCheck(
  supabase: SupabaseClient,
): Promise<Response> {
  const { data: settings, error: sErr } = await supabase
    .from('user_settings')
    .select('*')
    .limit(1)
    .maybeSingle()
  if (sErr) return serverError('Failed to load settings', sErr)
  const summary: Record<string, unknown> = {
    configured: false,
    message: 'Telegram not configured (save bot token + chat id in Settings)',
    classesNotified: [],
    tasksNotified: [],
    skippedClasses: 0,
    skippedTasks: 0,
    dailySummarySent: false,
    errors: [],
  }

  if (!settings?.telegram_bot_token || !settings?.telegram_chat_id) return json(summary)

  summary.configured = true
  summary.message = 'ok'
  const now = istParts()

  const sendMsg = async (text: string): Promise<boolean> => {
    try {
      const res = await fetch(`https://api.telegram.org/bot${settings.telegram_bot_token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: settings.telegram_chat_id, text, parse_mode: 'HTML' }),
      })
      if (!res.ok) {
        const errText = await res.text()
        ;(summary.errors as string[]).push(errText)
        return false
      }
      return true
    } catch (err) {
      ;(summary.errors as string[]).push(String(err))
      return false
    }
  }

  // Reset stale "notified" flags: classes on other days, tasks not due today.
  await supabase.from('timetable').update({ notified: false }).neq('day_of_week', now.weekday)
  const { data: allTasks } = await supabase
    .from('tasks')
    .select('id, due_at')
    .or('archived.is.null,archived.eq.false')
  const staleTaskIds = ((allTasks ?? []) as { id: number; due_at: string | null }[])
    .filter((t) => !t.due_at || istDate(t.due_at) !== now.date)
    .map((t) => t.id)
  if (staleTaskIds.length) {
    await supabase.from('tasks').update({ notified: false }).in('id', staleTaskIds)
  }

  // Classes starting within the next 5 minutes (IST).
  const { data: classes } = await supabase.from('timetable').select('*')
  const classRows = (classes ?? []) as {
    id: number
    day_of_week: string
    start_time: string
    end_time: string
    title: string
    location: string | null
    notified: boolean
  }[]
  for (const c of classRows) {
    if (c.day_of_week !== now.weekday || c.notified === true) continue
    const startMin = timeToMinutes(c.start_time)
    if (startMin < now.minutesOfDay || startMin > now.minutesOfDay + 5) continue
    const loc = c.location ? ` · ${c.location}` : ''
    const ok = await sendMsg(`🔔 <b>Class soon</b>\n${c.title} at ${formatTime(c.start_time)}${loc}`)
    if (ok) {
      // notify flow uses its own allow-list (via the service-role client) so
      // `notified` can be set even though the public PATCH whitelist excludes it.
      const { error: notifyPatchErr, patch: notifyPatch } = buildTimetablePatch({ notified: true }, NOTIFY_TIMETABLE_FIELDS)
      if (!notifyPatchErr && Object.keys(notifyPatch).length > 0) {
        await supabase.from('timetable').update(notifyPatch).eq('id', c.id)
      }
      ;(summary.classesNotified as string[]).push(c.title)
    }
  }

  // Tasks due within the next 60 minutes.
  const { data: tasks } = await supabase.from('tasks').select('*').eq('status', 'pending').or('archived.is.null,archived.eq.false')
  const taskRows = (tasks ?? []) as {
    id: number
    title: string
    due_at: string | null
    notified: boolean
    status: string
  }[]
  const nowMs = Date.now()
  for (const t of taskRows) {
    if (!t.due_at || t.notified === true) continue
    const diffMin = (new Date(t.due_at).getTime() - nowMs) / 60000
    if (diffMin < 0 || diffMin > 60) continue
    const ok = await sendMsg(`⏰ <b>Task due</b>\n${t.title}\nDue in ~${Math.round(diffMin)} min`)
    if (ok) {
      await supabase.from('tasks').update({ notified: true }).eq('id', t.id)
      ;(summary.tasksNotified as string[]).push(t.title)
    }
  }

  // Daily summary at 08:00–08:05 IST.
  if (now.hour === 8 && now.minute <= 5) {
    const todayClasses = classRows.filter((c) => c.day_of_week === now.weekday)
    const pending = taskRows.filter((t) => t.status === 'pending')
    const lines: string[] = []
    lines.push(`📅 <b>Daily summary — ${now.weekday}</b>`)
    lines.push('')
    lines.push('<b>Classes:</b>')
    if (todayClasses.length) {
      for (const c of todayClasses) lines.push(`• ${c.title} (${formatTime(c.start_time)}–${formatTime(c.end_time)})`)
    } else {
      lines.push('• None')
    }
    lines.push('')
    lines.push('<b>Pending tasks:</b>')
    if (pending.length) {
      for (const t of pending) lines.push(`• ${t.title}${t.due_at ? ` · ${formatDueTime(t.due_at)}` : ''}`)
    } else {
      lines.push('• None')
    }
    const ok = await sendMsg(lines.join('\n'))
    if (ok) summary.dailySummarySent = true
  }

  summary.skippedClasses = classRows.filter((c) => c.day_of_week === now.weekday && c.notified === true).length
  summary.skippedTasks = taskRows.filter((t) => t.notified === true).length
  return json(summary)
}

async function handleApi(
  path: string,
  method: string,
  bodyText: string | null,
  query: URLSearchParams,
): Promise<Response> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return badEnv()

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
  const send = async (fn: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<Response> => {
    const { data, error } = await fn()
    if (error) return serverError('Database operation failed', error)
    return json(data)
  }

  const body = parseBody(bodyText)
  if (body === undefined) return bad('Invalid JSON body')

  // GET /api/timetable — active routine (or no-routine) + date-window filtered
  if (method === 'GET' && path === '/timetable') {
    const { data: active, error: aErr } = await supabase.from('routines').select('id').eq('is_active', true).maybeSingle()
    if (aErr) return serverError('Failed to load active routine', aErr)
    const activeId = (active as { id: number } | null)?.id ?? null
    const today = istParts().date
    let q = supabase.from('timetable').select('*')
    if (activeId !== null) {
      q = q.or(`routine_id.is.null,routine_id.eq.${activeId}`)
    } else {
      q = q.is('routine_id', null)
    }
    q = q
      .or(`valid_from.is.null,valid_from.lte.${today}`)
      .or(`valid_until.is.null,valid_until.gte.${today}`)
      .order('day_of_week', { ascending: true })
      .order('start_time', { ascending: true })
    const { data, error } = await q
    if (error) return serverError('Failed to load timetable', error)
    return json(data)
  }

  // POST /api/timetable
  if (method === 'POST' && path === '/timetable') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const err =
      reqStr(body.title, 'title') ??
      (isStr(body.day_of_week) && WEEKDAYS.includes(body.day_of_week) ? null : 'day_of_week must be a valid weekday') ??
      (validTime(body.start_time) ? null : 'start_time must be HH:MM') ??
      (validTime(body.end_time) ? null : 'end_time must be HH:MM') ??
      optStr(body.description) ??
      optStr(body.location)
    if (err) return bad(err)
    if (body.routine_id !== undefined && body.routine_id !== null) {
      if (typeof body.routine_id !== 'number' || !Number.isInteger(body.routine_id) || body.routine_id <= 0) {
        return bad('routine_id must be a positive number or null')
      }
    }
    for (const f of ['valid_from', 'valid_until'] as const) {
      if (body[f] !== undefined && body[f] !== null && !isValidDateStr(body[f])) {
        return bad(`${f} must be a valid YYYY-MM-DD date or null`)
      }
    }
    const tags = parseTags(body.tags)
    if (tags === null) return bad('tags must be an array of strings')
    return send(() =>
      supabase.from('timetable').insert({
        day_of_week: body.day_of_week as string,
        start_time: body.start_time as string,
        end_time: body.end_time as string,
        title: (body.title as string).trim(),
        description: trimOrNull(body.description),
        location: trimOrNull(body.location),
        tags,
        routine_id: body.routine_id ?? null,
        valid_from: body.valid_from ?? null,
        valid_until: body.valid_until ?? null,
      }).select(),
    )
  }

  const timetableId = (() => {
    const m = path.match(/^\/timetable\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // DELETE /api/timetable/:id
  if (method === 'DELETE' && path.startsWith('/timetable/')) {
    if (timetableId === null) return bad('Invalid class id')
    const { data, error } = await supabase.from('timetable').delete().eq('id', timetableId).select()
    if (error) return serverError('Failed to delete class', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Class not found' }, 404)
    return json(data)
  }

  // PATCH /api/timetable/:id
  if (method === 'PATCH' && path.startsWith('/timetable/')) {
    if (timetableId === null) return bad('Invalid class id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const { error: patchError, patch } = buildTimetablePatch(body, PUBLIC_TIMETABLE_FIELDS)
    if (patchError) return bad(patchError)
    if (Object.keys(patch).length === 0) return bad('No valid fields to update')
    const { data, error } = await supabase.from('timetable').update(patch).eq('id', timetableId).select()
    if (error) return serverError('Failed to update class', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Class not found' }, 404)
    return json(data)
  }

  // GET /api/routines — with per-routine entry counts + active id
  if (method === 'GET' && path === '/routines') {
    const { data: routines, error: rErr } = await supabase.from('routines').select('*').order('name')
    if (rErr) return serverError('Failed to load routines', rErr)
    const { data: entries, error: tErr } = await supabase.from('timetable').select('routine_id')
    if (tErr) return serverError('Failed to load timetable', tErr)
    const counts = new Map<number, number>()
    for (const e of (entries ?? []) as { routine_id: number | null }[]) {
      if (e.routine_id !== null) counts.set(e.routine_id, (counts.get(e.routine_id) ?? 0) + 1)
    }
    const rows = (routines ?? []) as { id: number; name: string; is_active: boolean; created_at: string }[]
    return json({
      routines: rows.map((r) => ({ ...r, entry_count: counts.get(r.id) ?? 0 })),
      active_id: rows.find((r) => r.is_active)?.id ?? null,
    })
  }

  // POST /api/routines
  if (method === 'POST' && path === '/routines') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const e = reqStr(body.name, 'name', 100)
    if (e) return bad(e)
    const { data, error } = await supabase
      .from('routines')
      .insert({ name: (body.name as string).trim(), is_active: false })
      .select()
      .single()
    if (error) return serverError('Failed to create routine', error)
    return json(data, 201)
  }

  const routineId = (() => {
    const m = path.match(/^\/routines\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // PATCH /api/routines/:id
  if (method === 'PATCH' && path.startsWith('/routines/')) {
    if (routineId === null) return bad('Invalid routine id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const patch: Record<string, unknown> = {}
    if ('name' in body) {
      const e = reqStr(body.name, 'name', 100)
      if (e) return bad(e)
      patch.name = (body.name as string).trim()
    }
    if ('is_active' in body) {
      if (typeof body.is_active !== 'boolean') return bad('is_active must be a boolean')
      patch.is_active = body.is_active
    }
    if (Object.keys(patch).length === 0) return bad('No valid fields to update')

    const { data: existing } = await supabase.from('routines').select('id').eq('id', routineId).maybeSingle()
    if (!existing) return json({ error: 'Routine not found' }, 404)

    if (patch.is_active === true) {
      const { error: resetErr } = await supabase.from('routines').update({ is_active: false })
      if (resetErr) return serverError('Failed to update routines', resetErr)
    }
    const { data, error } = await supabase.from('routines').update(patch).eq('id', routineId).select().single()
    if (error) return serverError('Failed to update routine', error)
    return json(data)
  }

  // DELETE /api/routines/:id — also removes its timetable entries
  if (method === 'DELETE' && path.startsWith('/routines/')) {
    if (routineId === null) return bad('Invalid routine id')
    const { data: existing } = await supabase.from('routines').select('id').eq('id', routineId).maybeSingle()
    if (!existing) return json({ error: 'Routine not found' }, 404)
    const { error: tErr } = await supabase.from('timetable').delete().eq('routine_id', routineId)
    if (tErr) return serverError('Failed to delete routine classes', tErr)
    const { data, error } = await supabase.from('routines').delete().eq('id', routineId).select()
    if (error) return serverError('Failed to delete routine', error)
    return json(data)
  }

  // GET /api/exams
  if (method === 'GET' && path === '/exams') {
    return send(() =>
      supabase.from('exams').select('*').order('exam_date', { ascending: true }).order('start_time', { ascending: true }),
    )
  }

  // POST /api/exams
  if (method === 'POST' && path === '/exams') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const err =
      reqStr(body.subject, 'subject') ??
      (isValidDateStr(body.exam_date) ? null : 'exam_date must be a valid YYYY-MM-DD date') ??
      (body.start_time === undefined || body.start_time === null || validTime(body.start_time)
        ? null
        : 'start_time must be HH:MM') ??
      optStr(body.notes)
    if (err) return bad(err)
    const { data, error } = await supabase
      .from('exams')
      .insert({
        subject: (body.subject as string).trim(),
        exam_date: body.exam_date as string,
        start_time: trimOrNull(body.start_time),
        notes: trimOrNull(body.notes),
      })
      .select()
      .single()
    if (error) return serverError('Failed to create exam', error)
    return json(data, 201)
  }

  const examId = (() => {
    const m = path.match(/^\/exams\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // PATCH /api/exams/:id
  if (method === 'PATCH' && path.startsWith('/exams/')) {
    if (examId === null) return bad('Invalid exam id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const patch: Record<string, unknown> = {}
    if ('subject' in body) {
      const e = reqStr(body.subject, 'subject')
      if (e) return bad(e)
      patch.subject = (body.subject as string).trim()
    }
    if ('exam_date' in body) {
      if (!isValidDateStr(body.exam_date)) return bad('exam_date must be a valid YYYY-MM-DD date')
      patch.exam_date = body.exam_date as string
    }
    if ('start_time' in body) {
      if (body.start_time !== null && !validTime(body.start_time)) return bad('start_time must be HH:MM or null')
      patch.start_time = trimOrNull(body.start_time)
    }
    if ('notes' in body) {
      const e = optStr(body.notes)
      if (e) return bad(`notes ${e}`)
      patch.notes = trimOrNull(body.notes)
    }
    if (Object.keys(patch).length === 0) return bad('No valid fields to update')
    const { data, error } = await supabase.from('exams').update(patch).eq('id', examId).select()
    if (error) return serverError('Failed to update exam', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Exam not found' }, 404)
    return json(data)
  }

  // DELETE /api/exams/:id
  if (method === 'DELETE' && path.startsWith('/exams/')) {
    if (examId === null) return bad('Invalid exam id')
    const { data, error } = await supabase.from('exams').delete().eq('id', examId).select()
    if (error) return serverError('Failed to delete exam', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Exam not found' }, 404)
    return json(data)
  }

  // GET /api/syllabus — optional ?subject= filter, ordered by subject then order_index
  if (method === 'GET' && path === '/syllabus') {
    let q = supabase.from('syllabus').select('*')
    const subject = query.get('subject')
    if (subject) q = q.eq('subject', subject)
    return send(() => q.order('subject', { ascending: true }).order('order_index', { ascending: true }))
  }

  // GET /api/syllabus/overview — per-subject progress + upcoming/overdue revisions
  if (method === 'GET' && path === '/syllabus/overview') {
    try {
      return await handleSyllabusOverview(supabase)
    } catch (err) {
      console.error('syllabus/overview failed:', err)
      return serverError('Failed to compute syllabus overview', err)
    }
  }

  // POST /api/syllabus
  if (method === 'POST' && path === '/syllabus') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const err =
      reqStr(body.subject, 'subject') ??
      reqStr(body.chapter, 'chapter') ??
      (body.status === undefined || body.status === null || SYLLABUS_STATUSES.includes(body.status as string)
        ? null
        : 'status must be not_started, in_progress or done') ??
      (body.order_index === undefined || body.order_index === null || Number.isInteger(body.order_index)
        ? null
        : 'order_index must be an integer') ??
      (body.target_date === undefined || body.target_date === null || isValidDateStr(body.target_date)
        ? null
        : 'target_date must be a valid YYYY-MM-DD date or null') ??
      optStr(body.notes)
    if (err) return bad(err)
    const { data, error } = await supabase
      .from('syllabus')
      .insert({
        subject: (body.subject as string).trim(),
        chapter: (body.chapter as string).trim(),
        status: body.status ?? 'not_started',
        order_index: Number.isInteger(body.order_index) ? (body.order_index as number) : 0,
        target_date: trimOrNull(body.target_date),
        notes: trimOrNull(body.notes),
      })
      .select()
      .single()
    if (error) return serverError('Failed to create syllabus entry', error)
    return json(data, 201)
  }

  // POST /api/syllabus/generate_revisions — Sunday slots for every done chapter
  if (method === 'POST' && path === '/syllabus/generate_revisions') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    let q = supabase.from('syllabus').select('subject, chapter, status')
    if (isStr(body.subject) && (body.subject as string).trim()) {
      q = q.eq('subject', (body.subject as string).trim())
    }
    const { data, error } = await q.eq('status', 'done')
    if (error) return serverError('Failed to load syllabus', error)

    const doneRows = (data ?? []) as { subject: string; chapter: string }[]
    const sunday = nextSundayKey(istParts().date)
    if (!sunday) return bad('Failed to compute next Sunday')

    let created = 0
    for (const row of doneRows) {
      const { data: existing } = await supabase
        .from('revisions')
        .select('id')
        .eq('subject', row.subject)
        .eq('chapter', row.chapter)
        .eq('revision_date', sunday)
        .maybeSingle()
      if (existing) continue
      const { error: iErr } = await supabase
        .from('revisions')
        .insert({ subject: row.subject, chapter: row.chapter, revision_date: sunday })
      if (iErr) return serverError('Failed to create revision', iErr)
      created += 1
    }
    return json({ created })
  }

  const syllabusId = (() => {
    const m = path.match(/^\/syllabus\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // PATCH /api/syllabus/:id — status/order_index/target_date/notes/chapter/subject
  if (method === 'PATCH' && path.startsWith('/syllabus/')) {
    if (syllabusId === null) return bad('Invalid syllabus id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const patch: Record<string, unknown> = {}
    if ('status' in body) {
      if (!SYLLABUS_STATUSES.includes(body.status as string)) {
        return bad('status must be not_started, in_progress or done')
      }
      patch.status = body.status
    }
    if ('chapter' in body) {
      const e = reqStr(body.chapter, 'chapter')
      if (e) return bad(e)
      patch.chapter = (body.chapter as string).trim()
    }
    if ('subject' in body) {
      const e = reqStr(body.subject, 'subject')
      if (e) return bad(e)
      patch.subject = (body.subject as string).trim()
    }
    if ('order_index' in body) {
      if (!Number.isInteger(body.order_index)) return bad('order_index must be an integer')
      patch.order_index = body.order_index as number
    }
    if ('target_date' in body) {
      if (body.target_date !== null && !isValidDateStr(body.target_date)) {
        return bad('target_date must be a valid YYYY-MM-DD date or null')
      }
      patch.target_date = trimOrNull(body.target_date)
    }
    if ('notes' in body) {
      const e = optStr(body.notes)
      if (e) return bad(`notes ${e}`)
      patch.notes = trimOrNull(body.notes)
    }
    if (Object.keys(patch).length === 0) return bad('No valid fields to update')
    const { data, error } = await supabase.from('syllabus').update(patch).eq('id', syllabusId).select()
    if (error) return serverError('Failed to update syllabus entry', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Syllabus entry not found' }, 404)
    return json(data)
  }

  // DELETE /api/syllabus/:id
  if (method === 'DELETE' && path.startsWith('/syllabus/')) {
    if (syllabusId === null) return bad('Invalid syllabus id')
    const { data, error } = await supabase.from('syllabus').delete().eq('id', syllabusId).select()
    if (error) return serverError('Failed to delete syllabus entry', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Syllabus entry not found' }, 404)
    return json(data)
  }

  // GET /api/revisions
  if (method === 'GET' && path === '/revisions') {
    return send(() => supabase.from('revisions').select('*').order('revision_date', { ascending: true }))
  }

  // POST /api/revisions
  if (method === 'POST' && path === '/revisions') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const err =
      reqStr(body.subject, 'subject') ??
      reqStr(body.chapter, 'chapter') ??
      (isValidDateStr(body.revision_date) ? null : 'revision_date must be a valid YYYY-MM-DD date')
    if (err) return bad(err)
    const { data, error } = await supabase
      .from('revisions')
      .insert({
        subject: (body.subject as string).trim(),
        chapter: (body.chapter as string).trim(),
        revision_date: body.revision_date as string,
      })
      .select()
      .single()
    if (error) return serverError('Failed to create revision', error)
    return json(data, 201)
  }

  const revisionId = (() => {
    const m = path.match(/^\/revisions\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // PATCH /api/revisions/:id — {done}
  if (method === 'PATCH' && path.startsWith('/revisions/')) {
    if (revisionId === null) return bad('Invalid revision id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    if (typeof body.done !== 'boolean') return bad('done must be a boolean')
    const { data, error } = await supabase.from('revisions').update({ done: body.done }).eq('id', revisionId).select()
    if (error) return serverError('Failed to update revision', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Revision not found' }, 404)
    return json(data)
  }

  // DELETE /api/revisions/:id
  if (method === 'DELETE' && path.startsWith('/revisions/')) {
    if (revisionId === null) return bad('Invalid revision id')
    const { data, error } = await supabase.from('revisions').delete().eq('id', revisionId).select()
    if (error) return serverError('Failed to delete revision', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Revision not found' }, 404)
    return json(data)
  }

  // GET /api/tasks
  if (method === 'GET' && path === '/tasks') {
    const archivedParam = query.get('archived')
    const includeArchived = query.get('include_archived') === 'true'
    let q = supabase.from('tasks').select('*')
    if (archivedParam === 'true') {
      q = q.eq('archived', true)
    } else if (!includeArchived) {
      q = q.or('archived.is.null,archived.eq.false')
    }
    return send(() => q.order('due_at', { ascending: true, nullsFirst: false }))
  }

  // POST /api/tasks
  if (method === 'POST' && path === '/tasks') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const err =
      reqStr(body.title, 'title') ??
      (body.priority === undefined || body.priority === null || PRIORITIES.includes(body.priority as string)
        ? null
        : 'priority must be low, medium or high') ??
      (body.due_at === undefined || body.due_at === null || isIso(body.due_at) ? null : 'due_at must be a valid ISO date') ??
      (body.recurrence === undefined || body.recurrence === null || RECURRENCES.includes(body.recurrence as string)
        ? null
        : 'recurrence must be daily, weekly or monthly') ??
      optStr(body.description)
    if (err) return bad(err)
    const tags = parseTags(body.tags)
    if (tags === null) return bad('tags must be an array of strings')
    if (body.planned_start !== undefined && body.planned_start !== null && !isIso(body.planned_start)) {
      return bad('planned_start must be a valid ISO date')
    }
    if (body.planned_end !== undefined && body.planned_end !== null && !isIso(body.planned_end)) {
      return bad('planned_end must be a valid ISO date')
    }
    return send(() =>
      supabase.from('tasks').insert({
        title: (body.title as string).trim(),
        description: trimOrNull(body.description),
        due_at: body.due_at ?? null,
        priority: body.priority ?? 'medium',
        recurrence: body.recurrence ?? null,
        tags,
        planned_start: body.planned_start ?? null,
        planned_end: body.planned_end ?? null,
      }).select(),
    )
  }

  // POST /api/tasks/plan — auto-arrange study blocks into today's free time
  if (method === 'POST' && path === '/tasks/plan') {
    const now = istParts()
    const { data: classes, error: clErr } = await supabase
      .from('timetable')
      .select('start_time, end_time')
      .eq('day_of_week', now.weekday)
    if (clErr) return serverError('Failed to load timetable', clErr)

    const busy: [number, number][] = []
    for (const c of (classes ?? []) as { start_time: string; end_time: string }[]) {
      const s = timeToMinutes(c.start_time)
      const e = timeToMinutes(c.end_time)
      if (e > s) busy.push([s, e])
    }
    busy.sort((a, b) => a[0] - b[0])

    const rangeStart = busy.length ? busy[0][0] : 9 * 60
    const rangeEnd = 22 * 60
    const gaps: [number, number][] = []
    let cur = rangeStart
    for (const [s, e] of busy) {
      if (s > cur) gaps.push([cur, Math.min(s, rangeEnd)])
      cur = Math.max(cur, e)
    }
    if (cur < rangeEnd) gaps.push([cur, rangeEnd])

    const blocks: [number, number][] = []
    for (const [s, e] of gaps) {
      let b = s
      while (b + 45 <= e) {
        blocks.push([b, b + 45])
        b += 45
      }
      if (e - b >= 30) blocks.push([b, e])
    }

    const { data: tasks, error: tErr } = await supabase
      .from('tasks')
      .select('*')
      .eq('status', 'pending')
      .is('planned_start', null)
      .order('due_at', { ascending: true, nullsFirst: false })
    if (tErr) return serverError('Failed to load tasks', tErr)
    const taskRows = (tasks ?? []) as { id: number }[]

    let planned = 0
    for (let i = 0; i < Math.min(blocks.length, taskRows.length); i++) {
      const startIso = buildIsoFromIST(now.date, blocks[i][0])
      const endIso = buildIsoFromIST(now.date, blocks[i][1])
      if (!startIso || !endIso) continue
      const { error: upErr } = await supabase
        .from('tasks')
        .update({ planned_start: startIso, planned_end: endIso })
        .eq('id', taskRows[i].id)
      if (upErr) return serverError('Failed to assign plan', upErr)
      planned += 1
    }
    return json({ planned, remaining: taskRows.length - planned })
  }

  // POST /api/tasks/clear_plan — remove today's planned_start/planned_end
  if (method === 'POST' && path === '/tasks/clear_plan') {
    const now = istParts()
    const todayStart = buildIsoFromIST(now.date, 0)
    const tomorrowIso = istDate(new Date(Date.now() + 86_400_000).toISOString())
    const tomorrowStart = buildIsoFromIST(tomorrowIso, 0)
    if (!todayStart || !tomorrowStart) return bad('Failed to compute plan window')
    const { data, error } = await supabase
      .from('tasks')
      .update({ planned_start: null, planned_end: null })
      .gte('planned_start', todayStart)
      .lt('planned_start', tomorrowStart)
      .select('id')
    if (error) return serverError('Failed to clear plan', error)
    return json({ cleared: (data ?? []).length })
  }

  // POST /api/tasks/cleanup — archive tasks whose latest completion is >7 days old
  if (method === 'POST' && path === '/tasks/cleanup') {
    const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString()
    const { data: completions, error: cErr } = await supabase.from('task_completions').select('task_id, completed_at')
    if (cErr) return serverError('Failed to load completions', cErr)
    const latest = new Map<number, string>()
    for (const c of (completions ?? []) as { task_id: number; completed_at: string }[]) {
      const prev = latest.get(c.task_id)
      if (!prev || c.completed_at > prev) latest.set(c.task_id, c.completed_at)
    }
    const staleIds = [...latest.entries()].filter(([, at]) => at < cutoff).map(([id]) => id)
    if (staleIds.length === 0) return json({ archived: 0 })
    const { data, error } = await supabase
      .from('tasks')
      .update({ archived: true })
      .eq('status', 'done')
      .in('id', staleIds)
      .select('id')
    if (error) return serverError('Failed to archive tasks', error)
    return json({ archived: (data ?? []).length })
  }

  const tasksId = (() => {
    const m = path.match(/^\/tasks\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // DELETE /api/tasks/:id
  if (method === 'DELETE' && path.startsWith('/tasks/')) {
    if (tasksId === null) return bad('Invalid task id')
    const { data, error } = await supabase.from('tasks').delete().eq('id', tasksId).select()
    if (error) return serverError('Failed to delete task', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Task not found' }, 404)
    return json(data)
  }

  // PATCH /api/tasks/:id — record completion only on a real pending -> done transition
  if (method === 'PATCH' && path.startsWith('/tasks/')) {
    if (tasksId === null) return bad('Invalid task id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const patch: Record<string, unknown> = {}
    if ('title' in body) {
      const e = reqStr(body.title, 'title')
      if (e) return bad(e)
      patch.title = (body.title as string).trim()
    }
    if ('description' in body) {
      const e = optStr(body.description)
      if (e) return bad(`description ${e}`)
      patch.description = trimOrNull(body.description)
    }
    if ('due_at' in body) {
      if (body.due_at !== null && !isIso(body.due_at)) return bad('due_at must be a valid ISO date')
      patch.due_at = body.due_at
    }
    if ('priority' in body) {
      if (!PRIORITIES.includes(body.priority as string)) return bad('priority must be low, medium or high')
      patch.priority = body.priority
    }
    if ('status' in body) {
      if (!STATUSES.includes(body.status as string)) return bad('status must be pending or done')
      patch.status = body.status
    }
    if ('recurrence' in body) {
      if (body.recurrence !== null && !RECURRENCES.includes(body.recurrence as string)) {
        return bad('recurrence must be daily, weekly, monthly or null')
      }
      patch.recurrence = body.recurrence
    }
    if ('tags' in body) {
      const tags = parseTags(body.tags)
      if (tags === null) return bad('tags must be an array of strings')
      patch.tags = tags
    }
    if ('planned_start' in body) {
      if (body.planned_start !== null && !isIso(body.planned_start)) return bad('planned_start must be a valid ISO date')
      patch.planned_start = body.planned_start
    }
    if ('planned_end' in body) {
      if (body.planned_end !== null && !isIso(body.planned_end)) return bad('planned_end must be a valid ISO date')
      patch.planned_end = body.planned_end
    }
    if (Object.keys(patch).length === 0) return bad('No valid fields to update')

    const { data: prev } = await supabase.from('tasks').select('*').eq('id', tasksId).maybeSingle()
    if (!prev) return json({ error: 'Task not found' }, 404)

    const { data, error } = await supabase.from('tasks').update(patch).eq('id', tasksId).select()
    if (error) return serverError('Failed to update task', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Task not found' }, 404)

    if (patch.status === 'done' && prev.status !== 'done') {
      const { error: cErr } = await supabase
        .from('task_completions')
        .insert({ task_id: tasksId, completed_at: new Date().toISOString() })
      if (cErr) console.error('task_completion insert error:', cErr)

      // Recurring task: create the next occurrence.
      if (prev.recurrence && prev.due_at) {
        const nextDue = advanceDueIso(prev.due_at as string, prev.recurrence as string)
        if (nextDue) {
          const { error: nErr } = await supabase.from('tasks').insert({
            title: prev.title as string,
            description: prev.description ?? null,
            due_at: nextDue,
            priority: prev.priority ?? 'medium',
            status: 'pending',
            recurrence: prev.recurrence,
            tags: Array.isArray(prev.tags) ? prev.tags : [],
            notified: false,
          })
          if (nErr) console.error('recurring task insert error:', nErr)
        }
      }
    }
    return json(data)
  }

  // GET /api/habits — habits joined with their logs
  if (method === 'GET' && path === '/habits') {
    const { data: habits, error: hErr } = await supabase.from('habits').select('*').order('name')
    if (hErr) return serverError('Failed to load habits', hErr)
    const { data: logs, error: lErr } = await supabase.from('habit_logs').select('*').order('log_date')
    if (lErr) return serverError('Failed to load habit logs', lErr)
    const habitRows = (habits ?? []) as { id: number }[]
    const logRows = (logs ?? []) as { habit_id: number }[]
    const joined = habitRows.map((h) => ({
      ...h,
      logs: logRows.filter((l) => l.habit_id === h.id),
    }))
    return json(joined)
  }

  // POST /api/habits — add a habit, return the full list
  if (method === 'POST' && path === '/habits') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const e = reqStr(body.name, 'name')
    if (e) return bad(e)
    const { error } = await supabase.from('habits').insert({ name: (body.name as string).trim() })
    if (error) return serverError('Failed to add habit', error)
    const { data, error: lErr } = await supabase.from('habits').select('*').order('name')
    if (lErr) return serverError('Failed to load habits', lErr)
    return json(data)
  }

  const habitId = (() => {
    const m = path.match(/^\/habits\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // PUT /api/habits/:id/toggle — insert/delete a log row for habit+date
  if (method === 'PUT' && path.startsWith('/habits/') && path.endsWith('/toggle')) {
    const m = path.match(/^\/habits\/(\d+)\/toggle$/)
    const id = m ? toId(m[1]) : null
    if (id === null) return bad('Invalid habit id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    if (!isValidDateStr(body.date)) return bad('date must be a valid YYYY-MM-DD date')
    const date = body.date as string

    const { data: existing, error: eErr } = await supabase
      .from('habit_logs')
      .select('id')
      .eq('habit_id', id)
      .eq('log_date', date)
      .maybeSingle()
    if (eErr) return serverError('Failed to check habit log', eErr)

    if (existing) {
      const { error: dErr } = await supabase.from('habit_logs').delete().eq('id', (existing as { id: number }).id)
      if (dErr) return serverError('Failed to remove habit log', dErr)
      return json({ active: false })
    }

    const { data: habit, error: hErr } = await supabase.from('habits').select('id').eq('id', id).maybeSingle()
    if (hErr) return serverError('Failed to load habit', hErr)
    if (!habit) return json({ error: 'Habit not found' }, 404)

    const { error: iErr } = await supabase.from('habit_logs').insert({ habit_id: id, log_date: date })
    if (iErr) return serverError('Failed to log habit', iErr)
    return json({ active: true })
  }

  // DELETE /api/habits/:id
  if (method === 'DELETE' && path.startsWith('/habits/')) {
    if (habitId === null) return bad('Invalid habit id')
    const { data, error } = await supabase.from('habits').delete().eq('id', habitId).select()
    if (error) return serverError('Failed to delete habit', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Habit not found' }, 404)
    return json(data)
  }

  // GET /api/grades
  if (method === 'GET' && path === '/grades') {
    return send(() => supabase.from('grades').select('*').order('created_at', { ascending: false }))
  }

  // GET /api/grades/overview — per-subject + overall weighted totals
  if (method === 'GET' && path === '/grades/overview') {
    try {
      return await handleGradesOverview(supabase)
    } catch (err) {
      console.error('grades/overview failed:', err)
      return serverError('Failed to compute grade overview', err)
    }
  }

  // POST /api/grades
  if (method === 'POST' && path === '/grades') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const e = validateGradeBody(body)
    if (e) return bad(e)
    const insert: Record<string, unknown> = {
      subject: (body.subject as string).trim(),
      title: (body.title as string).trim(),
    }
    if (body.max_marks !== undefined && body.max_marks !== null) insert.max_marks = body.max_marks
    if (body.obtained_marks !== undefined && body.obtained_marks !== null) insert.obtained_marks = body.obtained_marks
    if (body.weight !== undefined && body.weight !== null) insert.weight = body.weight
    if (body.due_at !== undefined && body.due_at !== null) insert.due_at = body.due_at
    return send(() => supabase.from('grades').insert(insert).select())
  }

  const gradeId = (() => {
    const m = path.match(/^\/grades\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  // PATCH /api/grades/:id
  if (method === 'PATCH' && path.startsWith('/grades/')) {
    if (gradeId === null) return bad('Invalid grade id')
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const e = validateGradeBody(body)
    if (e) return bad(e)
    const patch: Record<string, unknown> = {}
    if ('subject' in body) patch.subject = (body.subject as string).trim()
    if ('title' in body) patch.title = (body.title as string).trim()
    if ('max_marks' in body) {
      if (body.max_marks === null || body.max_marks === undefined) return bad('max_marks cannot be null')
      patch.max_marks = body.max_marks
    }
    if ('obtained_marks' in body) patch.obtained_marks = body.obtained_marks
    if ('weight' in body) {
      if (body.weight === null || body.weight === undefined) return bad('weight cannot be null')
      patch.weight = body.weight
    }
    if ('due_at' in body) patch.due_at = body.due_at
    if (Object.keys(patch).length === 0) return bad('No valid fields to update')
    if ('obtained_marks' in patch && !('max_marks' in patch)) {
      const { data: cur } = await supabase.from('grades').select('max_marks').eq('id', gradeId).maybeSingle()
      if (cur) {
        const max = Number((cur as { max_marks: number }).max_marks)
        const ob = Number(patch.obtained_marks)
        if (patch.obtained_marks !== null && Number.isFinite(max) && Number.isFinite(ob) && ob > max) {
          return bad('obtained_marks cannot exceed max_marks')
        }
      }
    }
    const { data, error } = await supabase.from('grades').update(patch).eq('id', gradeId).select()
    if (error) return serverError('Failed to update grade', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Grade not found' }, 404)
    return json(data)
  }

  // DELETE /api/grades/:id
  if (method === 'DELETE' && path.startsWith('/grades/')) {
    if (gradeId === null) return bad('Invalid grade id')
    const { data, error } = await supabase.from('grades').delete().eq('id', gradeId).select()
    if (error) return serverError('Failed to delete grade', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Grade not found' }, 404)
    return json(data)
  }

  // GET /api/study_sessions
  if (method === 'GET' && path === '/study_sessions') {
    return send(() =>
      supabase.from('study_sessions').select('*').order('start_time', { ascending: false }),
    )
  }

  // POST /api/study_sessions
  if (method === 'POST' && path === '/study_sessions') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const err =
      reqStr(body.subject, 'subject') ??
      (body.start_time === undefined || body.start_time === null || isIso(body.start_time)
        ? null
        : 'start_time must be a valid ISO date') ??
      (body.end_time === undefined || body.end_time === null || isIso(body.end_time)
        ? null
        : 'end_time must be a valid ISO date')
    if (err) return bad(err)
    const start = body.start_time as string
    const end = body.end_time as string
    if (start && end && new Date(end).getTime() <= new Date(start).getTime()) {
      return bad('end_time must be after start_time')
    }
    return send(() =>
      supabase.from('study_sessions').insert({
        subject: (body.subject as string).trim(),
        start_time: start ?? null,
        end_time: end ?? null,
      }).select(),
    )
  }

  // DELETE /api/study_sessions/:id
  const studyId = (() => {
    const m = path.match(/^\/study_sessions\/(.+)$/)
    return m ? toId(m[1]) : null
  })()

  if (method === 'DELETE' && path.startsWith('/study_sessions/')) {
    if (studyId === null) return bad('Invalid study session id')
    const { data, error } = await supabase.from('study_sessions').delete().eq('id', studyId).select()
    if (error) return serverError('Failed to delete study session', error)
    if (!Array.isArray(data) || data.length === 0) return json({ error: 'Study session not found' }, 404)
    return json(data)
  }

  // GET /api/user_settings — single row
  if (method === 'GET' && path === '/user_settings') {
    return send(() => supabase.from('user_settings').select('*').limit(1).maybeSingle())
  }

  // PUT /api/user_settings — upsert single row (id = 1)
  if (method === 'PUT' && path === '/user_settings') {
    if (!isPlainObject(body)) return bad('Body must be a JSON object')
    const tokenErr = optStr(body.telegram_bot_token, 300)
    const chatErr = optStr(body.telegram_chat_id, 300)
    if (tokenErr) return bad(`telegram_bot_token ${tokenErr}`)
    if (chatErr) return bad(`telegram_chat_id ${chatErr}`)
    return send(() =>
      supabase.from('user_settings')
        .upsert(
          {
            id: 1,
            telegram_bot_token: trimOrNull(body.telegram_bot_token) || null,
            telegram_chat_id: trimOrNull(body.telegram_chat_id) || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' },
        )
        .select()
        .single(),
    )
  }

  // GET /api/notify/check
  if (method === 'GET' && path === '/notify/check') {
    try {
      return await handleNotifyCheck(supabase)
    } catch (err) {
      console.error('notify/check failed:', err)
      return json({ configured: false, message: 'Notification check failed', errors: [] }, 500)
    }
  }

  // POST /api/notify/test
  if (method === 'POST' && path === '/notify/test') {
    const { data: settings, error: sErr } = await supabase
      .from('user_settings')
      .select('*')
      .limit(1)
      .maybeSingle()
    if (sErr) return serverError('Failed to load settings', sErr)
    if (!settings?.telegram_bot_token || !settings?.telegram_chat_id) {
      return json({ ok: false, error: 'Telegram not configured' }, 400)
    }
    const res = await fetch(`https://api.telegram.org/bot${settings.telegram_bot_token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: settings.telegram_chat_id, text: 'Test notification from your study app' }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      return json({ ok: false, error: (data as { description?: string })?.description ?? 'Telegram send failed' }, 502)
    }
    return json({ ok: true })
  }

  // GET /api/analytics/overview
  if (method === 'GET' && path === '/analytics/overview') {
    return handleAnalyticsOverview(supabase)
  }

  // GET /api/export
  if (method === 'GET' && path === '/export') {
    const out: Record<string, unknown> = {}
    for (const t of IMPORT_TABLES) {
      const { data, error } = await supabase.from(t).select('*')
      if (error) return serverError(`Failed to read ${t}`, error)
      out[t] = data
    }
    return json(out)
  }

  // POST /api/import
  if (method === 'POST' && path === '/import') {
    if (!isPlainObject(body)) return bad('Import payload must be a JSON object')
    for (const key of Object.keys(body)) {
      if (!IMPORT_TABLES.includes(key)) return bad(`Unknown table '${key}'`)
      if (!Array.isArray(body[key])) return bad(`'${key}' must be an array`)
      if (body[key].length > IMPORT_MAX_ROWS) return bad(`'${key}' has too many rows`)
      for (const row of body[key]) {
        if (!isPlainObject(row)) return bad(`'${key}' contains a non-object row`)
      }
    }
    const results: Record<string, number> = {}
    for (const t of IMPORT_TABLES) {
      const rows = Array.isArray(body[t]) ? (body[t] as Record<string, unknown>[]) : []
      if (!rows.length) {
        results[t] = 0
        continue
      }
      const { error } = await supabase.from(t).upsert(rows, { onConflict: 'id' })
      if (error) return serverError(`Import failed for ${t}`, error)
      results[t] = rows.length
    }
    return json({ ok: true, results })
  }

  return json({ error: 'Not found' }, 404)
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'supabase-api-proxy',
      configureServer(server) {
        server.middlewares.use('/api', async (req, res, _next) => {
          try {
            const url = new URL(req.url ?? '/', 'http://localhost')
            const chunks: Buffer[] = []
            for await (const chunk of req) chunks.push(chunk as Buffer)
            const bodyText = Buffer.concat(chunks).toString('utf-8') || null

            const response = await handleApi(url.pathname, req.method ?? 'GET', bodyText, url.searchParams)
            res.statusCode = response.status
            res.setHeader('Content-Type', 'application/json')
            res.end(await response.text())
          } catch (err) {
            console.error('API error:', err)
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Internal server error' }))
          }
        })
      },
    },
  ],
})
