// This module reaches the database, so importing it from a Client Component
// would pull the Postgres driver into the browser bundle. Fails fast with a
// clear message instead of the opaque "Can't resolve 'net'" build error.
// Display labels live in `lib/labels.ts`, which is safe to import anywhere.
import "server-only"

import { cache } from "react"
import {
  adminCounts,
  closingSoonOfferings,
  currentWeeklyEdition as currentWeeklyEditionRow,
  featuredOfferings,
  listOrganizations,
  listReports,
  listSports,
  listTowns,
  listWeeklyEditions,
  offeringById,
  offeringsByIds,
  offeringsByOrganizationSlug,
  offeringsByProgramSlug,
  offeringsBySportSlug,
  organizationByIdOrSlug,
  pendingReviewCandidates,
  pendingWeeklyStoryCandidateCount,
  pendingWeeklyStoryCandidates,
  programSlugsForStaticParams,
  publishedOfferingsForCounts,
  recentlyOpenedOfferings,
  searchOfferings,
  weeklyEditionBySlug as weeklyEditionBySlugRow,
  type OfferingListing,
  type PendingReviewCandidateRow,
  type ReportRow,
  type ReportStatus,
  type WeeklyEditionRow,
  type WeeklyStoryCandidateRow,
  type WeeklyStoryRow,
} from "@openplay/db"
import { LAUNCH_HUB, SEASONS, coversWorkday, sessionLengthBucket, type LatLng } from "@openplay/core"
import { DEFAULT_RADIUS as DEFAULT_RADIUS_MILES } from "@/lib/labels"
import { parseSessionDays } from "@/lib/camp-format"
import { parsePriceTiers } from "@/lib/pricing"
import {
  CLOSING_SOON_DAYS,
  customerFacingState,
  daysBetween,
  hasSeasonEnded,
  parseDate,
  registrationStatus,
  startOfDay,
} from "@/lib/registration-status"
import type {
  Activity,
  ActivityWithRelations,
  AlertTrigger,
  CustomerFacingState,
  Organization,
  RegistrationStatus,
  ReviewCandidate,
  Season,
  Sport,
  WeeklyEdition,
  WeeklyEditionSummary,
  WeeklyStory,
} from "@/lib/types"

/**
 * The launch-region hub, used as the default search origin.
 *
 * Distances are now computed with real PostGIS geography rather than the
 * hand-maintained `distance_from_hub` column the prototype carried.
 */
export const HUB = { town: "Montpelier", state: "VT", zip: "05602" }

/**
 * Postgres timestamps to the plain `YYYY-MM-DD` strings the UI formats.
 *
 * Truncating to a calendar date avoids the off-by-one that appears when a
 * timestamp is rendered in a timezone behind UTC.
 */
function toDateString(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null
}

/**
 * Labels and filter constants now live in `lib/labels.ts` so Client Components
 * can import them without pulling the Postgres driver into the browser bundle.
 * Imported (not just re-exported) because this module uses DEFAULT_RADIUS
 * itself, then re-exported so existing server-side imports keep working.
 */
export {
  DEFAULT_RADIUS,
  alertTriggerLabels,
  genderLabels,
  programTypeLabels,
  seasonLabels,
  towns,
  verificationLabels,
} from "@/lib/labels"

export async function listTownNames() {
  return listTowns()
}

/** Organization id/name pairs for the "who runs it" picker on `/submit`. */
export async function organizationOptions() {
  const rows = await listOrganizations()
  return rows.map((row) => ({ id: row.id, name: row.name }))
}

/* -------------------------------------------------------------------------- */
/*  Adapter: OfferingListing -> ActivityWithRelations                         */
/* -------------------------------------------------------------------------- */

/**
 * Project a joined offering row onto the prototype's flat `Activity` shape.
 *
 * The database now models a durable `program` separately from its dated
 * `program_offering`, but every existing component reads the flattened shape.
 * Keeping this adapter means the schema split shipped without a UI rewrite,
 * and components can migrate to the richer shape incrementally.
 */
export function listingToActivity(listing: OfferingListing): ActivityWithRelations {
  const organization: Organization = {
    id: listing.organizationId,
    name: listing.organizationName,
    slug: listing.organizationSlug,
    organization_type: listing.organizationType as Organization["organization_type"],
    website_url: listing.organizationWebsite,
    town: listing.town,
    state: listing.state,
    verified: listing.organizationVerified,
  }

  const sport: Sport = {
    id: listing.sportId,
    name: listing.sportName,
    slug: listing.sportSlug,
    monogram: listing.sportMonogram,
    tone: listing.sportTone,
    icon_key: listing.sportIconKey,
    primarySeasons: listing.sportPrimarySeasons ?? [],
    blurb: listing.sportBlurb ?? "",
  }

  const activity: Activity = {
    id: listing.offeringId,
    slug: listing.programSlug,
    organization_id: listing.organizationId,
    sport_id: listing.sportId,
    program_id: listing.programId,
    title: listing.title,
    description: listing.description ?? "",
    program_type: listing.programType as Activity["program_type"],
    gender: listing.gender as Activity["gender"],
    audience_type: (listing.audienceType as Activity["audience_type"]) ?? null,
    min_age: listing.minAge,
    max_age: listing.maxAge,
    min_grade: listing.minGrade,
    max_grade: listing.maxGrade,
    season: listing.season,
    season_year: listing.seasonYear,
    registration_open_date: listing.registrationOpenDate,
    registration_close_date: listing.registrationCloseDate,
    season_start_date: listing.seasonStartDate,
    season_end_date: listing.seasonEndDate,
    dates_reviewed_at: listing.datesReviewedAt ? listing.datesReviewedAt.toISOString() : null,
    registration_url: listing.registrationUrl,
    registration_provider: listing.registrationProvider,
    status_override: listing.statusOverride as Activity["status_override"],
    registration_fee: listing.registrationFee,
    currency: listing.currency,
    scholarship_available: listing.scholarshipAvailable,
    additional_fees: listing.additionalFees,
    tryout_required: listing.tryoutRequired,
    tryout_details: listing.tryoutDetails,
    tryout_date: listing.tryoutDate,
    town: listing.town,
    state: listing.state,
    zip: listing.zip,
    venue_name: listing.venueName,
    venue_address: listing.venueAddress,
    // Real geodesic distance, replacing the prototype's hardcoded value. Stays
    // null (never 0) when ungeocoded — a fallback of 0 would render as "in
    // Montpelier" for an activity that could be anywhere in the state.
    distance_from_hub: listing.distanceMiles,
    residency_requirement: listing.residencyRequirement,
    experience_level: listing.experienceLevel,
    beginner_friendly: listing.beginnerFriendly,
    equipment_requirements: listing.equipmentRequirements,
    practice_schedule: listing.practiceSchedule,
    game_schedule: listing.gameSchedule,
    capacity: listing.capacity,
    waitlist_available: listing.waitlistAvailable,
    contact_name: listing.contactName,
    contact_email: listing.contactEmail,
    contact_url: listing.contactUrl,

    // Provenance. The trust note renders these, so they are mapped explicitly
    // rather than defaulted — an empty source would silently weaken the claim.
    source_url: listing.sourceUrl ?? "",
    source_type: listing.sourceType as Activity["source_type"],
    date_discovered: toDateString(listing.dateDiscovered) ?? "",
    verification_method: listing.verificationMethod ?? "",
    verification_status: listing.offeringVerificationStatus as Activity["verification_status"],
    date_last_checked: toDateString(listing.dateLastChecked),

    published: listing.published,
    created_at: listing.createdAt.toISOString(),
    updated_at: listing.updatedAt.toISOString(),

    program_format: listing.programFormat,
    camp_focus: listing.campFocus,
    camp_stay: listing.campStay,
    camp_period: listing.campPeriod,
    day_length: listing.dayLength,
    daily_start_time: listing.dailyStartTime,
    daily_end_time: listing.dailyEndTime,
    before_care: listing.beforeCare,
    after_care: listing.afterCare,
    extended_care_details: listing.extendedCareDetails,
    sessions: parseSessionDays(listing.sessions),
    pricing: parsePriceTiers(listing.pricing, listing.currency),
  }

  return { ...activity, organization, sport }
}

/* -------------------------------------------------------------------------- */
/*  Reads                                                                     */
/* -------------------------------------------------------------------------- */

/** Every published offering, ordered by registration urgency. */
export async function allActivities(audienceTypes?: string[]): Promise<ActivityWithRelations[]> {
  const rows = await searchOfferings({ origin: LAUNCH_HUB, radiusMiles: null, audienceTypes })
  return rows.map(listingToActivity)
}

/**
 * Ranks youth programs first, preserving each group's existing relative order
 * (Array#sort is stable). Used where the product wants youth to lead without
 * hiding family/adult programs outright — home page urgency rails.
 */
function prioritizeYouth<T extends { audience_type: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const rank = (item: T) => (item.audience_type === "youth" ? 0 : 1)
    return rank(a) - rank(b)
  })
}

/**
 * Resolve a program slug to its most relevant offering.
 *
 * A program has many offerings across seasons, but the detail page URL is the
 * durable program slug. The newest season-year is the one a parent means when
 * they open the page, so ordering comes from the query rather than insertion
 * order. Falls back to an offering-id lookup so older links keep working.
 */
export async function activityBySlug(slug: string) {
  const rows = await offeringsByProgramSlug(slug)
  if (rows[0]) return listingToActivity(rows[0])

  const byId = await offeringById(slug)
  return byId ? listingToActivity(byId) : null
}

/**
 * Every program slug with at least one published offering, for
 * `generateStaticParams` on the activity detail page.
 */
export async function allPublishedActivitySlugs() {
  return programSlugsForStaticParams()
}

/** Lookup by offering id. Admin surfaces address a specific dated offering. */
export async function activityById(id: string) {
  const row = await offeringById(id)
  return row ? listingToActivity(row) : null
}

export async function activitiesForOrganization(slug: string) {
  const rows = await offeringsByOrganizationSlug(slug)
  return rows.map(listingToActivity)
}

// Request-cached so the sport page and its generateMetadata share one read.
export const activitiesForSport = cache(async (slug: string) => {
  const rows = await offeringsBySportSlug(slug)
  return rows.map(listingToActivity)
})

/**
 * The sport page's live set: published offerings whose season hasn't ended.
 * This is the single definition of a sport's program count — the sport page,
 * its metadata title, the homepage, and /sports all derive from it.
 */
export async function liveActivitiesForSport(slug: string, now = new Date()) {
  return (await activitiesForSport(slug)).filter((a) => !hasSeasonEnded(a, now))
}

/**
 * Admin-flagged Featured listings for the labeled rail. A separate read from
 * every organic list: search and sport sections never see `featured_at`, so
 * this rail is the only place the flag has any effect. Ended seasons drop out
 * so the rail never promotes something a parent can't act on.
 */
export async function featuredActivities(
  opts: { sportSlug?: string; now?: Date; limit?: number } = {},
): Promise<ActivityWithRelations[]> {
  const now = opts.now ?? new Date()
  const limit = opts.limit ?? 3
  const rows = await featuredOfferings({ sportSlug: opts.sportSlug, limit: limit * 2 })
  return rows
    .map(listingToActivity)
    .filter((a) => !hasSeasonEnded(a, now))
    .slice(0, limit)
}

/**
 * Organizations by slug, mapped to the snake_case shape the UI reads.
 *
 * The database uses camelCase columns; translating here keeps that boundary in
 * one place instead of spreading naming conversions across components.
 */
/**
 * Maps a raw (camelCase) Drizzle organizations row onto the snake_case
 * `Organization` shape the UI reads. Shared by every query that returns an
 * organization so `website_url` and friends aren't silently dropped by a
 * naive `as unknown as Organization` cast — that previously left the "visit
 * website" button unable to render on the admin organizations list even when
 * the row had a website_url.
 */
function toOrganization(row: NonNullable<Awaited<ReturnType<typeof organizationByIdOrSlug>>>): Organization {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    organization_type: row.organizationType as Organization["organization_type"],
    website_url: row.websiteUrl,
    registration_platform: row.registrationPlatform,
    contact_email: row.contactEmail,
    phone: row.phone,
    town: row.town,
    state: row.state,
    zip: row.zip,
    verified: row.verified,
    last_verified_at: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString().slice(0, 10) : null,
    about: row.about,
  }
}

export async function organizationById(idOrSlug: string): Promise<Organization | null> {
  // Existing links address organizations by id; newer ones use the slug.
  // Accepting both means neither form 404s.
  const row = await organizationByIdOrSlug(idOrSlug)
  if (!row) return null
  return toOrganization(row)
}

/* -------------------------------------------------------------------------- */
/*  Search                                                                    */
/* -------------------------------------------------------------------------- */

export type SearchParamsShape = {
  q?: string
  sport?: string
  age?: string
  grade?: string
  season?: string
  town?: string
  zip?: string
  /** Rounded "lat,lng" from "Use my location". */
  near?: string
  radius?: string
  gender?: string
  level?: string
  status?: string
  tryouts?: string
  cost?: string
  sort?: string
  audience?: string
  /** Camp facets. `format=camp` scopes any search to camps. */
  format?: string
  focus?: string
  stay?: string
  period?: string
  length?: string
  coverage?: string
  from?: string
  to?: string
  /** "1" shows camp sessions that have already ended. */
  past?: string
}

export type SearchFilters = {
  q: string | null
  sport: string | null
  age: number | null
  grade: number | null
  season: Season | null
  town: string | null
  zip: string | null
  radius: number
  gender: string | null
  level: string | null
  status: string | null
  tryouts: string | null
  cost: string | null
  sort: string
  /**
   * "youth" | "adult" | "family" | "all". Defaults to "youth" (PRD priority:
   * youth programs are the default scope), unlike every other filter here,
   * which defaults to "no constraint".
   */
  audience: string
  format: string | null
  focus: string | null
  stay: string | null
  period: string | null
  /** A `SessionLength` bucket, computed from run dates after the query. */
  length: string | null
  /** "workday": full day, or before and after care. */
  coverage: string | null
  from: string | null
  to: string | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Maps the UI's 3-way audience choice onto the schema's 4-value vocabulary. */
export const AUDIENCE_FILTER_TO_TYPES: Record<string, string[] | undefined> = {
  youth: ["youth"],
  adult: ["adult"],
  family: ["family", "all_ages"],
  all: undefined,
}

export function parseFilters(params: SearchParamsShape): SearchFilters {
  const num = (v?: string) => {
    if (!v) return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return {
    q: params.q?.trim() || null,
    sport: params.sport && params.sport !== "any" ? params.sport : null,
    age: num(params.age),
    grade: num(params.grade),
    season: params.season && params.season !== "any" ? (params.season as Season) : null,
    town: params.town && params.town !== "any" ? params.town : null,
    zip: params.zip || null,
    radius: num(params.radius) ?? DEFAULT_RADIUS_MILES,
    gender: params.gender && params.gender !== "any" ? params.gender : null,
    level: params.level && params.level !== "any" ? params.level : null,
    status: params.status && params.status !== "any" ? params.status : null,
    tryouts: params.tryouts && params.tryouts !== "any" ? params.tryouts : null,
    cost: params.cost && params.cost !== "any" ? params.cost : null,
    sort: params.sort ?? "relevance",
    audience: params.audience && params.audience in AUDIENCE_FILTER_TO_TYPES ? params.audience : "youth",
    format: pick(params.format),
    focus: pick(params.focus),
    stay: pick(params.stay),
    period: pick(params.period),
    length: pick(params.length),
    coverage: params.coverage === "workday" ? "workday" : null,
    from: params.from && ISO_DATE.test(params.from) ? params.from : null,
    to: params.to && ISO_DATE.test(params.to) ? params.to : null,
  }
}

function pick(value?: string) {
  return value && value !== "any" ? value : null
}

export type EligibilityFlag = "eligible" | "check_rules" | "no_criteria"

function inRange(value: number | null, min: number | null, max: number | null) {
  if (value === null) return null
  if (min === null && max === null) return null
  if (min !== null && value < min) return false
  if (max !== null && value > max) return false
  return true
}

/**
 * Deterministic eligibility (PRD 31). When age and grade disagree, the activity
 * is surfaced with a caution note rather than silently excluded.
 *
 * Search filters carry a loose age/grade rather than a full child profile, so
 * this stays local instead of using core's stricter `checkEligibility`, which
 * requires gender preference and a birth year.
 */
function evaluateEligibility(
  bounds: {
    minAge: number | null
    maxAge: number | null
    minGrade: number | null
    maxGrade: number | null
  },
  filters: Pick<SearchFilters, "age" | "grade">,
): { include: boolean; flag: EligibilityFlag; note: string | null } {
  const ageMatch = inRange(filters.age, bounds.minAge, bounds.maxAge)
  const gradeMatch = inRange(filters.grade, bounds.minGrade, bounds.maxGrade)

  if (ageMatch === null && gradeMatch === null) {
    return { include: true, flag: "no_criteria", note: null }
  }
  if (ageMatch === false && gradeMatch === false) {
    return { include: false, flag: "check_rules", note: null }
  }
  if (ageMatch === false || gradeMatch === false) {
    return {
      include: true,
      flag: "check_rules",
      note: "Eligibility may depend on program rules.",
    }
  }
  return { include: true, flag: "eligible", note: null }
}

export type SearchResult = ActivityWithRelations & {
  status: RegistrationStatus
  /**
   * The same collapsed 4-state value `ActivityCard` derives via
   * `customerFacingState()` for display. Sorting is keyed off this, not the
   * finer-grained `status` above — otherwise a listing whose season has
   * ended (and therefore renders "Registration Closed") but whose raw
   * `registrationStatus()` doesn't know about season end dates could still
   * rank as "open" and float to the top of the default sort.
   */
  customerState: CustomerFacingState
  eligibility: EligibilityFlag
  eligibilityNote: string | null
}

/**
 * Run a search against the database.
 *
 * Hard filters (sport, season, town, radius, gender, cost, status) execute in
 * SQL so the database does the narrowing. Eligibility and ordering then run in
 * the shared core package, which keeps ranking identical between web and any
 * future mobile client.
 */
export async function searchActivities(
  filters: SearchFilters,
  now = new Date(),
  origin: { point: LatLng; label: string } = { point: LAUNCH_HUB, label: "Montpelier" },
  options: { ignoreRadius?: boolean } = {},
): Promise<SearchResult[]> {
  const rows = await searchOfferings({
    query: filters.q,
    origin: origin.point,
    radiusMiles: options.ignoreRadius ? null : filters.radius,
    sportSlugs: filters.sport ? [filters.sport] : undefined,
    season: filters.season,
    towns: filters.town ? [filters.town] : undefined,
    gender: filters.gender,
    programTypes:
      filters.level === "recreational"
        ? ["recreational", "school"]
          : filters.level === "competitive"
            ? ["competitive", "club"]
            : undefined,
    tryoutRequired: filters.tryouts === "yes" ? true : filters.tryouts === "no" ? false : null,
    freeOnly: filters.cost === "free",
    audienceTypes: AUDIENCE_FILTER_TO_TYPES[filters.audience],
    programFormats: filters.format ? [filters.format] : undefined,
    campFocuses: filters.focus ? [filters.focus] : undefined,
    campStays: filters.stay ? [filters.stay] : undefined,
    campPeriods: filters.period ? [filters.period] : undefined,
    dayLengths: filters.coverage === "workday" ? undefined : filters.length === "half_day" || filters.length === "full_day" ? [filters.length] : undefined,
    runsFrom: filters.from,
    runsTo: filters.to,
  })

  const results: SearchResult[] = []

  for (const row of rows) {
    if (filters.length && filters.length !== "half_day" && filters.length !== "full_day") {
      if (sessionLengthBucket(row.seasonStartDate, row.seasonEndDate) !== filters.length) continue
    }
    if (filters.coverage === "workday" && !coversWorkday(row)) continue

    const activity = { ...listingToActivity(row), distance_origin: origin.label }
    const status = registrationStatus(activity, now)
    // The collapsed state actually shown on the card (see `ActivityCard`).
    // `status` alone misses cases `customerState` catches — e.g. a season
    // that ended with no explicit registration_close_date reads as "open"
    // by dates alone but renders as "Registration Closed" on the card — so
    // any "is this closed?" filtering below must agree with `customerState`,
    // not `status`, or a listing can pass a "hide closed" filter while still
    // showing a closed pill.
    const customerState = customerFacingState(activity, now).state

    if (filters.status) {
      if (filters.status === "open" && customerState !== "open") continue
      if (filters.status === "upcoming" && customerState !== "coming_up") continue
      if (filters.status === "closing_soon" && status !== "closing_soon") continue
      if (filters.status === "not_closed" && customerState === "closed") continue
    }

    const eligibility = evaluateEligibility(
      {
        minAge: row.minAge,
        maxAge: row.maxAge,
        minGrade: row.minGrade,
        maxGrade: row.maxGrade,
      },
      { age: filters.age, grade: filters.grade },
    )
    if (!eligibility.include) continue

    results.push({
      ...activity,
      status,
      customerState,
      eligibility: eligibility.flag,
      eligibilityNote: eligibility.note,
    })
  }

  return sortResults(results, filters, now)
}

/**
 * A search should never dead-end just because the visitor is far away (an IP
 * in Boston, a VPN, an out-of-state ZIP). When nothing falls inside the
 * distance limit, rerun without it — every other filter and the chosen sort
 * still apply — and flag it so the page can say nothing was nearby.
 */
export async function searchActivitiesNearby(
  filters: SearchFilters,
  now: Date,
  origin: { point: LatLng; label: string },
): Promise<{ results: SearchResult[]; widened: boolean }> {
  const nearby = await searchActivities(filters, now, origin)
  // Listings without a geocoded location always pass the radius filter, so a
  // far-away origin still returns those. Only a located listing proves
  // something is actually nearby.
  if (nearby.some((result) => result.distance_from_hub != null)) return { results: nearby, widened: false }
  const everywhere = await searchActivities(filters, now, origin, { ignoreRadius: true })
  return { results: everywhere, widened: everywhere.length > 0 }
}

/**
 * Ranked by the same 4-state value shown on the card (`customerState`), not
 * the finer-grained `status` — see the note on `SearchResult.customerState`.
 * Sorting on `status` instead let listings whose card actually reads
 * "Registration Closed" (season ended, no close date; or a stale check-with-
 * organization case) outrank ones legitimately open, since `status` alone
 * doesn't know about season-end or staleness.
 */
const customerStateRank: Record<CustomerFacingState, number> = {
  open: 0,
  coming_up: 1,
  check_with_org: 2,
  closed: 3,
}

/**
 * Neutral ordering only (PRD 47): eligibility, then registration urgency,
 * then distance. Never ability, reputation, or paid placement.
 */
export function sortResults(results: SearchResult[], filters: SearchFilters, now = new Date()) {
  const sorted = [...results]
  if (filters.sort === "deadline") {
    return sorted.sort((a, b) => {
      const ad = parseDate(a.registration_close_date)?.getTime() ?? Number.POSITIVE_INFINITY
      const bd = parseDate(b.registration_close_date)?.getTime() ?? Number.POSITIVE_INFINITY
      return ad - bd
    })
  }
  if (filters.sort === "distance") {
    return sorted.sort(
      (a, b) =>
        (a.distance_from_hub ?? Number.POSITIVE_INFINITY) -
        (b.distance_from_hub ?? Number.POSITIVE_INFINITY),
    )
  }
  if (filters.sort === "cost") {
    return sorted.sort(
      (a, b) =>
        (a.registration_fee ?? Number.POSITIVE_INFINITY) -
        (b.registration_fee ?? Number.POSITIVE_INFINITY),
    )
  }
  return sorted.sort((a, b) => {
    const eligibilityRank = (r: SearchResult) => (r.eligibility === "check_rules" ? 1 : 0)
    if (eligibilityRank(a) !== eligibilityRank(b)) return eligibilityRank(a) - eligibilityRank(b)

    const stateRank = customerStateRank[a.customerState] - customerStateRank[b.customerState]
    if (stateRank !== 0) return stateRank

    // Within the "open" bucket, closing-soon listings still bubble up ahead
    // of open-ended ones — same nuance the old `closing_soon` urgency rank
    // captured, just derived from the actual close date instead of a
    // separate top-level status.
    if (a.customerState === "open" && b.customerState === "open") {
      const ad = parseDate(a.registration_close_date)?.getTime() ?? Number.POSITIVE_INFINITY
      const bd = parseDate(b.registration_close_date)?.getTime() ?? Number.POSITIVE_INFINITY
      if (ad !== bd) return ad - bd
    }

    return (a.distance_from_hub ?? Number.POSITIVE_INFINITY) - (b.distance_from_hub ?? Number.POSITIVE_INFINITY)
  })
}

export function countActiveFilters(filters: SearchFilters) {
  let count = 0
  if (filters.sport) count++
  if (filters.age !== null) count++
  if (filters.grade !== null) count++
  if (filters.season) count++
  if (filters.town) count++
  if (filters.gender) count++
  if (filters.level) count++
  if (filters.status) count++
  if (filters.tryouts) count++
  if (filters.cost) count++
  if (filters.radius !== DEFAULT_RADIUS_MILES) count++
  // "youth" is the default scope, not an unconstrained state, so only a
  // *different* audience choice counts as an active filter.
  if (filters.audience !== "youth") count++
  // `format` is the page's scope on /camps, not a user-chosen filter.
  if (filters.focus) count++
  if (filters.stay) count++
  if (filters.period) count++
  if (filters.length) count++
  if (filters.coverage) count++
  if (filters.from || filters.to) count++
  return count
}

/**
 * Camps order: open registration first, then soonest start. Undated camps sort
 * last; the hub renders them under "Dates not posted yet".
 */
export function sortCamps(results: SearchResult[]) {
  return [...results].sort((a, b) => {
    const stateRank = customerStateRank[a.customerState] - customerStateRank[b.customerState]
    if (stateRank !== 0) return stateRank
    const as = parseDate(a.season_start_date)?.getTime() ?? Number.POSITIVE_INFINITY
    const bs = parseDate(b.season_start_date)?.getTime() ?? Number.POSITIVE_INFINITY
    return as - bs
  })
}

/* -------------------------------------------------------------------------- */
/*  Home page collections                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Fetches a wider pool than `limit` so youth programs can be promoted ahead
 * of family/adult ones (PRD: youth is the priority for "Don't miss these")
 * without dropping the rail to zero results when few youth deadlines exist.
 */
export async function closingSoon(now = new Date(), limit = 4) {
  const rows = await closingSoonOfferings(CLOSING_SOON_DAYS, limit * 4)
  return prioritizeYouth(rows.map(listingToActivity).filter((a) => !hasSeasonEnded(a, now))).slice(0, limit)
}

export async function recentlyOpened(now = new Date(), limit = 4) {
  const rows = await recentlyOpenedOfferings(14, limit * 4)
  return prioritizeYouth(rows.map(listingToActivity)).slice(0, limit)
}

export async function upcomingSeasonCounts(now = new Date(), audienceTypes?: string[]) {
  const list = await allActivities(audienceTypes)
  return SEASONS.map((season) => {
    const items = list.filter((a) => a.season === season)
    const openNow = items.filter((a) =>
      ["open", "closing_soon"].includes(registrationStatus(a, now)),
    ).length
    return { season, total: items.length, openNow }
  })
}

  /**
   * Per-sport `total` and `openNow` come from the same live set as
   * `liveActivitiesForSport`, so every surface shows the sport page's number.
   *
   * `rankAudienceTypes` only feeds the sort key, which keeps the tile order
   * (and the homepage's "Popular right now" picks) exactly as before.
   */
  export async function sportSummaries(now = new Date(), rankAudienceTypes?: string[]) {
  const [sportRows, published, ranked] = await Promise.all([
  listSports(),
  publishedOfferingsForCounts(),
  allActivities(rankAudienceTypes),
  ])
  const live = published.map(listingToActivity).filter((a) => !hasSeasonEnded(a, now))
  const rankTotals = new Map<string, number>()
  for (const a of ranked) rankTotals.set(a.sport_id, (rankTotals.get(a.sport_id) ?? 0) + 1)
  return sportRows
  .map((sport) => {
  const items = live.filter((a) => a.sport_id === sport.id)
  const openNow = items.filter((a) =>
  ["open", "closing_soon"].includes(registrationStatus(a, now)),
  ).length
  return { sport: sport as unknown as Sport, total: items.length, openNow, rankTotal: rankTotals.get(sport.id) ?? 0 }
  })
  .sort((a, b) => b.rankTotal - a.rankTotal || a.sport.name.localeCompare(b.sport.name))
  }

export async function organizationSummaries(now = new Date(), audienceTypes?: string[]) {
  const [orgRows, list] = await Promise.all([listOrganizations(), allActivities(audienceTypes)])
  return orgRows
    .map((row) => {
      const organization = toOrganization(row)
      const items = list.filter((a) => a.organization_id === organization.id)
      const openNow = items.filter((a) =>
        ["open", "closing_soon"].includes(registrationStatus(a, now)),
      ).length
      return { organization, total: items.length, openNow }
    })
    .sort((a, b) => b.total - a.total)
}

/* -------------------------------------------------------------------------- */
/*  Calendar                                                                  */
/* -------------------------------------------------------------------------- */

export type { CalendarEventKind } from "@/lib/labels"
import type { CalendarEventKind } from "@/lib/labels"
export { calendarEventLabels, DEFAULT_CALENDAR_KINDS } from "@/lib/labels"
import { DEFAULT_CALENDAR_KINDS } from "@/lib/labels"

export type CalendarEvent = {
  id: string
  kind: CalendarEventKind
  date: Date
  activity: ActivityWithRelations
}

export async function calendarEvents(
  now = new Date(),
  options: { kinds?: CalendarEventKind[]; audienceTypes?: string[] } = {},
) {
  const kinds = new Set(options.kinds ?? DEFAULT_CALENDAR_KINDS)
  const events: CalendarEvent[] = []
  const list = await allActivities(options.audienceTypes)
  for (const activity of list) {
    const push = (kind: CalendarEventKind, value: string | null) => {
      if (!kinds.has(kind)) return
      const date = parseDate(value)
      if (!date) return
      events.push({ id: `${activity.id}_${kind}`, kind, date, activity })
    }
    push("registration_open", activity.registration_open_date)
    push("registration_close", activity.registration_close_date)
    push("tryout", activity.tryout_date)
    push("season_start", activity.season_start_date)
  }
  return events
    .filter((e) => daysBetween(startOfDay(now), e.date) >= 0)
    .sort((a, b) => a.date.getTime() - b.date.getTime())
}

/**
 * Season starts anywhere in the calendar month containing `now` — including
 * days already passed. Used as the homepage's "Don't miss these" fallback
 * when there are no upcoming deadlines: a parent scanning what's happening
 * this month still benefits from seeing a program that already started,
 * unlike `/calendar` itself (via `calendarEvents`), which only ever looks
 * ahead. Reuses `allActivities()` — the same unfiltered, hub-distance-
 * annotated list `/calendar` reads from — rather than introducing a new geo
 * restriction of its own.
 */
export async function seasonStartsInCurrentMonth(now = new Date()) {
  const list = await allActivities()
  const year = now.getFullYear()
  const month = now.getMonth()
  const events: CalendarEvent[] = []
  for (const activity of list) {
    const date = parseDate(activity.season_start_date)
    if (!date) continue
    if (date.getFullYear() === year && date.getMonth() === month) {
      events.push({ id: `${activity.id}_season_start`, kind: "season_start", date, activity })
    }
  }
  // This fallback fills the same "Don't miss these" slot deadlines normally
  // occupy, so it gets the same youth-first treatment. Date-sort first, then
  // stably promote youth within that order.
  const byDate = events.sort((a, b) => a.date.getTime() - b.date.getTime())
  return prioritizeYouth(byDate.map((e) => ({ ...e, audience_type: e.activity.audience_type })))
}

export function groupEventsByMonth(events: CalendarEvent[]) {
  const groups = new Map<string, { label: string; events: CalendarEvent[] }>()
  for (const event of events) {
    const key = `${event.date.getFullYear()}-${event.date.getMonth()}`
    if (!groups.has(key)) {
      groups.set(key, {
        label: event.date.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
        events: [],
      })
    }
    groups.get(key)!.events.push(event)
  }
  return Array.from(groups.values())
}

/* -------------------------------------------------------------------------- */
/*  Admin metrics                                                             */
/* -------------------------------------------------------------------------- */

export async function adminMetrics(now = new Date()) {
  const [counts, all] = await Promise.all([adminCounts(30), allActivities()])
  return {
    active: counts.publishedOfferings,
    unverified: counts.unverified,
    deadlineSoon: counts.closingSoon,
    missingDates: counts.missingDates,
    stale: counts.stale,
    openReports: counts.openReports,
    closingSoonWindow: CLOSING_SOON_DAYS,
    all,
  }
}

/* -------------------------------------------------------------------------- */
/*  "This Week" editorial feature                                            */
/* -------------------------------------------------------------------------- */

/**
 * Sport lookup keyed by id, built once per request rather than joined in SQL —
 * a weekly edition has at most a handful of stories, so a handful of extra
 * lookups against an already-fetched, tiny `sports` table costs nothing and
 * keeps `weeklyStories` a plain flat table with no join dependency.
 */
async function sportsById(): Promise<Map<string, Sport>> {
  const rows = await listSports()
  return new Map(rows.map((row) => [row.id, row as unknown as Sport]))
}

function toWeeklyStory(row: WeeklyStoryRow, sports: Map<string, Sport>): WeeklyStory {
  return {
    id: row.id,
    sortOrder: row.sortOrder,
    featuredRank: row.featuredRank,
    headline: row.headline,
    teaser: row.teaser,
    body: row.body,
    categoryLabel: row.categoryLabel,
    sport: row.sportId ? sports.get(row.sportId) ?? null : null,
    season: row.season as Season | null,
    locationLabel: row.locationLabel,
    organizationName: row.organizationName,
    organizationId: row.organizationId,
    registrationStatus: row.registrationStatus as RegistrationStatus | null,
    registrationOpensOn: row.registrationOpensOn,
    registrationClosesOn: row.registrationClosesOn,
    waitlistStatus: row.waitlistStatus,
    programDatesLabel: row.programDatesLabel,
    sourceUrl: row.sourceUrl,
    sourceLabel: row.sourceLabel,
    image: row.imageUrl && row.imageAlt ? { src: row.imageUrl, alt: row.imageAlt } : null,
    ctaLabel: row.ctaLabel,
    ctaHref: row.ctaHref,
    missingActivity: row.missingActivity,
    missingActivityNote: row.missingActivityNote,
  }
}

function toWeeklyEdition(
  edition: WeeklyEditionRow,
  storyRows: WeeklyStoryRow[],
  sports: Map<string, Sport>,
): WeeklyEdition {
  return {
    id: edition.id,
    weekSlug: edition.weekSlug,
    weekStart: edition.weekStart,
    weekEnd: edition.weekEnd,
    title: edition.title,
    intro: edition.intro,
    publishedAt: edition.publishedAt ? edition.publishedAt.toISOString() : null,
    stories: storyRows.map((row) => toWeeklyStory(row, sports)),
  }
}

/** The current "What's happening this week" edition, or null before the first one is published. */
export async function currentWeeklyEdition(): Promise<WeeklyEdition | null> {
  const [result, sports] = await Promise.all([currentWeeklyEditionRow(), sportsById()])
  if (!result) return null
  return toWeeklyEdition(result.edition, result.stories, sports)
}

/** One edition by its `/this-week/[week]` route slug. */
export async function weeklyEditionBySlug(weekSlug: string): Promise<WeeklyEdition | null> {
  const [result, sports] = await Promise.all([weeklyEditionBySlugRow(weekSlug), sportsById()])
  if (!result) return null
  return toWeeklyEdition(result.edition, result.stories, sports)
}

/** Newest-first archive list for the `/this-week` sidebar/drawer and prev/next navigation. */
export async function weeklyEditionSummaries(): Promise<WeeklyEditionSummary[]> {
  const rows = await listWeeklyEditions()
  return rows.map((row) => ({
    weekSlug: row.weekSlug,
    weekStart: row.weekStart,
    weekEnd: row.weekEnd,
    title: row.title,
  }))
}

/**
 * The "This Week" candidate shortlist — backs `/admin/weekly-candidates`.
 * Rows are plain columns already, so no shape adapter is needed the way
 * `listingToActivity` is for offerings.
 */
export async function weeklyStoryCandidateQueue(): Promise<WeeklyStoryCandidateRow[]> {
  return pendingWeeklyStoryCandidates()
}

/** Count for the admin dashboard's "Work queues" card. */
export async function weeklyStoryCandidateCount(): Promise<number> {
  return pendingWeeklyStoryCandidateCount()
}

/**
 * A report enriched for the admin queue: the raw row plus the human-readable
 * activity it points at. Dates are pre-formatted to ISO strings so the whole
 * item is serializable across the server/client boundary the queue renders in.
 */
export type ReportQueueItem = {
  id: string
  category: ReportRow["category"]
  status: ReportStatus
  details: string | null
  reporterEmail: string | null
  reportedAt: string
  /** Display label for what the report targets; static text when it's not tied to a listing. */
  activityTitle: string
  /** Present only when the target resolves to a live, linkable activity. */
  activitySlug: string | null
  /** The offering id, for deep-linking into the admin editor. Null for untargeted (contact-form) reports. */
  offeringId: string | null
}

/**
 * The admin accuracy-report queue, read from the live `reports` table and
 * enriched with each report's activity title + slug.
 *
 * Offerings are resolved in a single batched query (not per-row) to avoid an
 * N+1. Reports with no `offeringId` — general contact inquiries — get a static
 * label instead of a broken link.
 */
export async function reportQueue(): Promise<ReportQueueItem[]> {
  const rows = await listReports()

  const offeringIds = [...new Set(rows.map((r) => r.offeringId).filter((id): id is string => id !== null))]
  const offerings = await offeringsByIds(offeringIds)
  const byId = new Map(offerings.map((o) => [o.offeringId, o]))

  return rows.map((row) => {
    const offering = row.offeringId ? byId.get(row.offeringId) : undefined
    return {
      id: row.id,
      category: row.category,
      status: row.status as ReportStatus,
      details: row.details,
      reporterEmail: row.reporterEmail,
      reportedAt: row.reportedAt.toISOString(),
      activityTitle: offering?.title ?? (row.offeringId ? "Unknown activity" : "General inquiry"),
      activitySlug: offering?.programSlug ?? null,
      offeringId: offering?.offeringId ?? null,
    }
  })
}

type StoredFieldChange = {
  field: string
  kind: "filled" | "cleared" | "changed"
  previous: unknown
  next: unknown
  requiresReview: boolean
  note: string | null
}

/**
 * The fields shown in a synthesized preview, in display order. Only for
 * brand-new `new_program`/`new_offering` candidates, whose `changes` array
 * is empty — there is nothing to diff against, but a reviewer still needs to
 * see what they are approving instead of an empty panel.
 */
const PREVIEW_PAYLOAD_FIELDS = [
  "title",
  "sportName",
  "minAge",
  "maxAge",
  "minGrade",
  "maxGrade",
  "registrationOpenDate",
  "registrationCloseDate",
  "registrationFee",
  "registrationUrl",
] as const

function synthesizePreviewFromPayload(payload: Record<string, unknown>): ReviewCandidate["changes"] {
  return PREVIEW_PAYLOAD_FIELDS.filter((field) => payload[field] != null).map((field) => ({
    field,
    current_value: null,
    proposed_value: String(payload[field]),
    inferred: false,
  }))
}

/**
 * Maps a live `review_candidates` row (see `pendingReviewCandidates` in
 * `@openplay/db`) onto the `ReviewCandidate` shape the `/admin/review` UI
 * renders. The UI type predates the live pipeline and only distinguishes
 * "new_activity" vs "field_update" — `new_program`, `new_offering`, and
 * `new_organization` all read as a brand-new listing to a reviewer, so they
 * collapse to "new_activity" here.
 */
function toReviewCandidate(row: PendingReviewCandidateRow): ReviewCandidate {
  const storedChanges = (row.changes ?? []) as StoredFieldChange[]
  const changes =
    storedChanges.length > 0
      ? storedChanges.map((change) => ({
          field: change.field,
          current_value: change.previous == null ? null : String(change.previous),
          proposed_value: change.next == null ? "empty" : String(change.next),
          inferred: false,
        }))
      : synthesizePreviewFromPayload((row.payload ?? {}) as Record<string, unknown>)

  return {
    id: row.id,
    kind: row.kind === "field_update" ? "field_update" : "new_activity",
    activity_id: row.targetOfferingId,
    activity_title: row.proposedTitle,
    organization_name: row.organizationName ?? row.proposedOrganizationName ?? "Unknown organization",
    source_url: row.sourceUrl ?? "",
    confidence: row.confidence ? Number(row.confidence) : 0,
    discovered_at: toDateString(row.discoveredAt) ?? "",
    changes,
    validation_issues: (row.validationIssues ?? []) as ReviewCandidate["validation_issues"],
    duplicate_assessment: row.duplicateAssessment as ReviewCandidate["duplicate_assessment"],
  }
}

/** The live AI-extraction review queue behind `/admin/review`. */
export async function reviewQueue(): Promise<ReviewCandidate[]> {
  const rows = await pendingReviewCandidates()
  return rows.map(toReviewCandidate)
}

/**
 * "Sep 7–13" — the compact range label used in nav lists and the article
 * header. Spans a month boundary as "Aug 31–Sep 6" per the product spec.
 */
export function weekRangeLabel(weekStart: string, weekEnd: string): string {
  // Dates are plain YYYY-MM-DD strings from Postgres `date` columns; parsing
  // with the UTC-noon trick avoids the timezone-rollback-by-a-day bug that
  // `new Date("2026-09-07")` (midnight UTC) hits west of Greenwich.
  const start = new Date(`${weekStart}T12:00:00`)
  const end = new Date(`${weekEnd}T12:00:00`)
  const startMonth = start.toLocaleDateString("en-US", { month: "short" })
  const endMonth = end.toLocaleDateString("en-US", { month: "short" })
  const startLabel = startMonth === endMonth ? `${startMonth} ${start.getDate()}` : `${startMonth} ${start.getDate()}`
  const endLabel = startMonth === endMonth ? `${end.getDate()}` : `${endMonth} ${end.getDate()}`
  return `${startLabel}\u2013${endLabel}`
}
