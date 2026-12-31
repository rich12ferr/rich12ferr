import "server-only"
import type { GuidedSearchEntry } from "@/lib/guided-search"
import { originSummary, resolveSearchOrigin } from "@/lib/origin"
import { calendarEvents, parseFilters, searchActivitiesNearby, type CalendarEvent } from "@/lib/queries"
import { customerFacingState } from "@/lib/registration-status"
import type { ActivityWithRelations } from "@/lib/types"

const DAY_MS = 86_400_000

/** Open-now youth listings closest to the visitor's remembered location, soonest deadline first. */
export async function openNearYou(now: Date, limit = 4) {
  const origin = await resolveSearchOrigin({ zip: null })
  const filters = parseFilters({ status: "open", sort: "deadline" })
  const { results, widened } = await searchActivitiesNearby(filters, now, origin)
  return {
    results: results.slice(0, limit),
    total: results.length,
    widened,
    origin: originSummary(origin),
  }
}

export function guidedSearchIndex(activities: ActivityWithRelations[], now: Date): GuidedSearchEntry[] {
  return activities.map((activity) => ({
    slug: activity.slug,
    title: activity.title,
    organization: activity.organization.name,
    sport: activity.sport.slug,
    season: activity.season,
    minGrade: activity.min_grade,
    maxGrade: activity.max_grade,
    open: customerFacingState(activity, now).state === "open",
  }))
}

function daysUntil(date: Date, now: Date) {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return Math.round((date.getTime() - startOfToday) / DAY_MS)
}

/**
 * The homepage calendar: deadlines in the next 7 days and registrations
 * opening in the next 30 days. Matches /calendar: listings whose status is
 * stale ("check with organization") stay in, only confirmed-closed ones drop.
 */
export async function registrationCalendar(now: Date, audienceTypes: string[], limit = 5) {
  const events = await calendarEvents(now, {
    kinds: ["registration_close", "registration_open"],
    audienceTypes,
  })
  const closingThisWeek: CalendarEvent[] = []
  const openingSoon: CalendarEvent[] = []
  for (const event of events) {
    const days = daysUntil(event.date, now)
    const state = customerFacingState(event.activity, now).state
    if (state === "closed") continue
    if (event.kind === "registration_close" && days >= 0 && days <= 7) {
      closingThisWeek.push(event)
    } else if (event.kind === "registration_open" && days >= 1 && days <= 30 && state !== "open") {
      openingSoon.push(event)
    }
  }
  return {
    closingThisWeek: closingThisWeek.slice(0, limit),
    openingSoon: openingSoon.slice(0, limit),
  }
}
