import {
  CAMP_FOCUS_LABELS,
  CAMP_PERIOD_LABELS,
  CAMP_STAY_LABELS,
  DAY_LENGTH_LABELS,
  SESSION_LENGTH_LABELS,
  sessionLengthBucket,
  type CampFocus,
  type CampPeriod,
  type CampStay,
  type DayLength,
  type SessionLength,
} from "@openplay/core"
import type { Activity, CampSessionDay } from "@/lib/types"

export function isCamp(activity: Pick<Activity, "program_format">) {
  return activity.program_format === "camp"
}

function labelOf<K extends string>(labels: Record<K, string>, value: string | null | undefined) {
  return value && value in labels ? labels[value as K] : null
}

export const campFocusLabel = (v?: string | null) => labelOf<CampFocus>(CAMP_FOCUS_LABELS, v)
export const campStayLabel = (v?: string | null) => labelOf<CampStay>(CAMP_STAY_LABELS, v)
export const campPeriodLabel = (v?: string | null) => labelOf<CampPeriod>(CAMP_PERIOD_LABELS, v)
export const dayLengthLabel = (v?: string | null) => labelOf<DayLength>(DAY_LENGTH_LABELS, v)

/** The five planning windows in calendar order, starting from fall break. */
const PLANNING_CYCLE = [
  "fall_break",
  "winter_break",
  "february_break",
  "april_break",
  "summer",
] as const satisfies readonly CampPeriod[]

/** The next break a Vermont parent is likely planning for. Approximate by date; fall break runs through Thanksgiving week. */
export function nextCampPeriod(now: Date): CampPeriod {
  const month = now.getMonth()
  const day = now.getDate()
  if (month === 11 || (month === 0 && day <= 2) || (month === 10 && day > 28)) return "winter_break"
  if (month <= 1 && !(month === 1 && day > 22)) return "february_break"
  if (month <= 3 && !(month === 3 && day > 22)) return "april_break"
  if (month <= 7) return "summer"
  return "fall_break"
}

/** Planning windows ordered from the next one, so the soonest break comes first. */
export function upcomingCampPeriods(now: Date): CampPeriod[] {
  const start = PLANNING_CYCLE.indexOf(nextCampPeriod(now) as (typeof PLANNING_CYCLE)[number])
  return [...PLANNING_CYCLE.slice(start), ...PLANNING_CYCLE.slice(0, start)]
}

/**
 * The break or season a camp belongs to. Uses the listed period when set,
 * otherwise infers it from the start month so holiday camps never land in Summer.
 */
export function campPeriodOf(activity: Pick<Activity, "camp_period" | "season" | "season_start_date">): CampPeriod {
  const start = activity.season_start_date ? new Date(`${activity.season_start_date.slice(0, 10)}T00:00:00Z`) : null
  const month = start && !Number.isNaN(start.getTime()) ? start.getUTCMonth() : null
  const isFallMonth = month !== null && month >= 8 && month <= 10
  const listed = activity.camp_period && activity.camp_period in CAMP_PERIOD_LABELS ? (activity.camp_period as CampPeriod) : null
  // Catch-all periods predate fall_break, so a September–November date wins over them.
  if (listed && !(isFallMonth && (listed === "other" || listed === "other_break"))) return listed
  if (isFallMonth) return "fall_break"
  if (month === 11) return "winter_break"
  if (month === 1) return "february_break"
  if (month === 3) return "april_break"
  if (month !== null && month >= 5 && month <= 7) return "summer"
  if (month === null && activity.season === "summer") return "summer"
  return "other"
}

export const CAMP_GROUP_HEADINGS: Record<CampPeriod, string> = {
  fall_break: "Fall break camps",
  winter_break: "Winter break camps",
  february_break: "February break camps",
  april_break: "April break camps",
  summer: "Summer camps",
  other_break: "Other school-break camps",
  other: "Other times of year",
}

/** "08:30:00" -> "8:30", "15:00" -> "3:00". Hours are shown as posted, in Vermont local time. */
export function formatClock(time: string | null | undefined) {
  if (!time) return null
  const match = /^(\d{1,2}):(\d{2})/.exec(time)
  if (!match) return null
  const hour = Number(match[1])
  const display = hour % 12 === 0 ? 12 : hour % 12
  return `${display}:${match[2]}${hour < 12 ? "am" : "pm"}`
}

export function dailyHoursLabel(activity: Pick<Activity, "daily_start_time" | "daily_end_time">) {
  const start = formatClock(activity.daily_start_time)
  const end = formatClock(activity.daily_end_time)
  if (start && end) return `${start}\u2013${end}`
  return null
}

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

function toUtcDate(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Validates the jsonb column into sorted, de-duplicated days. */
export function parseSessionDays(value: unknown): CampSessionDay[] {
  if (!Array.isArray(value)) return []
  const days = new Map<string, CampSessionDay>()
  for (const item of value) {
    if (!item || typeof item !== "object") continue
    const raw = item as Record<string, unknown>
    if (typeof raw.date !== "string" || !toUtcDate(raw.date)) continue
    const date = raw.date.slice(0, 10)
    days.set(date, {
      date,
      startTime: typeof raw.startTime === "string" ? raw.startTime : null,
      endTime: typeof raw.endTime === "string" ? raw.endTime : null,
      remainingSpots: typeof raw.remainingSpots === "number" ? raw.remainingSpots : null,
    })
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export type SessionBlock = {
  start: string
  end: string
  dayCount: number
  /** Shared hours for the block, or null when they vary day to day. */
  hours: string | null
  spots: { date: string; remaining: number }[]
}

const DAY_MS = 86_400_000

/** Runs of back-to-back days, so Feb 16–18 and Feb 23–25 never read as one Feb 16–25 camp. */
export function sessionBlocks(activity: Pick<Activity, "sessions">): SessionBlock[] {
  const blocks: CampSessionDay[][] = []
  for (const day of activity.sessions ?? []) {
    const current = blocks.at(-1)
    const previous = current?.at(-1)
    const gap = previous ? toUtcDate(day.date)!.getTime() - toUtcDate(previous.date)!.getTime() : null
    if (current && gap === DAY_MS) current.push(day)
    else blocks.push([day])
  }
  return blocks.map((days) => {
    const hours = days.map((d) => (d.startTime && d.endTime ? dailyHoursLabel({ daily_start_time: d.startTime, daily_end_time: d.endTime }) : null))
    return {
      start: days[0].date,
      end: days.at(-1)!.date,
      dayCount: days.length,
      hours: hours.every((h) => h && h === hours[0]) ? hours[0] : null,
      spots: days.flatMap((d) => (d.remainingSpots === null ? [] : [{ date: d.date, remaining: d.remainingSpots }])),
    }
  })
}

const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
const dayOnly = new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone: "UTC" })

/** "Feb 16–18", "Jan 30–Feb 2", or "Feb 16" for a one-day block. */
export function blockDatesLabel(block: Pick<SessionBlock, "start" | "end">) {
  const start = toUtcDate(block.start)!
  const end = toUtcDate(block.end)!
  if (start.getTime() === end.getTime()) return monthDay.format(start)
  const sameMonth = start.getUTCMonth() === end.getUTCMonth()
  return `${monthDay.format(start)}\u2013${(sameMonth ? dayOnly : monthDay).format(end)}`
}

/** "3 spots left Feb 23 and Feb 24" — only what the source actually posted. */
export function blockSpotsLabel(block: SessionBlock) {
  if (block.spots.length === 0) return null
  const counts = new Set(block.spots.map((s) => s.remaining))
  const dates = block.spots.map((s) => monthDay.format(toUtcDate(s.date)!))
  if (counts.size === 1) {
    const [count] = counts
    const noun = count === 1 ? "spot" : "spots"
    const list = dates.length > 1 ? `${dates.slice(0, -1).join(", ")} and ${dates.at(-1)}` : dates[0]
    return count === 0 ? `Full ${list}` : `${count} ${noun} left ${list}`
  }
  return `Spots left: ${block.spots.map((s, i) => `${dates[i]} (${s.remaining})`).join(", ")}`
}

export function campDatesLabel(activity: Pick<Activity, "season_start_date" | "season_end_date" | "sessions">) {
  const blocks = sessionBlocks(activity)
  if (blocks.length > 1) return blocks.map(blockDatesLabel).join(", ")
  const start = toUtcDate(activity.season_start_date)
  if (!start) return null
  const end = toUtcDate(activity.season_end_date)
  if (!end || end.getTime() === start.getTime()) return shortDate.format(start)
  return `${shortDate.format(start)}\u2013${shortDate.format(end)}`
}

export function sessionLengthLabel(activity: Pick<Activity, "season_start_date" | "season_end_date">) {
  const bucket = sessionLengthBucket(activity.season_start_date, activity.season_end_date) as SessionLength | null
  return bucket ? SESSION_LENGTH_LABELS[bucket] : null
}

export function careLabel(activity: Pick<Activity, "before_care" | "after_care">) {
  if (activity.before_care && activity.after_care) return "Before & after care"
  if (activity.before_care) return "Before care"
  if (activity.after_care) return "After care"
  return null
}

/** Only known pieces; unknowns are omitted rather than shown as "Unknown". */
export function campLineParts(activity: Activity) {
  const parts: string[] = []
  const stay = campStayLabel(activity.camp_stay)
  if (stay) parts.push(stay)
  const length = dayLengthLabel(activity.day_length)
  const hours = dailyHoursLabel(activity)
  if (length || hours) parts.push([length, hours].filter(Boolean).join(" "))
  const dates = campDatesLabel(activity)
  const session = sessionLengthLabel(activity)
  if (dates) parts.push(session ? `${dates} (${session.toLowerCase()})` : dates)
  const care = careLabel(activity)
  if (care) parts.push(care)
  return parts
}
