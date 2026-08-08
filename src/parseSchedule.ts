import type { TaskItem, TimetableEntry } from './types'

export type ParsedKind = 'class' | 'task'
export type ParsedPriority = 'low' | 'medium' | 'high'

export interface ParsedScheduleItem {
  kind: ParsedKind
  day: string
  start: string
  end: string
  title: string
  description: string | null
  location: string | null
  tags: string[]
  priority: ParsedPriority
  duplicate: boolean
  original: string
}

export interface ParseResult {
  items: ParsedScheduleItem[]
  warnings: string[]
}

const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const TASK_MARKER_RE = /\b(due|homework|assignment)\b/i
const PRIORITY_RE = /\b(low|medium|high)\s*$/i
const RANGE_SEP_RE = /^\s*(?:-|–|—|to|till|til)\s*$/i
const LOCATION_KEYWORD_RE = /\b(room|lab|laboratory|building|auditorium|hall|classroom)\b/i

interface DayMatch {
  name: string
  index: number
  end: number
}

interface TimeToken {
  hour: number
  minute: number
  bare: boolean
  index: number
  end: number
}

// Three alternatives: (1) 12h with meridiem, (2) 24h with colon, (3) bare number.
const TIME_RE = /(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.?m\.?|p\.?m\.?)\b|(\d{1,2}):(\d{2})|(\d{1,2})\b/gi

function timeTokens(line: string): TimeToken[] {
  const tokens: TimeToken[] = []
  TIME_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TIME_RE.exec(line)) !== null) {
    let hour: number
    let minute = 0
    let bare = false
    if (m[3]) {
      const h = Number(m[1])
      const mer = m[3].toLowerCase().replace(/[^a-z]/g, '')
      hour = mer === 'pm' && h < 12 ? h + 12 : mer === 'am' && h === 12 ? 0 : h
      minute = m[2] ? Number(m[2]) : 0
    } else if (m[5] !== undefined) {
      hour = Number(m[4])
      minute = Number(m[5])
    } else {
      hour = Number(m[6])
      bare = true
    }
    if (hour <= 23 && minute <= 59) {
      tokens.push({ hour, minute, bare, index: m.index, end: m.index + m[0].length })
    }
  }
  return tokens
}

function findTimeRange(
  line: string,
): { start: TimeToken; end: TimeToken | null; startIndex: number; endIndex: number } | null {
  const tokens = timeTokens(line)
  if (tokens.length === 0) return null
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i]
    const b = tokens[i + 1]
    if (RANGE_SEP_RE.test(line.slice(a.end, b.index))) {
      return { start: a, end: b, startIndex: a.index, endIndex: b.end }
    }
  }
  // A lone explicit time (has a colon or a meridiem) is a 1-hour default range.
  // Bare numbers alone are usually part of a title (e.g. "Math 101"), so ignore them.
  const explicit = tokens.filter((t) => !t.bare)
  if (explicit.length === 0) return null
  const only = explicit[0]
  return { start: only, end: null, startIndex: only.index, endIndex: only.end }
}

function findDay(line: string): DayMatch | null {
  for (const names of [FULL_DAYS, SHORT_DAYS]) {
    for (let i = 0; i < names.length; i++) {
      const re = new RegExp(`\\b(${names[i]})\\b`, 'i')
      const m = re.exec(line)
      if (m) return { name: FULL_DAYS[i], index: m.index, end: m.index + m[0].length }
    }
  }
  return null
}

function removeSlice(line: string, start: number, end: number, stripComma = false): string {
  let e = end
  while (e < line.length && (/\s/.test(line[e]) || (stripComma && line[e] === ','))) e++
  return (line.slice(0, start) + ' ' + line.slice(e)).trim()
}

function extractTags(line: string): { tags: string[]; rest: string } {
  const tags: string[] = []
  const rest = line.replace(/#(\S+)/g, (_, raw: string) => {
    const tag = raw.replace(/[,.;:!?]+$/, '')
    if (tag) tags.push(tag)
    return ' '
  })
  return { tags, rest }
}

function extractPriority(line: string): { priority: ParsedPriority; rest: string } {
  const m = line.match(PRIORITY_RE)
  if (m && m.index !== undefined) {
    return { priority: m[1].toLowerCase() as ParsedPriority, rest: line.slice(0, m.index).trim() }
  }
  return { priority: 'medium', rest: line }
}

function splitDescription(line: string): { description: string | null; rest: string } {
  const idx = line.lastIndexOf('|')
  if (idx !== -1) {
    const description = line.slice(idx + 1).trim()
    return { description: description || null, rest: line.slice(0, idx).trim() }
  }
  return { description: null, rest: line }
}

function extractLocation(line: string): { location: string | null; rest: string } {
  let s = line
  let location: string | null = null

  const paren = s.match(/\(([^()]+)\)/)
  if (paren && paren.index !== undefined && paren[1].trim()) {
    location = paren[1].trim()
    s = (s.slice(0, paren.index) + ' ' + s.slice(paren.index + paren[0].length)).trim()
  }

  if (!location) {
    const comma = s.indexOf(',')
    if (comma !== -1) {
      const after = s.slice(comma + 1).trim()
      if (after) {
        location = after
        s = s.slice(0, comma).trim()
      }
    }
  }

  if (!location) {
    const kw = s.match(LOCATION_KEYWORD_RE)
    if (kw && kw.index !== undefined) {
      const after = s.slice(kw.index).trim()
      if (after) {
        location = after
        s = s.slice(0, kw.index).trim()
      }
    }
  }

  s = s.replace(/^[\s|,:-]+|[\s|,:-]+$/g, '').trim()
  return { location, rest: s }
}

function pad(h: number, m: number): string {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Postgres returns `time` columns as HH:MM:SS; normalize to HH:MM. */
function shortTime(t: string): string {
  return t.length >= 5 ? t.slice(0, 5) : t
}

function addHour(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const total = ((Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m) + 60) % (24 * 60)
  return pad(Math.floor(total / 60), total % 60)
}

function buildItem(args: {
  original: string
  kind: ParsedKind
  day: string
  start: string
  end: string
  tags: string[]
  titleSource: string
}): { item: ParsedScheduleItem } | { warning: string } {
  const { priority, rest: afterPriority } = extractPriority(args.titleSource)
  const { description, rest: afterDescription } = splitDescription(afterPriority)
  const { location, rest: title } = extractLocation(afterDescription)
  if (!title.trim()) {
    return { warning: `No title found — “${args.original}”` }
  }
  return {
    item: {
      kind: args.kind,
      day: args.day,
      start: args.start,
      end: args.end,
      title: title.trim(),
      description,
      location,
      tags: args.tags,
      priority,
      duplicate: false,
      original: args.original,
    },
  }
}

/**
 * Parse a single schedule line into a class or task.
 * Returns `{ item }` on success or `{ warning }` on failure (never drops silently).
 */
export function parseScheduleLine(raw: string): { item: ParsedScheduleItem } | { warning: string } {
  const original = raw.trim()
  if (!original) return { warning: '' }

  const { tags: rawTags, rest: tagged } = extractTags(original)
  const isTask = rawTags.some((t) => t.toLowerCase() === 'task') || TASK_MARKER_RE.test(tagged)
  const tags = rawTags.filter((t) => t.toLowerCase() !== 'task')

  const day = findDay(tagged)
  if (!day) return { warning: `No day found (try Mon–Sun) — “${original}”` }

  const withoutDay = removeSlice(tagged, day.index, day.end, true)
  const range = findTimeRange(withoutDay)
  if (!range) {
    if (!isTask) return { warning: `No start time found — “${original}”` }
    return buildItem({ original, kind: 'task', day: day.name, start: '23:59', end: '23:59', tags, titleSource: withoutDay })
  }

  const start = pad(range.start.hour, range.start.minute)
  const end = range.end ? pad(range.end.hour, range.end.minute) : addHour(start)
  const withoutTime = removeSlice(withoutDay, range.startIndex, range.endIndex)
  return buildItem({
    original,
    kind: isTask ? 'task' : 'class',
    day: day.name,
    start,
    end,
    tags,
    titleSource: withoutTime,
  })
}

/**
 * Parse a whole pasted block of schedule text.
 * Unparseable lines become warnings; duplicates against the current timetable/tasks are flagged.
 */
export function parseSchedule(text: string, timetable: TimetableEntry[], tasks: TaskItem[] = []): ParseResult {
  const items: ParsedScheduleItem[] = []
  const warnings: string[] = []
  const classKeys = new Set(
    timetable.map((t) => `${t.day_of_week.toLowerCase()}|${shortTime(t.start_time)}|${t.title.toLowerCase()}`),
  )
  const taskTitles = new Set(tasks.map((t) => t.title.toLowerCase()))

  for (const raw of text.split(/\r?\n/)) {
    const result = parseScheduleLine(raw)
    if ('warning' in result) {
      if (result.warning) warnings.push(result.warning)
      continue
    }
    const item = result.item
    item.duplicate =
      item.kind === 'class'
        ? classKeys.has(`${item.day.toLowerCase()}|${item.start}|${item.title.toLowerCase()}`)
        : taskTitles.has(item.title.toLowerCase())
    items.push(item)
  }

  return { items, warnings }
}
