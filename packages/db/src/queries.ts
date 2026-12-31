/**
 * Read path for OpenPlay.
 *
 * Search runs in SQL, not in JavaScript. The prototype filtered an in-memory
 * array, which is fine for 28 rows and impossible at directory scale. The
 * shape here is deliberate:
 *
 *   - Hard constraints (sport, season, published, radius) are SQL WHERE
 *     clauses, so Postgres uses the indexes and we never load rows we will
 *     discard.
 *   - Ranking is applied in TypeScript by @openplay/core, because eligibility
 *     and freshness scoring are product policy that must stay testable and
 *     identical everywhere. Encoding that in SQL would bury the rules in a
 *     query string.
 *
 * Distance uses PostGIS `ST_DWithin` on a geography column, so radius filtering
 * is real great-circle math against a GiST index rather than a bounding box.
 */

import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm"
import type { LatLng, Season } from "@openplay/core"
import { db } from "./client"
import {
  adminAuditLog,
  alerts,
  featuredImpressions,
  fieldProvenance,
  handoffEvents,
  organizations,
  pageViews,
  programOfferings,
  programs,
  reports,
  reviewCandidates,
  sources,
  sports,
  submissions,
  weeklyEditions,
  weeklyStories,
  weeklyStoryCandidates,
  type AdminAuditLogRow,
  type NewFeaturedImpression,
  type NewHandoffEvent,
  type NewPageView,
  type ReportRow,
} from "./schema"

/* -------------------------------------------------------------------------- */
/*  Row shape returned to the app                                             */
/* -------------------------------------------------------------------------- */

/**
 * A single offering joined to its program, organization, and sport.
 *
 * Flattened on purpose: the UI renders a card per offering and would otherwise
 * navigate three levels of nesting for every field.
 */
export type OfferingListing = {
  // Offering
  offeringId: string
  season: Season
  seasonYear: number
  registrationOpenDate: string | null
  registrationCloseDate: string | null
  seasonStartDate: string | null
  seasonEndDate: string | null
  datesReviewedAt: Date | null
  registrationUrl: string | null
  registrationFee: number | null
  currency: string
  additionalFees: string | null
  scholarshipAvailable: boolean | null
  capacity: number | null
  waitlistAvailable: boolean | null
  statusOverride: string | null
  tryoutRequired: boolean
  tryoutDetails: string | null
  tryoutDate: string | null
  registrationProvider: string | null
  contactName: string | null
  contactEmail: string | null
  contactUrl: string | null
  createdAt: Date
  updatedAt: Date
  sourceUrl: string | null
  sourceType: string | null
  dateDiscovered: Date | null
  verificationMethod: string | null
  dateLastChecked: Date | null
  offeringVerificationStatus: string
  published: boolean
  campPeriod: string | null
  dayLength: string | null
  dailyStartTime: string | null
  dailyEndTime: string | null
  beforeCare: boolean | null
  afterCare: boolean | null
  extendedCareDetails: string | null
  /** Raw jsonb; the app validates the shape before rendering. */
  sessions: unknown
  pricing: unknown

  // Program
  programFormat: string | null
  campFocus: string | null
  campStay: string | null
  programId: string
  programSlug: string
  title: string
  description: string | null
  programType: string
  gender: string
  minAge: number | null
  maxAge: number | null
  minGrade: number | null
  maxGrade: number | null
  residencyRequirement: string | null
  experienceLevel: string | null
  beginnerFriendly: boolean
  equipmentRequirements: string | null
  practiceSchedule: string | null
  gameSchedule: string | null
  programVerificationStatus: string
  /** "youth" | "adult" | "family" | "all_ages". Offering value overrides the program's. */
  audienceType: string | null

  // Location (offering overrides organization)
  town: string
  state: string
  zip: string | null
  venueName: string | null
  venueAddress: string | null
  lat: number | null
  lng: number | null
  geocodePrecision: string
  /** Miles from the search origin. Null when either side lacks coordinates. */
  distanceMiles: number | null

  // Organization
  organizationId: string
  organizationSlug: string
  organizationName: string
  organizationType: string
  organizationWebsite: string | null
  organizationClaimed: boolean
  organizationVerified: boolean

  // Sport
  sportId: string
  sportSlug: string
  sportName: string
  sportMonogram: string
  sportIconKey: string
  sportTone: string
  sportPrimarySeasons: Season[] | null
  sportBlurb: string | null
}

/**
 * Column selection shared by every listing query.
 *
 * `COALESCE` implements the offering-overrides-organization rule for location:
 * a specific offering can meet somewhere other than the org's home venue, and
 * when it does not, it inherits.
 */
const listingColumns = {
  offeringId: programOfferings.id,
  season: programOfferings.season,
  seasonYear: programOfferings.seasonYear,
  registrationOpenDate: programOfferings.registrationOpenDate,
  registrationCloseDate: programOfferings.registrationCloseDate,
  seasonStartDate: programOfferings.seasonStartDate,
  seasonEndDate: programOfferings.seasonEndDate,
  datesReviewedAt: programOfferings.datesReviewedAt,
  registrationUrl: programOfferings.registrationUrl,
  registrationFee: programOfferings.registrationFee,
  currency: programOfferings.currency,
  additionalFees: programOfferings.additionalFees,
  scholarshipAvailable: programOfferings.scholarshipAvailable,
  capacity: programOfferings.capacity,
  waitlistAvailable: programOfferings.waitlistAvailable,
  statusOverride: programOfferings.statusOverride,
  tryoutRequired: programOfferings.tryoutRequired,
  tryoutDetails: programOfferings.tryoutDetails,
  tryoutDate: programOfferings.tryoutDate,
  registrationProvider: programOfferings.registrationProvider,
  contactName: programOfferings.contactName,
  contactEmail: programOfferings.contactEmail,
  contactUrl: programOfferings.contactUrl,
  createdAt: programOfferings.createdAt,
  updatedAt: programOfferings.updatedAt,
  sourceUrl: programOfferings.sourceUrl,
  sourceType: programOfferings.sourceType,
  dateDiscovered: programOfferings.dateDiscovered,
  verificationMethod: programOfferings.verificationMethod,
  dateLastChecked: programOfferings.dateLastChecked,
  offeringVerificationStatus: programOfferings.verificationStatus,
  published: programOfferings.published,
  campPeriod: programOfferings.campPeriod,
  dayLength: programOfferings.dayLength,
  dailyStartTime: programOfferings.dailyStartTime,
  dailyEndTime: programOfferings.dailyEndTime,
  beforeCare: programOfferings.beforeCare,
  afterCare: programOfferings.afterCare,
  extendedCareDetails: programOfferings.extendedCareDetails,
  sessions: programOfferings.sessions,
  pricing: programOfferings.pricing,

  programFormat: programs.programFormat,
  campFocus: programs.campFocus,
  campStay: programs.campStay,
  programId: programs.id,
  programSlug: programs.slug,
  title: programs.title,
  description: programs.description,
  programType: programs.programType,
  gender: programs.gender,
  minAge: programs.minAge,
  maxAge: programs.maxAge,
  minGrade: programs.minGrade,
  maxGrade: programs.maxGrade,
  residencyRequirement: programs.residencyRequirement,
  experienceLevel: programs.experienceLevel,
  beginnerFriendly: programs.beginnerFriendly,
  equipmentRequirements: programs.equipmentRequirements,
  practiceSchedule: programs.practiceSchedule,
  gameSchedule: programs.gameSchedule,
  programVerificationStatus: programs.verificationStatus,
  // Offering-level audience overrides the program's when a specific dated
  // offering targets a different crowd (e.g. a normally-youth program running
  // an adult clinic one season).
  audienceType: sql<string | null>`coalesce(${programOfferings.audienceType}, ${programs.audienceType})`.as(
    "audience_type",
  ),

  town: sql<string>`coalesce(${programOfferings.town}, ${organizations.town})`.as("town"),
  state: sql<string>`coalesce(${programOfferings.state}, ${organizations.state})`.as("state"),
  zip: sql<string | null>`coalesce(${programOfferings.zip}, ${organizations.zip})`.as("zip"),
  venueName: sql<string | null>`coalesce(${programOfferings.venueName}, ${organizations.venueName})`.as("venue_name"),
  venueAddress: sql<string | null>`coalesce(${programOfferings.venueAddress}, ${organizations.venueAddress})`.as("venue_address"),
  lat: sql<number | null>`st_y(coalesce(${programOfferings.location}, ${organizations.location})::geometry)`.as("lat"),
  lng: sql<number | null>`st_x(coalesce(${programOfferings.location}, ${organizations.location})::geometry)`.as("lng"),
  geocodePrecision: sql<string>`
    case
      when ${programOfferings.location} is not null then ${programOfferings.geocodePrecision}
      else ${organizations.geocodePrecision}
    end
  `.as("geocode_precision"),

  organizationId: organizations.id,
  organizationSlug: organizations.slug,
  organizationName: organizations.name,
  organizationType: organizations.organizationType,
  organizationWebsite: organizations.websiteUrl,
  organizationClaimed: organizations.claimed,
  organizationVerified: organizations.verified,

  sportId: sports.id,
  sportSlug: sports.slug,
  sportName: sports.name,
  sportMonogram: sports.monogram,
  sportIconKey: sports.iconKey,
  sportTone: sports.tone,
  sportPrimarySeasons: sports.primarySeasons,
  sportBlurb: sports.blurb,
}

/** Distance in miles from an origin to the effective location. */
function distanceExpression(origin: LatLng) {
  return sql<number | null>`
    st_distance(
      coalesce(${programOfferings.location}, ${organizations.location}),
      st_setsrid(st_makepoint(${origin.lng}, ${origin.lat}), 4326)::geography
    ) / 1609.344
  `
}

const baseJoin = () =>
  db
    .select(listingColumns)
    .from(programOfferings)
    .innerJoin(programs, eq(programOfferings.programId, programs.id))
    .innerJoin(organizations, eq(programs.organizationId, organizations.id))
    .innerJoin(sports, eq(programs.sportId, sports.id))

/* -------------------------------------------------------------------------- */
/*  Search                                                                    */
/* -------------------------------------------------------------------------- */

export type OfferingSearchInput = {
  /**
   * Free-text keyword, matched with ILIKE against program title/description,
   * organization name, and sport name. Not full-text search — no tsvector
   * column exists yet — so it is a plain substring match. Fine at directory
   * scale today; revisit with a GIN-indexed tsvector if this becomes a
   * bottleneck or ranking-by-relevance is needed.
   */
  query?: string | null
  sportSlugs?: string[]
  season?: Season | null
  seasonYear?: number | null
  towns?: string[]
  gender?: string | null
  programTypes?: string[]
  /** "youth" | "adult" | "family" | "all_ages". Matches the offering's, falling back to the program's. */
  audienceTypes?: string[]
  /** Radius filter. Ignored unless `origin` is set. */
  origin?: LatLng | null
  radiusMiles?: number | null
  tryoutRequired?: boolean | null
  freeOnly?: boolean
  maxFee?: number | null
  /** e.g. ["camp"]. */
  programFormats?: string[]
  campFocuses?: string[]
  campStays?: string[]
  /** "summer" also matches camps with no period whose season is summer. */
  campPeriods?: string[]
  dayLengths?: string[]
  /**
   * Run-date window (ISO dates). Offerings overlapping it match; offerings with
   * no start date are kept so the UI can show them as "dates not posted".
   */
  runsFrom?: string | null
  runsTo?: string | null
  /** Include unpublished rows. Admin surfaces only. */
  includeUnpublished?: boolean
  limit?: number
  offset?: number
}

/**
 * Hard-constraint search.
 *
 * Eligibility is intentionally NOT filtered here. A child one year outside a
 * stated range is usually still welcome, and silently hiding those programs is
 * worse than showing them with a caveat — so age/grade are scored by
 * @openplay/core after the fetch, not excluded in SQL.
 */
export async function searchOfferings(
  input: OfferingSearchInput = {},
): Promise<OfferingListing[]> {
  const conditions: SQL[] = []

  if (!input.includeUnpublished) {
    conditions.push(eq(programOfferings.published, true))
    conditions.push(eq(programs.active, true))
  }

  const keyword = input.query?.trim()
  if (keyword) {
    // Escape %, _, and \ so a title containing them can't widen the match
    // (ILIKE treats those as wildcards, not literal characters).
    const escaped = keyword.replace(/[\\%_]/g, "\\$&")
    const pattern = `%${escaped}%`
    const keywordCondition = or(
      sql`${programs.title} ilike ${pattern}`,
      sql`${programs.description} ilike ${pattern}`,
      sql`${organizations.name} ilike ${pattern}`,
      sql`${sports.name} ilike ${pattern}`,
    )
    if (keywordCondition) conditions.push(keywordCondition)
  }

  if (input.sportSlugs?.length) {
    conditions.push(inArray(sports.slug, input.sportSlugs))
  }

  if (input.season) {
    conditions.push(eq(programOfferings.season, input.season))
  }

  if (input.seasonYear) {
    conditions.push(eq(programOfferings.seasonYear, input.seasonYear))
  }

  if (input.towns?.length) {
    // See the audienceTypes filter below for why this is `inArray` and not
    // a raw `= any($1)` — the latter mis-serializes a single-element array.
    conditions.push(inArray(sql`coalesce(${programOfferings.town}, ${organizations.town})`, input.towns))
  }

  // "coed" and "any" programs are open to everyone, so a gender filter must
  // include them rather than matching only the exact value.
  if (input.gender && input.gender !== "any") {
    const genderCondition = or(
      eq(programs.gender, input.gender),
      inArray(programs.gender, ["coed", "any"]),
    )
    if (genderCondition) conditions.push(genderCondition)
  }

  if (input.programTypes?.length) {
    conditions.push(inArray(programs.programType, input.programTypes))
  }

  if (input.audienceTypes?.length) {
    // `inArray`, not a raw `= any($1)`: node-postgres serializes a single-
    // element JS array as a bare scalar rather than a Postgres array
    // literal, which `any()` then fails to parse. `inArray` sidesteps that
    // by emitting one placeholder per value instead of one array parameter.
    conditions.push(
      inArray(
        sql`coalesce(${programOfferings.audienceType}, ${programs.audienceType})`,
        input.audienceTypes,
      ),
    )
  }

  if (input.tryoutRequired !== null && input.tryoutRequired !== undefined) {
    conditions.push(eq(programOfferings.tryoutRequired, input.tryoutRequired))
  }

  if (input.freeOnly) {
    conditions.push(eq(programOfferings.registrationFee, 0))
  } else if (input.maxFee !== null && input.maxFee !== undefined) {
    // Unknown fees are kept: excluding them would hide programs for having
    // incomplete data, which penalizes the org rather than informing the parent.
    const feeCondition = or(
      lte(programOfferings.registrationFee, input.maxFee),
      sql`${programOfferings.registrationFee} is null`,
    )
    if (feeCondition) conditions.push(feeCondition)
  }

  if (input.programFormats?.length) {
    conditions.push(inArray(programs.programFormat, input.programFormats))
  }
  if (input.campFocuses?.length) {
    conditions.push(inArray(programs.campFocus, input.campFocuses))
  }
  if (input.campStays?.length) {
    conditions.push(inArray(programs.campStay, input.campStays))
  }
  if (input.campPeriods?.length) {
    const periodCondition = input.campPeriods.includes("summer")
      ? or(
          inArray(programOfferings.campPeriod, input.campPeriods),
          and(sql`${programOfferings.campPeriod} is null`, eq(programOfferings.season, "summer")),
        )
      : inArray(programOfferings.campPeriod, input.campPeriods)
    if (periodCondition) conditions.push(periodCondition)
  }
  if (input.dayLengths?.length) {
    conditions.push(inArray(programOfferings.dayLength, input.dayLengths))
  }

  // Undated offerings are kept (same "don't penalize incomplete data" rule as
  // maxFee and radius); the web layer groups them under "dates not posted".
  if (input.runsFrom || input.runsTo) {
    const overlap: SQL[] = []
    if (input.runsTo) overlap.push(sql`${programOfferings.seasonStartDate} <= ${input.runsTo}`)
    if (input.runsFrom) {
      overlap.push(
        sql`coalesce(${programOfferings.seasonEndDate}, ${programOfferings.seasonStartDate}) >= ${input.runsFrom}`,
      )
    }
    const windowCondition = or(and(...overlap), sql`${programOfferings.seasonStartDate} is null`)
    if (windowCondition) conditions.push(windowCondition)
  }

  // Radius: ST_DWithin is index-backed, unlike filtering on ST_Distance.
  //
  // Ungeocoded rows (no offering *or* org location — still true for a
  // meaningful share of listings) are kept rather than dropped: ST_DWithin
  // against a null geography is null, which WHERE treats as false, so
  // without the explicit "is null" branch every sport whose organizations
  // haven't been geocoded yet would silently return zero radius results
  // regardless of how generous the radius is. Same "don't penalize a
  // program for incomplete data" rule the maxFee filter below already
  // follows; the null distance already sorts last, not first, so these
  // rows don't crowd out closer, geocoded matches.
  if (input.origin && input.radiusMiles) {
    const radiusCondition = or(
      sql`st_dwithin(
        coalesce(${programOfferings.location}, ${organizations.location}),
        st_setsrid(st_makepoint(${input.origin.lng}, ${input.origin.lat}), 4326)::geography,
        ${input.radiusMiles * 1609.344}
      )`,
      sql`coalesce(${programOfferings.location}, ${organizations.location}) is null`,
    )
    if (radiusCondition) conditions.push(radiusCondition)
  }

  const origin = input.origin
  const query = origin
    ? db
        .select({ ...listingColumns, distanceMiles: distanceExpression(origin).as("distance_miles") })
        .from(programOfferings)
        .innerJoin(programs, eq(programOfferings.programId, programs.id))
        .innerJoin(organizations, eq(programs.organizationId, organizations.id))
        .innerJoin(sports, eq(programs.sportId, sports.id))
    : baseJoin()

  const rows = await query
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(programOfferings.registrationCloseDate))
    .limit(input.limit ?? 200)
    .offset(input.offset ?? 0)

  return rows.map(normalizeListing)
}

/** Coerce driver output into the declared listing shape. */
function normalizeListing(row: Record<string, unknown>): OfferingListing {
  const distance = row.distanceMiles
  return {
    ...(row as unknown as OfferingListing),
    lat: row.lat === null ? null : Number(row.lat),
    lng: row.lng === null ? null : Number(row.lng),
    distanceMiles:
      distance === null || distance === undefined ? null : Number(distance),
  }
}

/* -------------------------------------------------------------------------- */
/*  Single-record reads                                                       */
/* -------------------------------------------------------------------------- */

export async function offeringById(id: string): Promise<OfferingListing | null> {
  const rows = await baseJoin().where(eq(programOfferings.id, id)).limit(1)
  return rows[0] ? normalizeListing(rows[0]) : null
}

/**
 * Batched sibling of `offeringById` — one query for many ids, so callers that
 * need to enrich a list (e.g. the admin report queue attaching activity titles)
 * avoid an N+1. Ids not found are simply absent from the result.
 */
export async function offeringsByIds(ids: string[]): Promise<OfferingListing[]> {
  if (ids.length === 0) return []
  const rows = await baseJoin().where(inArray(programOfferings.id, ids))
  return rows.map(normalizeListing)
}

/**
 * All offerings for a program slug, newest season first.
 *
 * This is the program detail page: one durable program, its season history, and
 * whichever offering is currently actionable.
 */
export async function offeringsByProgramSlug(slug: string): Promise<OfferingListing[]> {
  const rows = await baseJoin()
  .where(eq(programs.slug, slug))
  .orderBy(sql`${programOfferings.seasonYear} desc`)
  return rows.map(normalizeListing)
  }

  /**
  * Every program slug with at least one published offering.
  *
  * Feeds `generateStaticParams` on the activity detail page, so the build
  * pre-renders real, live programs instead of a fixed prototype slug list.
  */
  export async function programSlugsForStaticParams(): Promise<string[]> {
  const rows = await db
  .selectDistinct({ slug: programs.slug })
  .from(programOfferings)
  .innerJoin(programs, eq(programOfferings.programId, programs.id))
  .where(eq(programOfferings.published, true))
  return rows.map((r) => r.slug)
  }

export async function offeringsByOrganizationSlug(slug: string) {
  const rows = await baseJoin().where(
    and(
      or(eq(organizations.slug, slug), eq(organizations.id, slug)),
      eq(programOfferings.published, true),
    ),
  )
  return rows.map(normalizeListing)
}

export async function offeringsBySportSlug(slug: string) {
  const rows = await baseJoin().where(
    and(or(eq(sports.slug, slug), eq(sports.id, slug)), eq(programOfferings.published, true)),
  )
  return rows.map(normalizeListing)
  }

  /**
   * Every published offering under the exact join and predicate
   * `offeringsBySportSlug` uses, minus the sport filter. Grouping this by sport
   * reproduces each sport page's set, so displayed counts can't drift from it.
   */
  export async function publishedOfferingsForCounts() {
  const rows = await baseJoin().where(eq(programOfferings.published, true))
  return rows.map(normalizeListing)
  }
  
  export async function listSports() {
  return db.select().from(sports).orderBy(asc(sports.name))
}

export async function listOrganizations() {
  return db.select().from(organizations).orderBy(asc(organizations.name))
}

export async function organizationBySlug(slug: string) {
  const rows = await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1)
  return rows[0] ?? null
}

/**
 * Resolve an organization by either its id or its slug.
 *
 * Both are unique, so a single query with an OR avoids a second round trip and
 * lets id-based and slug-based URLs coexist.
 */
export async function organizationByIdOrSlug(idOrSlug: string) {
  const rows = await db
    .select()
    .from(organizations)
    .where(or(eq(organizations.id, idOrSlug), eq(organizations.slug, idOrSlug)))
    .limit(1)
  return rows[0] ?? null
}

/** Distinct towns that actually have published offerings. */
export async function listTowns(): Promise<string[]> {
  const rows = await db
    .selectDistinct({
      town: sql<string>`coalesce(${programOfferings.town}, ${organizations.town})`.as("town"),
    })
    .from(programOfferings)
    .innerJoin(programs, eq(programOfferings.programId, programs.id))
    .innerJoin(organizations, eq(programs.organizationId, organizations.id))
    .where(eq(programOfferings.published, true))
    .orderBy(sql`town asc`)
  return rows.map((r) => r.town).filter(Boolean)
}

/* -------------------------------------------------------------------------- */
/*  Home page collections                                                     */
/* -------------------------------------------------------------------------- */

/** Offerings whose registration closes within `days`. Drives the urgency rail. */
export async function closingSoonOfferings(days = 14, limit = 8) {
  const rows = await baseJoin()
    .where(
      and(
        eq(programOfferings.published, true),
        isNotNull(programOfferings.registrationCloseDate),
        gte(programOfferings.registrationCloseDate, sql`current_date`),
        lte(programOfferings.registrationCloseDate, sql`current_date + ${days} * interval '1 day'`),
      ),
    )
    .orderBy(asc(programOfferings.registrationCloseDate))
    .limit(limit)
  return rows.map(normalizeListing)
}

/** Offerings that opened within `days`. */
export async function recentlyOpenedOfferings(days = 14, limit = 8) {
  const rows = await baseJoin()
    .where(
      and(
        eq(programOfferings.published, true),
        isNotNull(programOfferings.registrationOpenDate),
        gte(programOfferings.registrationOpenDate, sql`current_date - ${days} * interval '1 day'`),
        lte(programOfferings.registrationOpenDate, sql`current_date`),
      ),
    )
    .orderBy(sql`${programOfferings.registrationOpenDate} desc`)
    .limit(limit)
  return rows.map(normalizeListing)
}

/** Per-season totals and how many are open right now. */
export async function seasonCounts(): Promise<
  Array<{ season: string; seasonYear: number; total: number; openNow: number }>
> {
  const rows = await db
    .select({
      season: programOfferings.season,
      seasonYear: programOfferings.seasonYear,
      total: sql<number>`count(*)::int`,
      openNow: sql<number>`count(*) filter (
        where ${programOfferings.registrationOpenDate} <= current_date
          and (${programOfferings.registrationCloseDate} is null
               or ${programOfferings.registrationCloseDate} >= current_date)
      )::int`,
    })
    .from(programOfferings)
    .innerJoin(programs, eq(programOfferings.programId, programs.id))
    .where(
      and(
        eq(programOfferings.published, true),
        eq(programs.active, true),
        // Season-less offerings (year-round drop-ins, rolling enrollment)
        // have nothing meaningful to group into a season bucket here.
        isNotNull(programOfferings.season),
        isNotNull(programOfferings.seasonYear),
      ),
    )
    .groupBy(programOfferings.season, programOfferings.seasonYear)
  return rows as Array<{ season: string; seasonYear: number; total: number; openNow: number }>
}

/** Per-sport counts for the browse grid. */
export async function sportCounts() {
  return db
    .select({
      sportId: sports.id,
      slug: sports.slug,
      name: sports.name,
      monogram: sports.monogram,
      iconKey: sports.iconKey,
      tone: sports.tone,
      total: sql<number>`count(${programOfferings.id})::int`,
      openNow: sql<number>`count(${programOfferings.id}) filter (
        where ${programOfferings.registrationOpenDate} <= current_date
          and (${programOfferings.registrationCloseDate} is null
               or ${programOfferings.registrationCloseDate} >= current_date)
      )::int`,
    })
    .from(sports)
    .leftJoin(programs, eq(programs.sportId, sports.id))
    .leftJoin(
      programOfferings,
      and(eq(programOfferings.programId, programs.id), eq(programOfferings.published, true)),
    )
    .groupBy(sports.id, sports.slug, sports.name, sports.monogram, sports.iconKey, sports.tone)
    .orderBy(sql`count(${programOfferings.id}) desc, ${sports.name} asc`)
}

/** Per-organization counts for the organization index. */
export async function organizationCounts() {
  return db
    .select({
      organizationId: organizations.id,
      slug: organizations.slug,
      name: organizations.name,
      organizationType: organizations.organizationType,
      town: organizations.town,
      state: organizations.state,
      verified: organizations.verified,
      claimed: organizations.claimed,
      total: sql<number>`count(${programOfferings.id})::int`,
      openNow: sql<number>`count(${programOfferings.id}) filter (
        where ${programOfferings.registrationOpenDate} <= current_date
          and (${programOfferings.registrationCloseDate} is null
               or ${programOfferings.registrationCloseDate} >= current_date)
      )::int`,
    })
    .from(organizations)
    .leftJoin(programs, eq(programs.organizationId, organizations.id))
    .leftJoin(
      programOfferings,
      and(eq(programOfferings.programId, programs.id), eq(programOfferings.published, true)),
    )
    .groupBy(
      organizations.id,
      organizations.slug,
      organizations.name,
      organizations.organizationType,
      organizations.town,
      organizations.state,
      organizations.verified,
      organizations.claimed,
    )
    .orderBy(sql`count(${programOfferings.id}) desc`)
}

/* -------------------------------------------------------------------------- */
/*  Trust and provenance                                                      */
/* -------------------------------------------------------------------------- */

/** Live provenance rows for one entity, for the "where did this come from" UI. */
export async function provenanceFor(entityType: string, entityId: string) {
  return db
    .select()
    .from(fieldProvenance)
    .where(
      and(
        eq(fieldProvenance.entityType, entityType),
        eq(fieldProvenance.entityId, entityId),
        sql`${fieldProvenance.supersededAt} is null`,
      ),
    )
    .orderBy(asc(fieldProvenance.field))
}

/* -------------------------------------------------------------------------- */
/*  Admin                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * A pending candidate joined to the organization name and source URL a human
 * reviewer needs to make a decision — the raw `review_candidates` row alone
 * has neither (it only has `sourceId`, and `proposedOrganizationName` is only
 * set for `new_organization` candidates). Left joins because a candidate can
 * exist with a null `sourceId` (e.g. a community submission converted
 * directly) or point at a source whose organization link hasn't resolved yet.
 */
export type PendingReviewCandidateRow = Awaited<ReturnType<typeof pendingReviewCandidates>>[number]

export async function pendingReviewCandidates() {
  return db
    .select({
      id: reviewCandidates.id,
      kind: reviewCandidates.kind,
      sourceId: reviewCandidates.sourceId,
      targetProgramId: reviewCandidates.targetProgramId,
      targetOfferingId: reviewCandidates.targetOfferingId,
      proposedTitle: reviewCandidates.proposedTitle,
      proposedOrganizationName: reviewCandidates.proposedOrganizationName,
      payload: reviewCandidates.payload,
      changes: reviewCandidates.changes,
      validationIssues: reviewCandidates.validationIssues,
      confidence: reviewCandidates.confidence,
      duplicateAssessment: reviewCandidates.duplicateAssessment,
      discoveredAt: reviewCandidates.discoveredAt,
      sourceUrl: sources.url,
      organizationName: organizations.name,
    })
    .from(reviewCandidates)
    .leftJoin(sources, eq(sources.id, reviewCandidates.sourceId))
    .leftJoin(organizations, eq(organizations.id, sources.organizationId))
    .where(eq(reviewCandidates.status, "pending"))
    .orderBy(desc(reviewCandidates.discoveredAt))
}

/**
 * The "This Week" candidate shortlist, highest-scored first — backs
 * `/admin/weekly-candidates`. Populated by `scan-weekly-story-candidates.ts`,
 * consumed (turned into real stories) by `draft-weekly-story.ts`.
 */
export async function pendingWeeklyStoryCandidates(limit = 50) {
  return db
    .select()
    .from(weeklyStoryCandidates)
    .where(eq(weeklyStoryCandidates.status, "pending"))
    .orderBy(desc(weeklyStoryCandidates.score), asc(weeklyStoryCandidates.discoveredAt))
    .limit(limit)
}

export async function weeklyStoryCandidateById(id: string) {
  const [row] = await db
    .select()
    .from(weeklyStoryCandidates)
    .where(eq(weeklyStoryCandidates.id, id))
    .limit(1)
  return row ?? null
}

/** Count for the admin dashboard's work-queue card. */
export async function pendingWeeklyStoryCandidateCount(): Promise<number> {
  const [row] = await db
    .select({ pending: sql<number>`count(*)::int` })
    .from(weeklyStoryCandidates)
    .where(eq(weeklyStoryCandidates.status, "pending"))
  return row?.pending ?? 0
}

export async function openReports(limit = 50) {
  return db
    .select()
    .from(reports)
    .where(inArray(reports.status, ["new", "investigating"]))
    .orderBy(asc(reports.reportedAt))
    .limit(limit)
}

export type ReportStatus = "new" | "investigating" | "resolved" | "dismissed"

/**
 * Every report for the admin console, open ones first (oldest open at the top
 * so nothing rots), then closed ones (most recently closed first). One query
 * with a computed sort key rather than two round trips — the queue re-reads on
 * every status change.
 */
export async function listReports(limit = 200): Promise<ReportRow[]> {
  return db
    .select()
    .from(reports)
    .orderBy(
      // Open (new/investigating) sorts ahead of closed (resolved/dismissed).
      sql`case when ${reports.status} in ('new', 'investigating') then 0 else 1 end`,
      // Within open: oldest first. Within closed: most recent activity first.
      sql`case
        when ${reports.status} in ('new', 'investigating') then ${reports.reportedAt}
        else null
      end asc nulls last`,
      desc(sql`coalesce(${reports.resolvedAt}, ${reports.reportedAt})`),
    )
    .limit(limit)
}

/**
 * Moves a report between states. Closing (`resolved`/`dismissed`) stamps
 * `resolvedAt`; reopening (`new`/`investigating`) clears it and any note, so a
 * reopened report doesn't keep a stale resolution timestamp. Returns the
 * updated row (or null if the id doesn't exist).
 */
export async function setReportStatus(
  id: string,
  status: ReportStatus,
  note?: string | null,
): Promise<ReportRow | null> {
  const closing = status === "resolved" || status === "dismissed"
  const [row] = await db
    .update(reports)
    .set({
      status,
      resolvedAt: closing ? new Date() : null,
      resolutionNote: closing ? (note ?? null) : null,
    })
    .where(eq(reports.id, id))
    .returning()
  return row ?? null
}

/* -------------------------------------------------------------------------- */
/*  Admin audit log + activity editor (write path)                            */
/* -------------------------------------------------------------------------- */

function newAuditLogId(): string {
  return `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
}

export type AuditChange = Record<string, { before: unknown; after: unknown }>

/** Records one admin write. Call this from the same action that performs the write, never on its own. */
export async function insertAuditLogEntry(input: {
  entityType: string
  entityId: string
  changes: AuditChange
  reportId?: string | null
  actor?: string
}) {
  const [row] = await db
    .insert(adminAuditLog)
    .values({
      id: newAuditLogId(),
      entityType: input.entityType,
      entityId: input.entityId,
      actor: input.actor ?? "Admin",
      changes: input.changes,
      reportId: input.reportId ?? null,
    })
    .returning()
  return row
}

/** Audit history for one entity, most recent first — the "Recent changes" panel on the admin detail page. */
export async function auditLogForEntity(entityType: string, entityId: string, limit = 20): Promise<AdminAuditLogRow[]> {
  return db
    .select()
    .from(adminAuditLog)
    .where(and(eq(adminAuditLog.entityType, entityType), eq(adminAuditLog.entityId, entityId)))
    .orderBy(desc(adminAuditLog.createdAt))
    .limit(limit)
}

/** Patch shape for the activity editor's save action, split by which table each field actually lives on. */
export type OfferingFieldPatch = {
  program?: Partial<
    Pick<
      typeof programs.$inferInsert,
      | "title"
      | "description"
      | "minGrade"
      | "maxGrade"
      | "beginnerFriendly"
      | "programFormat"
      | "campFocus"
      | "campStay"
    >
  >
  offering?: Partial<
    Pick<
      typeof programOfferings.$inferInsert,
      | "campPeriod"
      | "dayLength"
      | "dailyStartTime"
      | "dailyEndTime"
      | "beforeCare"
      | "afterCare"
      | "extendedCareDetails"
      | "registrationOpenDate"
      | "registrationCloseDate"
      | "seasonStartDate"
      | "seasonEndDate"
      | "datesReviewedAt"
      | "registrationFee"
      | "registrationUrl"
      | "statusOverride"
      | "verificationStatus"
      | "published"
    >
  >
}

/**
 * Applies the activity editor's save to both tables the listing spans:
 * `programs` (durable identity — title, description, grade range, beginner
 * flag) and `program_offerings` (the dated instance — registration window,
 * fee, link, status override, verification, published). A single offering
 * edit legitimately touches both, so this takes one `programId` +
 * `offeringId` pair and only writes the half of the patch that's present.
 *
 * Returns the updated offering (joined), or null if the offering id doesn't
 * exist — the caller (the save action) is responsible for the audit log
 * entry, since only it knows the before-state to diff against.
 */
export async function updateOfferingFields(
  offeringId: string,
  programId: string,
  patch: OfferingFieldPatch,
): Promise<OfferingListing | null> {
  if (patch.program && Object.keys(patch.program).length > 0) {
    await db
      .update(programs)
      .set({ ...patch.program, updatedAt: new Date() })
      .where(eq(programs.id, programId))
  }
  if (patch.offering && Object.keys(patch.offering).length > 0) {
    await db
      .update(programOfferings)
      .set({ ...patch.offering, updatedAt: new Date() })
      .where(eq(programOfferings.id, offeringId))
  }
  return offeringById(offeringId)
}

export async function pendingSubmissions(limit = 50) {
  return db
    .select()
    .from(submissions)
    .where(eq(submissions.status, "pending"))
    .orderBy(asc(submissions.submittedAt))
    .limit(limit)
}

/**
 * Counters for the admin dashboard.
 *
 * One round trip with conditional aggregates rather than six queries — this
 * renders on every admin page load.
 */
export async function adminCounts(stalenessDays = 30) {
  const rows = await db
    .select({
      publishedOfferings: sql<number>`count(*) filter (where ${programOfferings.published})::int`,
      unverified: sql<number>`count(*) filter (
        where ${programOfferings.verificationStatus} in ('unverified', 'ai_extracted', 'community_submitted')
      )::int`,
      missingDates: sql<number>`count(*) filter (
        where ${programOfferings.registrationOpenDate} is null
          and ${programOfferings.registrationCloseDate} is null
      )::int`,
      closingSoon: sql<number>`count(*) filter (
        where ${programOfferings.registrationCloseDate} between current_date and current_date + interval '14 days'
      )::int`,
      stale: sql<number>`count(*) filter (
        where ${programOfferings.dateLastChecked} is null
          or ${programOfferings.dateLastChecked} < now() - ${stalenessDays} * interval '1 day'
      )::int`,
    })
    .from(programOfferings)

  const [reviewRow] = await db
    .select({ pending: sql<number>`count(*)::int` })
    .from(reviewCandidates)
    .where(eq(reviewCandidates.status, "pending"))

  const [reportRow] = await db
    .select({ open: sql<number>`count(*)::int` })
    .from(reports)
    .where(inArray(reports.status, ["new", "investigating"]))

  return {
    ...(rows[0] ?? {
      publishedOfferings: 0,
      unverified: 0,
      missingDates: 0,
      closingSoon: 0,
      stale: 0,
    }),
    pendingReview: reviewRow?.pending ?? 0,
    openReports: reportRow?.open ?? 0,
  }
}

/* -------------------------------------------------------------------------- */
/*  Community submissions (write path)                                       */
/* -------------------------------------------------------------------------- */

/**
 * Prefixed random id, matching the seeded/ingest convention (`off_`, `prog_`,
 * `rc_`, …) so a submission row is legible in the same admin surfaces.
 */
function newSubmissionId(): string {
  return `sub_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
}

export type NewSubmissionInput = {
  organizationName: string
  sportName?: string | null
  programName: string
  eligibility?: string | null
  registrationDates?: string | null
  registrationUrl?: string | null
  sourceUrl: string
  comments?: string | null
  submitterEmail: string
}

/**
 * Records a community submission as `status: "pending"`.
 *
 * This is the public `/submit` form's write path. It never touches
 * `programs`/`program_offerings` directly — a submission only becomes a
 * listing once a reviewer accepts it, matching PRD 23 (community submissions
 * never publish directly).
 */
export async function createSubmission(input: NewSubmissionInput) {
  const [row] = await db
    .insert(submissions)
    .values({
      id: newSubmissionId(),
      organizationName: input.organizationName,
      sportName: input.sportName ?? null,
      programName: input.programName,
      eligibility: input.eligibility ?? null,
      registrationDates: input.registrationDates ?? null,
      registrationUrl: input.registrationUrl ?? null,
      sourceUrl: input.sourceUrl,
      comments: input.comments ?? null,
      submitterEmail: input.submitterEmail,
      status: "pending",
    })
    .returning()
  return row
}

/**
 * Submissions from one address since a cutoff, newest first. Lets the public
 * `/submit` action recognize a replayed request instead of saving it twice.
 */
export async function recentSubmissionsByEmail(email: string, since: Date) {
  return db
    .select({ id: submissions.id, comments: submissions.comments })
    .from(submissions)
    .where(and(eq(submissions.submitterEmail, email.trim()), gte(submissions.submittedAt, since)))
    .orderBy(desc(submissions.submittedAt))
    .limit(50)
}

/** Pending submissions (newest first) plus the most recently decided ones, for `/admin/submissions`. */
export async function adminSubmissions(decidedLimit = 15) {
  const [pending, decided] = await Promise.all([
    db
      .select()
      .from(submissions)
      .where(eq(submissions.status, "pending"))
      .orderBy(desc(submissions.submittedAt)),
    db
      .select()
      .from(submissions)
      .where(sql`${submissions.status} <> 'pending'`)
      .orderBy(desc(sql`coalesce(${submissions.reviewedAt}, ${submissions.submittedAt})`))
      .limit(decidedLimit),
  ])
  return { pending, decided }
}

export async function pendingSubmissionCount() {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(submissions)
    .where(eq(submissions.status, "pending"))
  return row?.count ?? 0
}

export async function submissionById(id: string) {
  const [row] = await db.select().from(submissions).where(eq(submissions.id, id)).limit(1)
  return row ?? null
}

/**
 * Records the reviewer's decision. Guarded on `status = 'pending'` so a
 * double-click or two admins acting at once can't decide the same row twice.
 */
export async function recordSubmissionDecision(
  id: string,
  decision: { status: "approved" | "rejected"; reviewedBy: string; reviewCandidateId?: string | null },
) {
  const [row] = await db
    .update(submissions)
    .set({
      status: decision.status,
      reviewedAt: new Date(),
      reviewedBy: decision.reviewedBy,
      reviewCandidateId: decision.reviewCandidateId ?? null,
    })
    .where(and(eq(submissions.id, id), eq(submissions.status, "pending")))
    .returning()
  return row ?? null
}

/** Every sport/activity, alphabetical, for admin pickers. */
export async function allSports() {
  return db.select({ id: sports.id, slug: sports.slug, name: sports.name }).from(sports).orderBy(asc(sports.name))
}

/* -------------------------------------------------------------------------- */
/*  Contact / listing reports (write path)                                    */
/* -------------------------------------------------------------------------- */

function newReportId(): string {
  return `rep_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
}

export type NewReportInput = {
  category: string
  details: string
  reporterEmail?: string | null
  /** Set when the report is filed from an activity page; omitted for the general /contact form. */
  programId?: string | null
  offeringId?: string | null
  field?: string | null
  /**
   * Generic pointer for report targets `programId`/`offeringId` can't
   * express — e.g. an organization-level claim/update request. Set both or
   * neither.
   */
  entityType?: string | null
  entityId?: string | null
}

/**
 * Records a report as `status: "new"`.
 *
 * Backs both the general `/contact` form (no programId/offeringId — category
 * "general_inquiry") and any future per-listing "report an issue" action, so
 * the admin console has one queue instead of two.
 */
export async function createReport(input: NewReportInput) {
  const [row] = await db
    .insert(reports)
    .values({
      id: newReportId(),
      programId: input.programId ?? null,
      offeringId: input.offeringId ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      category: input.category,
      field: input.field ?? null,
      details: input.details,
      reporterEmail: input.reporterEmail?.trim().toLowerCase() ?? null,
      status: "new",
    })
    .returning()
  return row
}

/**
 * Reports one address filed in a category since a cutoff, newest first. Backs
 * rate limiting and duplicate protection for public intake forms that write to
 * the shared `reports` queue.
 */
export async function recentReportsByEmail(category: string, email: string, since: Date) {
  return db
    .select({ id: reports.id, details: reports.details, reportedAt: reports.reportedAt })
    .from(reports)
    .where(
      and(
        eq(reports.category, category),
        eq(reports.reporterEmail, email.trim().toLowerCase()),
        gte(reports.reportedAt, since),
      ),
    )
    .orderBy(desc(reports.reportedAt))
}

/* -------------------------------------------------------------------------- */
/*  Parent alerts (write + manage path)                                       */
/* -------------------------------------------------------------------------- */

function newAlertId(): string {
  return `alt_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
}

/**
 * The opaque token behind the one-click unsubscribe link. A full uuid (not
 * truncated like the id) so it stays unguessable — an unsubscribe link is a
 * capability, and anyone holding it can disable the alert without logging in.
 */
function newUnsubscribeToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "")
}

/**
 * Fixed set of trigger events an alert can subscribe to (PRD 17).
 *
 * These strings are the shared vocabulary between the form UI
 * (`apps/web/lib/types.ts` `AlertTrigger`, whose labels live in
 * `lib/labels.ts`) and the delivery job that scans for them. Kept identical to
 * the frontend values on purpose so the column stores exactly what the user
 * picked — no translation layer to drift.
 */
export type AlertTrigger =
  | "registration_opened"
  | "registration_closing_soon"
  | "deadline_changed"
  | "new_matching_activity"
  | "registration_info_added"

export type NewAlertInput = {
  email: string
  kind: "activity" | "sport" | "child_match"
  /** Set for "activity": the durable program to watch (survives seasons). */
  programId?: string | null
  /** Set for "sport". */
  sportId?: string | null
  grade?: number | null
  zip?: string | null
  radiusMiles?: number | null
  triggers: AlertTrigger[]
  /** Human-readable summary captured at creation for a stable manage list. */
  label: string
  /** Nullable until accounts exist; backfilled in the auth phase. */
  userId?: string | null
}

/**
 * Creates an alert. Deliberately does not require a user — `email` is the
 * identity so the activity-page capture works logged-out. Returns the row
 * including its `unsubscribeToken`, which the caller needs to build the
 * confirmation email's one-click unsubscribe link.
 */
export async function createAlert(input: NewAlertInput) {
  const [row] = await db
    .insert(alerts)
    .values({
      id: newAlertId(),
      email: input.email.trim().toLowerCase(),
      userId: input.userId ?? null,
      kind: input.kind,
      programId: input.programId ?? null,
      sportId: input.sportId ?? null,
      grade: input.grade ?? null,
      zip: input.zip ?? null,
      radiusMiles: input.radiusMiles ?? null,
      triggers: input.triggers,
      label: input.label,
      unsubscribeToken: newUnsubscribeToken(),
      active: true,
    })
    .returning()
  return row
}

/** All alerts for an email, newest first — powers the manage-by-link view. */
export async function getAlertsByEmail(email: string) {
  return db
    .select()
    .from(alerts)
    .where(eq(alerts.email, email.trim().toLowerCase()))
    .orderBy(desc(alerts.createdAt))
}

/**
 * Pause or resume an alert (manage UI switch). Email-scoped for the same
 * reason as delete: the login-free manage view proves control of an email,
 * so a bare id must not toggle another person's alert.
 */
export async function setAlertActive(id: string, email: string, active: boolean) {
  const [row] = await db
    .update(alerts)
    .set({ active, updatedAt: new Date() })
    .where(and(eq(alerts.id, id), eq(alerts.email, email.trim().toLowerCase())))
    .returning()
  return row ?? null
}

/**
 * Disables an alert via its unsubscribe token. Idempotent and login-free:
 * clicking the email link twice is harmless, and a missing token returns null
 * rather than throwing so the unsubscribe page can show a graceful message.
 */
export async function unsubscribeAlert(token: string) {
  const [row] = await db
    .update(alerts)
    .set({ active: false, updatedAt: new Date() })
    .where(eq(alerts.unsubscribeToken, token))
    .returning()
  return row ?? null
}

/**
 * Permanently removes an alert. Scoped by email as well as id so the
 * login-free manage view can only delete rows belonging to the email the
 * caller already proved they can receive mail at — an id alone must not be
 * enough to delete a stranger's alert.
 */
export async function deleteAlert(id: string, email: string) {
  const result = await db
    .delete(alerts)
    .where(and(eq(alerts.id, id), eq(alerts.email, email.trim().toLowerCase())))
    .returning({ id: alerts.id })
  return result.length > 0
}

/* -------------------------------------------------------------------------- */
/*  Alert matching (delivery path)                                            */
/* -------------------------------------------------------------------------- */

export type MatchedAlert = {
  id: string
  email: string
  kind: string
  label: string
  triggers: string[]
  unsubscribeToken: string
}

/**
 * Finds active alerts that should be notified about an event on one program.
 *
 * Matching is intentionally conservative — an alert only matches when it both
 * (a) subscribes to at least one of the `firedTriggers` and (b) targets this
 * program by one of three routes:
 *
 *   - "activity"     directly references this `programId`.
 *   - "sport"        references the program's sport. (Radius/geo narrowing is
 *                    deferred: for the Central VT beta every org is inside the
 *                    default radius, so sport+trigger is the honest match today
 *                    and geo filtering slots in here later without touching the
 *                    delivery caller.)
 *   - "child_match"  has a grade that falls within the program's [minAge,
 *                    maxAge] envelope (grade≈age for the beta's age-based data).
 *
 * The trigger overlap is enforced in SQL with the `&&` array-overlap operator
 * so a paused or non-subscribing alert never even leaves the database.
 */
export async function findAlertsToNotify(
  programId: string,
  firedTriggers: string[],
): Promise<MatchedAlert[]> {
  if (firedTriggers.length === 0) return []

  const [program] = await db
    .select({
      sportId: programs.sportId,
      minAge: programs.minAge,
      maxAge: programs.maxAge,
    })
    .from(programs)
    .where(eq(programs.id, programId))
    .limit(1)

  if (!program) return []

  // Drizzle's helper emits a correctly-bound `&&` overlap; a hand-written
  // sql`... && ${array}` binds the JS array as a malformed Postgres literal.
  const overlaps = arrayOverlaps(alerts.triggers, firedTriggers)

  const targetsProgram = or(
    // Direct watch on this program.
    and(eq(alerts.kind, "activity"), eq(alerts.programId, programId)),
    // Sport-wide watch on the program's sport.
    program.sportId
      ? and(eq(alerts.kind, "sport"), eq(alerts.sportId, program.sportId))
      : sql`false`,
    // Child-match: the watched grade sits inside the program's age envelope.
    and(
      eq(alerts.kind, "child_match"),
      program.minAge !== null ? gte(alerts.grade, program.minAge) : sql`true`,
      program.maxAge !== null ? lte(alerts.grade, program.maxAge) : sql`true`,
    ),
  )

  return db
    .select({
      id: alerts.id,
      email: alerts.email,
      kind: alerts.kind,
      label: alerts.label,
      triggers: alerts.triggers,
      unsubscribeToken: alerts.unsubscribeToken,
    })
    .from(alerts)
    .where(and(eq(alerts.active, true), overlaps, targetsProgram))
}

/* -------------------------------------------------------------------------- */
/*  "This Week" editorial feature                                            */
/* -------------------------------------------------------------------------- */

/** Stories ordered for display within their edition — sort_order first, id as a stable tiebreaker. */
async function storiesForEditions(editionIds: string[]) {
  if (editionIds.length === 0) return []
  return db
    .select()
    .from(weeklyStories)
    .where(inArray(weeklyStories.editionId, editionIds))
    .orderBy(asc(weeklyStories.sortOrder), asc(weeklyStories.id))
}

/**
 * The most recently published edition, with its stories attached — backs the
 * homepage module and the bare `/this-week` route.
 *
 * Guarded by `weekStart <= current_date` so an edition drafted and published
 * ahead of its week (e.g. queued Sunday night for Monday) never preempts the
 * edition that is still actually current — "current" tracks the calendar,
 * not publish order.
 */
export async function currentWeeklyEdition() {
  const [edition] = await db
    .select()
    .from(weeklyEditions)
    .where(and(eq(weeklyEditions.published, true), lte(weeklyEditions.weekStart, sql`current_date`)))
    .orderBy(desc(weeklyEditions.weekStart))
    .limit(1)
  if (!edition) return null
  const stories = await storiesForEditions([edition.id])
  return { edition, stories }
}

/** One published edition by its route slug, with its stories — backs `/this-week/[week]`. */
export async function weeklyEditionBySlug(weekSlug: string) {
  const [edition] = await db
    .select()
    .from(weeklyEditions)
    .where(and(eq(weeklyEditions.weekSlug, weekSlug), eq(weeklyEditions.published, true)))
    .limit(1)
  if (!edition) return null
  const stories = await storiesForEditions([edition.id])
  return { edition, stories }
}

/** Every published edition, newest first — powers the `/this-week` archive's sidebar/drawer navigation and prev/next links. */
export async function listWeeklyEditions() {
  return db
    .select()
    .from(weeklyEditions)
    .where(eq(weeklyEditions.published, true))
    .orderBy(desc(weeklyEditions.weekStart))
}

/* -------------------------------------------------------------------------- */
/*  Registration handoff events (write + reporting path)                     */
/* -------------------------------------------------------------------------- */

function newHandoffEventId(): string {
  return `evt_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
}

/**
 * Records one registration/website handoff click. Called from the "use
 * server" action behind every `RegistrationHandoffButton` and the weekly
 * story CTA's external branch — see `handoffEvents` in `schema.ts` for why
 * the row is flattened rather than a bare `offeringId` FK.
 */
export async function createHandoffEvent(input: Omit<NewHandoffEvent, "id" | "occurredAt">) {
  const [row] = await db
    .insert(handoffEvents)
    .values({ id: newHandoffEventId(), ...input })
    .returning()
  return row
}

/* -------------------------------------------------------------------------- */
/*  Featured placement (separate surface — never read by search)             */
/* -------------------------------------------------------------------------- */

/**
 * Published listings an admin flagged Featured, newest flag first. This is
 * the ONLY reader of `featured_at`: `searchOfferings` and every organic list
 * select `listingColumns`, which omits it, so Featured cannot leak into
 * ranking.
 */
export async function featuredOfferings(opts: { sportSlug?: string | null; limit?: number } = {}) {
  const conditions: SQL[] = [eq(programOfferings.published, true), isNotNull(programOfferings.featuredAt)]
  if (opts.sportSlug) conditions.push(eq(sports.slug, opts.sportSlug))
  const rows = await baseJoin()
    .where(and(...conditions))
    .orderBy(desc(programOfferings.featuredAt))
    .limit(opts.limit ?? 6)
  return rows.map(normalizeListing)
}

export async function offeringFeaturedAt(offeringId: string): Promise<Date | null> {
  const [row] = await db
    .select({ featuredAt: programOfferings.featuredAt })
    .from(programOfferings)
    .where(eq(programOfferings.id, offeringId))
    .limit(1)
  return row?.featuredAt ?? null
}

export async function setOfferingFeatured(offeringId: string, featured: boolean): Promise<Date | null> {
  const [row] = await db
    .update(programOfferings)
    .set({ featuredAt: featured ? new Date() : null })
    .where(eq(programOfferings.id, offeringId))
    .returning({ featuredAt: programOfferings.featuredAt })
  return row?.featuredAt ?? null
}

export async function createFeaturedImpression(input: Omit<NewFeaturedImpression, "id" | "occurredAt">) {
  await db.insert(featuredImpressions).values({
    id: `imp_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
    ...input,
  })
}

export type FeaturedReportRow = {
  organizationId: string
  organizationName: string
  impressions: number
  clicks: number
  registerClicks: number
}

/**
 * Per-organization Featured performance: impressions from
 * `featured_impressions`, clicks from `handoff_events` where
 * placement = 'featured'. Organic clicks are excluded by construction.
 */
export async function featuredPlacementReport(opts: { since: Date }): Promise<FeaturedReportRow[]> {
  const [impressionRows, clickRows] = await Promise.all([
    db
      .select({
        organizationId: featuredImpressions.organizationId,
        organizationName: featuredImpressions.organizationName,
        impressions: sql<number>`count(*)::int`,
      })
      .from(featuredImpressions)
      .where(and(isNotNull(featuredImpressions.organizationId), gte(featuredImpressions.occurredAt, opts.since)))
      .groupBy(featuredImpressions.organizationId, featuredImpressions.organizationName),
    db
      .select({
        organizationId: handoffEvents.organizationId,
        organizationName: handoffEvents.organizationName,
        clicks: sql<number>`count(*)::int`,
        registerClicks: sql<number>`(count(*) filter (where ${handoffEvents.ctaLabel} = 'Register'))::int`,
      })
      .from(handoffEvents)
      .where(
        and(
          eq(handoffEvents.placement, "featured"),
          isNotNull(handoffEvents.organizationId),
          gte(handoffEvents.occurredAt, opts.since),
        ),
      )
      .groupBy(handoffEvents.organizationId, handoffEvents.organizationName),
  ])

  const byOrg = new Map<string, FeaturedReportRow>()
  const rowFor = (id: string, name: string | null) => {
    let row = byOrg.get(id)
    if (!row) {
      row = { organizationId: id, organizationName: name ?? id, impressions: 0, clicks: 0, registerClicks: 0 }
      byOrg.set(id, row)
    }
    return row
  }
  for (const r of impressionRows) rowFor(r.organizationId!, r.organizationName).impressions = r.impressions
  for (const r of clickRows) {
    const row = rowFor(r.organizationId!, r.organizationName)
    row.clicks = r.clicks
    row.registerClicks = r.registerClicks
  }
  return [...byOrg.values()].sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
}

/** The most recent Featured clicks, for spot-checking the event log. */
export async function recentFeaturedClicks(limit = 20) {
  return db
    .select({
      id: handoffEvents.id,
      occurredAt: handoffEvents.occurredAt,
      organizationName: handoffEvents.organizationName,
      ctaLabel: handoffEvents.ctaLabel,
      ctaLocation: handoffEvents.ctaLocation,
      discoveryOrigin: handoffEvents.discoveryOrigin,
      destinationUrl: handoffEvents.destinationUrl,
    })
    .from(handoffEvents)
    .where(eq(handoffEvents.placement, "featured"))
    .orderBy(desc(handoffEvents.occurredAt))
    .limit(limit)
}

/**
 * Daily click counts per organization within a date range — the direct
 * answer to "how many registrations is the site driving for an organization,
 * by date." Grouped on the flattened `organizationId`/`organizationName`
 * columns, so this never has to join back through
 * `program_offerings`/`programs` to reach an organization.
 */
export async function handoffEventCountsByOrganization(opts: { since: Date; until?: Date }) {
  const until = opts.until ?? new Date()
  return db
    .select({
      organizationId: handoffEvents.organizationId,
      organizationName: handoffEvents.organizationName,
      date: sql<string>`date_trunc('day', ${handoffEvents.occurredAt})::date`,
      clicks: sql<number>`count(*)::int`,
    })
    .from(handoffEvents)
    .where(
      and(
        isNotNull(handoffEvents.organizationId),
        gte(handoffEvents.occurredAt, opts.since),
        lte(handoffEvents.occurredAt, until),
      ),
    )
    .groupBy(handoffEvents.organizationId, handoffEvents.organizationName, sql`date_trunc('day', ${handoffEvents.occurredAt})`)
    .orderBy(
      sql`date_trunc('day', ${handoffEvents.occurredAt}) desc`,
      desc(sql`count(*)`),
    )
}

/* -------------------------------------------------------------------------- */
/*  Page views + conversion report                                           */
/* -------------------------------------------------------------------------- */

export async function createPageView(input: Omit<NewPageView, "id" | "occurredAt">) {
  await db.insert(pageViews).values({
    id: `pv_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
    ...input,
  })
}

export async function sportRowBySlug(slug: string) {
  const rows = await db
    .select({ id: sports.id, slug: sports.slug, name: sports.name })
    .from(sports)
    .where(eq(sports.slug, slug))
    .limit(1)
  return rows[0] ?? null
}

/**
 * The page a click happened on. New rows carry `page` directly; older rows
 * fall back to what the CTA location and discovery origin imply.
 */
const clickPage = sql.raw(`coalesce(page, case
  when cta_location like 'activity_detail%' then 'activity_detail'
  when cta_location = 'weekly_update_detail' then 'weekly_update'
  when cta_location = 'organization_website' then 'organization_page'
  when cta_location = 'featured_rail' then 'homepage'
  when discovery_origin in ('homepage', 'search', 'camps', 'organization_page', 'weekly_update') then discovery_origin
  else 'unknown' end)`)

export type ConversionRow = {
  key: string
  label: string
  views: number
  /** Clicks on the pages counted in `views`, the numerator for CTR. */
  clicks: number
  /** Clicks from result cards and other pages, not counted in CTR. */
  otherClicks: number
}

export type ConversionReport = {
  /** Earliest page view on record, or null if none yet. */
  trackingSince: Date | null
  /** Effective report start: the later of the requested window and `trackingSince`. */
  since: Date
  totals: { views: number; clicks: number }
  byPage: ConversionRow[]
  byOrganization: ConversionRow[]
  bySport: ConversionRow[]
}

type CountRow = { key: string | null; label: string | null; n: number }

function merge(views: CountRow[], onPage: CountRow[], other: CountRow[]): ConversionRow[] {
  const map = new Map<string, ConversionRow>()
  const get = (r: CountRow) => {
    const key = r.key ?? "unknown"
    let row = map.get(key)
    if (!row) {
      row = { key, label: r.label ?? key, views: 0, clicks: 0, otherClicks: 0 }
      map.set(key, row)
    }
    return row
  }
  for (const r of views) get(r).views += r.n
  for (const r of onPage) get(r).clicks += r.n
  for (const r of other) get(r).otherClicks += r.n
  return [...map.values()].sort(
    (a, b) => b.clicks + b.otherClicks - (a.clicks + a.otherClicks) || b.views - a.views,
  )
}

/**
 * Click-through rate by page, organization and sport. CTR is clicks on a
 * page ÷ views of that page. For organizations and sports, "views" means
 * their own pages (activity detail plus organization or sport page), and
 * clicks from result cards elsewhere are reported separately as
 * `otherClicks` so the rate is never inflated past 100%.
 */
export async function conversionReport(opts: { since: Date }): Promise<ConversionReport> {
  const first = await db.execute<{ first: Date | null }>(sql`select min(occurred_at) as first from page_views`)
  const raw = first.rows[0]?.first ?? null
  const trackingSince = raw ? new Date(raw) : null
  const since = trackingSince && trackingSince > opts.since ? trackingSince : opts.since

  const rows = async (q: SQL) => (await db.execute<CountRow>(q)).rows

  const [pageViewsRows, pageClicks, orgViews, orgOn, orgOther, sportViews, sportOn, sportOther] = await Promise.all([
    rows(sql`select page as key, page as label, count(*)::int as n from page_views
      where occurred_at >= ${since} group by page`),
    rows(sql`select ${clickPage} as key, ${clickPage} as label, count(*)::int as n from handoff_events
      where occurred_at >= ${since} group by 1`),
    rows(sql`select organization_id as key, max(organization_name) as label, count(*)::int as n from page_views
      where occurred_at >= ${since} and organization_id is not null
        and page in ('activity_detail', 'organization_page') group by organization_id`),
    rows(sql`select organization_id as key, max(organization_name) as label, count(*)::int as n from handoff_events
      where occurred_at >= ${since} and organization_id is not null
        and ${clickPage} in ('activity_detail', 'organization_page') group by organization_id`),
    rows(sql`select organization_id as key, max(organization_name) as label, count(*)::int as n from handoff_events
      where occurred_at >= ${since} and organization_id is not null
        and ${clickPage} not in ('activity_detail', 'organization_page') group by organization_id`),
    rows(sql`select sport_id as key, max(sport_name) as label, count(*)::int as n from page_views
      where occurred_at >= ${since} and sport_id is not null
        and page in ('activity_detail', 'sport_page') group by sport_id`),
    rows(sql`select sport_id as key, max(sport_name) as label, count(*)::int as n from handoff_events
      where occurred_at >= ${since} and sport_id is not null
        and ${clickPage} in ('activity_detail', 'sport_page') group by sport_id`),
    rows(sql`select sport_id as key, max(sport_name) as label, count(*)::int as n from handoff_events
      where occurred_at >= ${since} and sport_id is not null
        and ${clickPage} not in ('activity_detail', 'sport_page') group by sport_id`),
  ])

  const byPage = merge(pageViewsRows, pageClicks, [])
  return {
    trackingSince,
    since,
    totals: {
      views: byPage.reduce((s, r) => s + r.views, 0),
      clicks: byPage.reduce((s, r) => s + r.clicks, 0),
    },
    byPage,
    byOrganization: merge(orgViews, orgOn, orgOther),
    bySport: merge(sportViews, sportOn, sportOther),
  }
}
