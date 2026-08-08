import { KOLKATA_TZ, WEEKDAYS } from './calendar'

export interface ConflictCheckItem {
  day_of_week?: string
  start?: string
  end?: string
  date?: string
  planned_start?: string
  planned_end?: string
  title: string
}

interface Range {
  /** YYYY-MM-DD calendar date for date-based items, else null for weekday items. */
  dateKey: string | null
  /** Full weekday name for weekday items, also set for date-based items (derived). */
  dayKey: string | null
  /** Start as a point in time: epoch minutes for date-based items, minutes-of-day for weekday items. */
  start: number
  end: number
  /** Minutes-of-day (IST wall time) — used when mixing weekday and date-based items. */
  todStart: number
  todEnd: number
}

function toMinutes(time: string | undefined): number | null {
  if (!time) return null
  const [h, m] = time.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

function istTimeOfDay(iso: string): number | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: KOLKATA_TZ,
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  let h = Number(get('hour'))
  if (h === 24) h = 0
  const m = Number(get('minute'))
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

function istDateKey(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: KOLKATA_TZ }).format(d)
}

function istWeekday(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: KOLKATA_TZ }).format(d)
}

function weekdayFromDate(date: string): string | null {
  const d = new Date(`${date}T12:00:00`)
  if (Number.isNaN(d.getTime())) return null
  const iso = d.toISOString()
  const idx = (new Date(iso).getUTCDay() + 7) % 7
  return WEEKDAYS[idx] ?? null
}

function itemRange(item: ConflictCheckItem): Range | null {
  if (item.day_of_week && item.start !== undefined && item.end !== undefined) {
    const s = toMinutes(item.start)
    const e = toMinutes(item.end)
    if (s === null || e === null) return null
    return { dateKey: null, dayKey: item.day_of_week, start: s, end: e, todStart: s, todEnd: e }
  }
  if (item.planned_start && item.planned_end) {
    const s = new Date(item.planned_start).getTime() / 60_000
    const e = new Date(item.planned_end).getTime() / 60_000
    if (!Number.isFinite(s) || !Number.isFinite(e)) return null
    const todS = istTimeOfDay(item.planned_start)
    const todE = istTimeOfDay(item.planned_end)
    if (todS === null || todE === null) return null
    return {
      dateKey: istDateKey(item.planned_start),
      dayKey: istWeekday(item.planned_start),
      start: s,
      end: e,
      todStart: todS,
      todEnd: todE,
    }
  }
  if (item.date) {
    const s = toMinutes(item.start ?? '00:00')
    const e = toMinutes(item.end ?? '23:59')
    if (s === null || e === null) return null
    return {
      dateKey: item.date,
      dayKey: weekdayFromDate(item.date),
      start: s,
      end: e,
      todStart: s,
      todEnd: e,
    }
  }
  return null
}

function overlaps(a: Range, b: Range): boolean {
  const rangeOverlap = a.start < b.end && a.end > b.start
  const todOverlap = a.todStart < b.todEnd && a.todEnd > b.todStart

  if (a.dateKey !== null && b.dateKey !== null) {
    return a.dateKey === b.dateKey && rangeOverlap
  }
  if (a.dateKey === null && b.dateKey === null) {
    return a.dayKey !== null && a.dayKey === b.dayKey && rangeOverlap
  }
  // Mixed: a weekday-recurring class vs a specific-dated event.
  const weekday = a.dateKey === null ? a : b
  const dated = a.dateKey === null ? b : a
  return weekday.dayKey !== null && weekday.dayKey === dated.dayKey && todOverlap
}

/** Returns the items in `existing` whose time range intersects `candidate`. */
export function findConflicts(candidate: ConflictCheckItem, existing: ConflictCheckItem[]): ConflictCheckItem[] {
  const c = itemRange(candidate)
  if (!c) return []
  return existing.filter((item) => {
    const r = itemRange(item)
    if (!r) return false
    return overlaps(c, r)
  })
}
