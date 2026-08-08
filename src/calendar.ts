export const KOLKATA_TZ = 'Asia/Kolkata'

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const HOURS_PER_DAY = 24
export const HOUR_H = 56

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1)
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

export function startOfWeekSun(d: Date): Date {
  const s = startOfDay(d)
  return addDays(s, -s.getDay())
}

export function monthGrid(d: Date): Date[] {
  const first = startOfWeekSun(startOfMonth(d))
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

export function weekDays(d: Date): Date[] {
  const start = startOfWeekSun(d)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  )
}

export function istDateKey(d: Date): string {
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: KOLKATA_TZ }).format(d)
}

export function todayKey(): string {
  return istDateKey(new Date())
}

export function isToday(d: Date): boolean {
  return istDateKey(d) === todayKey()
}

export function weekdayName(d: Date): string {
  return WEEKDAYS[d.getDay()]
}

export function todayWeekday(): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: KOLKATA_TZ }).format(new Date())
}

export function formatMonthTitle(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(startOfMonth(d))
}

export function formatWeekTitle(d: Date): string {
  const start = startOfWeekSun(d)
  const end = addDays(start, 6)
  const sm = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(start)
  const em = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(end)
  if (start.getFullYear() !== end.getFullYear()) {
    return `${sm} ${start.getDate()}, ${start.getFullYear()} – ${em} ${end.getDate()}, ${end.getFullYear()}`
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${sm} ${start.getDate()} – ${em} ${end.getDate()}, ${start.getFullYear()}`
  }
  return `${sm} ${start.getDate()} – ${end.getDate()}, ${start.getFullYear()}`
}

export function formatDayTitle(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(d)
}

export function formatDayTitleLong(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(d)
}

export function formatClock(time: string): string {
  const [h, m] = time.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return time
  const suffix = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}

export function formatDue(iso: string | null): string {
  if (!iso) return 'No time set'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const date = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: KOLKATA_TZ,
  }).format(d)
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: KOLKATA_TZ }).format(d)
  return `${date} · ${time} IST`
}

export function formatISTClock(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: KOLKATA_TZ }).format(d)
}

export function formatISTDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: KOLKATA_TZ,
  }).format(d)
}

/** Advance an ISO timestamp by one day/week/month, keeping the IST wall time. */
export function advanceDue(iso: string, recurrence: 'daily' | 'weekly' | 'monthly'): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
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
  const year = Number(get('year'))
  const month = Number(get('month')) - 1 // 0-indexed
  const day = Number(get('day'))
  const hour = get('hour') === '24' ? 0 : Number(get('hour'))
  const minute = Number(get('minute'))

  let ny = year
  let nm = month
  let nd = day
  if (recurrence === 'daily') {
    const next = new Date(Date.UTC(year, month, day + 1))
    ny = next.getUTCFullYear()
    nm = next.getUTCMonth()
    nd = next.getUTCDate()
  } else if (recurrence === 'weekly') {
    const next = new Date(Date.UTC(year, month, day + 7))
    ny = next.getUTCFullYear()
    nm = next.getUTCMonth()
    nd = next.getUTCDate()
  } else {
    nm = month + 1
    const dim = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
    nd = Math.min(day, dim) // Jan 31 + 1 month -> Feb 28/29
  }

  const result = new Date(Date.UTC(ny, nm, nd, hour, minute) - 5.5 * 3600 * 1000).toISOString()
  return Number.isNaN(new Date(result).getTime()) ? result : result
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return (Number(h) || 0) * 60 + (Number(m) || 0)
}

export function taskMinutes(dueAt: string | null): number | null {
  if (!dueAt) return null
  const d = new Date(dueAt)
  if (Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: KOLKATA_TZ,
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const h = Number(get('hour'))
  const m = Number(get('minute'))
  return (Number.isNaN(h) ? 0 : h % 24) * 60 + (Number.isNaN(m) ? 0 : m)
}

export function nowMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: KOLKATA_TZ,
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const h = Number(get('hour'))
  const m = Number(get('minute'))
  return (Number.isNaN(h) ? 0 : h % 24) * 60 + (Number.isNaN(m) ? 0 : m)
}

export function buildDueISO(date: Date, time: string): string {
  const key = istDateKey(date)
  const [h, m] = time.split(':').map(Number)
  const d = new Date(`${key}T${String(Number.isNaN(h) ? 0 : h).padStart(2, '0')}:${String(Number.isNaN(m) ? 0 : m).padStart(2, '0')}:00+05:30`)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}

/** ISO timestamp for the next occurrence of `day` (full weekday name) at `time` (HH:MM), in IST. */
export function nextWeekdayISO(day: string, time: string): string {
  const idx = WEEKDAYS.findIndex((d) => d.toLowerCase() === day.toLowerCase())
  if (idx < 0) return ''
  const diff = (idx - new Date().getDay() + 7) % 7
  return buildDueISO(addDays(startOfDay(new Date()), diff), time)
}

export function buildDateTimeLocalISO(value: string): string {
  if (!value) return ''
  const d = new Date(`${value}:00+05:30`)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}

export function toDateTimeLocal(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: KOLKATA_TZ,
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const hour = get('hour') === '24' ? '00' : get('hour')
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`
}

export function padTime(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Days between two YYYY-MM-DD dates (a – b), computed on UTC calendar days. */
export function daysBetween(a: string, b: string): number {
  const parse = (s: string): [number, number, number] => {
    const [y, m, d] = s.split('-').map(Number)
    return [Number.isFinite(y) ? y : 0, Number.isFinite(m) ? m : 1, Number.isFinite(d) ? d : 1]
  }
  const [ay, am, ad] = parse(a)
  const [by, bm, bd] = parse(b)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000)
}

/**
 * Monday..Sunday of the current week in IST, as YYYY-MM-DD strings.
 * Sunday belongs to the week whose Monday precedes it (week starts on Monday).
 */
export function currentWeekRange(): { from: string; to: string } {
  const todayKey = istDateKey(new Date()) || '1970-01-01'
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: KOLKATA_TZ }).format(new Date())
  const idx = WEEKDAYS.findIndex((d) => d === weekday) // WEEKDAYS starts at Sunday (0)
  const daysBack = (1 - idx + 7) % 7 // Monday = index 1
  const monday = new Date(`${todayKey}T12:00:00`)
  if (Number.isNaN(monday.getTime())) return { from: todayKey, to: todayKey }
  monday.setDate(monday.getDate() - daysBack)
  const from = istDateKey(monday) || todayKey
  const sunday = new Date(monday)
  sunday.setDate(sunday.getDate() + 6)
  const to = istDateKey(sunday) || from
  return { from, to }
}
