/**
 * Drizzle schema for OpenPlay.
 *
 * IMPORTANT: DDL for this project runs through the Neon MCP, not Drizzle Kit.
 * This file must be kept in sync by hand after any schema change. The live
 * database is always the source of truth.
 *
 * Two structural decisions are encoded here and are worth understanding before
 * changing anything:
 *
 * 1. `programs` (durable identity) is split from `program_offerings` (the dated
 *    instance). "Montpelier Rec Youth Soccer" is one program row forever; each
 *    year's registration window is a new offering row. Bookmarks and alerts
 *    point at programs so a saved program survives into next season; search
 *    reads offerings because that is where dates and fees live.
 *
 * 2. Trust is tracked per FIELD in `field_provenance`, not per record. Parent
 *    reports are field-scoped ("wrong_date", "wrong_cost"), so trust has to be
 *    too — otherwise a single bad fee invalidates an otherwise good record and
 *    there is no way to re-verify just the stale field.
 *
 * Two more decisions were added when the model was generalized beyond
 * Vermont youth sports (Canonical Crawl & Data Model PRD):
 *
 * 3. `sports` doubles as the Activity Taxonomy: `parentId` + `category` +
 *    `activityKind` let it model an arbitrary-depth tree (Sports > Team
 *    Sports > Soccer; Camps > Adventure Camps; Classes > Martial Arts), not
 *    just a flat sports list. The physical table/column name stays `sports`
 *    /`sport_id` — renaming everywhere for a label change was not worth the
 *    churn — but it is no longer sport-specific in meaning.
 *
 * 4. Geography stays on `town`/`state`/`zip` rather than renaming to the
 *    generic `city`/`administrative_area_1`/`postal_code`. `town` is the
 *    generic "city", `state` is the generic "administrative_area_1" — only
 *    the genuinely new fields (`administrativeArea2`, `countryCode`,
 *    `timezone`) were added. Rename when non-US data actually shows up.
 */

import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"

/* -------------------------------------------------------------------------- */
/*  Custom types                                                              */
/* -------------------------------------------------------------------------- */

/**
 * PostGIS `geography(Point, 4326)`.
 *
 * Stored as a geography rather than two float columns so distance queries use
 * real great-circle math on a GiST index. Reads come back as GeoJSON via
 * ST_AsGeoJSON in our queries; on write we send WKT, which PostGIS parses.
 *
 * Longitude comes first in WKT (`POINT(lng lat)`) — reversing it is the single
 * most common PostGIS bug and silently places Vermont in the Indian Ocean.
 */
export const geographyPoint = customType<{
  data: { lng: number; lat: number }
  driverData: string
}>({
  dataType() {
    return "geography(Point, 4326)"
  },
  toDriver(value) {
    return `SRID=4326;POINT(${value.lng} ${value.lat})`
  },
})

/** Numeric that round-trips as a JS number instead of a string. */
const money = (name: string) =>
  numeric(name, { precision: 10, scale: 2, mode: "number" })

const confidenceScore = (name: string) =>
  numeric(name, { precision: 4, scale: 3, mode: "number" })

/* -------------------------------------------------------------------------- */
/*  Authentication (Better Auth)                                             */
/* -------------------------------------------------------------------------- */

/**
 * Better Auth's four required tables, column names verbatim (camelCase) since
 * Better Auth generates and queries them directly — do not rename columns.
 *
 * Deliberately in `public`, distinct from the `neon_auth` schema Neon's own
 * auth product created earlier: that schema is unrelated to this app's login
 * and is left alone. This is the actual identity layer for both the admin
 * console (gated by `ADMIN_EMAIL` in `lib/auth.ts`) and, later, parent
 * accounts — see that file for why one login system serves both.
 */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Reference data                                                            */
/* -------------------------------------------------------------------------- */

export const sports = pgTable("sports", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  /** Two-letter fallback shown before iconography loads, e.g. "BK". */
  monogram: text("monogram").notNull(),
  /**
   * Stable key for per-sport iconography. Decoupled from `slug` so the icon set
   * can be revised without touching URLs, and so several sports can share one
   * icon (e.g. indoor/outdoor track).
   */
  iconKey: text("icon_key").notNull(),
  tone: text("tone").notNull(),
  primarySeasons: text("primary_seasons").array().notNull().default([]),
  /** Query-expansion aliases: "XC" -> cross country, "hockey" -> ice hockey. */
  synonyms: text("synonyms").array().notNull().default([]),
  blurb: text("blurb"),

  /** Self-reference for arbitrary-depth taxonomy, e.g. Soccer -> Team Sports. */
  parentId: text("parent_id"),
  /** Top-level bucket: "sports" | "camps" | "classes" | etc. */
  category: text("category"),
  /** Leaf classification within a category, e.g. "martial_arts". */
  activityKind: text("activity_kind"),
  /** Retired taxonomy nodes are kept (never referenced by new rows) rather than deleted. */
  active: boolean("active").notNull().default(true),
  /** Manual display ordering within a parent/category. */
  sortOrder: integer("sort_order").notNull().default(0),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Organizations                                                             */
/* -------------------------------------------------------------------------- */

export const organizations = pgTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    organizationType: text("organization_type").notNull().default("other"),
    websiteUrl: text("website_url"),
    registrationPlatform: text("registration_platform"),
    contactEmail: text("contact_email"),
    phone: text("phone"),

    town: text("town").notNull(),
    state: text("state").notNull(),
    zip: text("zip"),
    /** County or equivalent; the one generic geo field town/state didn't cover. */
    administrativeArea2: text("administrative_area_2"),
    countryCode: text("country_code").notNull().default("US"),
    /** IANA zone, e.g. "America/New_York"; nullable until an org is geocoded. */
    timezone: text("timezone"),
    venueName: text("venue_name"),
    venueAddress: text("venue_address"),
    location: geographyPoint("location"),
    /** How trustworthy `location` is; drives whether radius filtering applies. */
    geocodePrecision: text("geocode_precision").notNull().default("none"),

    about: text("about"),

    /** Lifecycle state, e.g. "active" | "inactive" | "merged" | "closed". */
    status: text("status").notNull().default("active"),
    /**
     * Record-level trust ladder, parallel to `field_provenance`'s per-field
     * one: "unverified" | "ai_extracted" | "community_submitted" |
     * "admin_reviewed" | "organization_verified". Distinct from the existing
     * `verified`/`claimed` booleans, which stay as the org-claim fast path.
     */
    verificationStatus: text("verification_status").notNull().default("unverified"),
    /** Self-reference, e.g. a school pointing at its school district. */
    parentOrganizationId: text("parent_organization_id"),

    /** Set when an org claims its listing — its edits then outrank extraction. */
    claimed: boolean("claimed").notNull().default(false),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    verified: boolean("verified").notNull().default(false),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),

    /** Normalized name+town key used by entity resolution to dedupe orgs. */
    matchKey: text("match_key"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("organizations_location_gix").using("gist", t.location),
    index("organizations_town_idx").on(t.town, t.state),
    index("organizations_match_key_idx").on(t.matchKey),
  ],
)

/* -------------------------------------------------------------------------- */
/*  Programs — durable identity                                               */
/* -------------------------------------------------------------------------- */

export const programs = pgTable(
  "programs",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    organizationId: text("organization_id").notNull(),
    sportId: text("sport_id").notNull(),

    title: text("title").notNull(),
    description: text("description"),
    programType: text("program_type").notNull().default("recreational"),
    /** "league" | "class" | "camp" | "clinic" | "tournament" | "drop_in" | "recurring_class" | "other". */
    programFormat: text("program_format"),
    /** Only when programFormat = "camp". See CAMP_FOCUSES in @openplay/core. */
    campFocus: text("camp_focus"),
    /** Only when programFormat = "camp": "day" | "overnight". */
    campStay: text("camp_stay"),
    /** "youth" | "adult" | "family" | "all_ages". */
    audienceType: text("audience_type"),
    /** "recreational" | "competitive" | "travel" | "elite". */
    competitionLevel: text("competition_level"),

    // Eligibility lives on the program, not the offering: it is the part that
    // stays stable year over year and the part child profiles match against.
    gender: text("gender").notNull().default("any"),
    minAge: integer("min_age"),
    maxAge: integer("max_age"),
    minGrade: integer("min_grade"),
    maxGrade: integer("max_grade"),
    residencyRequirement: text("residency_requirement"),
    experienceLevel: text("experience_level"),
    beginnerFriendly: boolean("beginner_friendly").notNull().default(false),

    typicalSeasons: text("typical_seasons").array().notNull().default([]),
    equipmentRequirements: text("equipment_requirements"),
    practiceSchedule: text("practice_schedule"),
    gameSchedule: text("game_schedule"),

    verificationStatus: text("verification_status").notNull().default("unverified"),
    active: boolean("active").notNull().default(true),
    /** Lifecycle state, e.g. "active" | "inactive" | "discontinued". */
    status: text("status").notNull().default("active"),
    matchKey: text("match_key"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("programs_organization_idx").on(t.organizationId),
    index("programs_sport_idx").on(t.sportId),
    index("programs_match_key_idx").on(t.matchKey),
    index("programs_age_range_idx").on(t.minAge, t.maxAge),
    index("programs_program_format_idx").on(t.programFormat),
  ],
)

/* -------------------------------------------------------------------------- */
/*  Program offerings — the dated instance                                    */
/* -------------------------------------------------------------------------- */

export const programOfferings = pgTable(
  "program_offerings",
  {
    id: text("id").primaryKey(),
    programId: text("program_id").notNull(),

    /** Null for offerings with no fixed season, e.g. year-round drop-ins or rolling-enrollment classes. */
    season: text("season"),
    seasonYear: integer("season_year"),

    registrationOpenDate: date("registration_open_date"),
    registrationCloseDate: date("registration_close_date"),
    seasonStartDate: date("season_start_date"),
    seasonEndDate: date("season_end_date"),
  /**
   * Set by an admin who checked the source and confirmed the dates are
   * genuinely absent (year-round, rolling enrollment) or just filled them in.
   * Takes the listing out of the missing-dates cleanup queue.
   */
  datesReviewedAt: timestamp("dates_reviewed_at", { withTimezone: true }),
    /**
     * Admin-only Featured placement flag: non-null means the listing appears in
     * the labeled Featured rail. Deliberately NOT part of `listingColumns`, so
     * search ranking can never read it — Featured is a separate surface, not a
     * ranking signal (see the About page's neutral-ordering commitment).
     */
    featuredAt: timestamp("featured_at", { withTimezone: true }),

    registrationUrl: text("registration_url"),
    registrationProvider: text("registration_provider"),
    capacity: integer("capacity"),
    waitlistAvailable: boolean("waitlist_available"),
    /**
     * Set only when a human or the org states a status that contradicts the
     * dates (e.g. "full" while the window is technically open). Derived status
     * is computed from dates otherwise — see @openplay/core.
     */
    statusOverride: text("status_override"),
    /**
     * First-class cache of `RegistrationStatus` from @openplay/core
     * ("upcoming" | "open" | "closing_soon" | "closed" | "waitlist" |
     * "unknown"). Ingest/app code may write it directly; the date-derived
     * `registrationStatus()` computation in @openplay/core remains the
     * fallback and source of truth.
     */
    registrationStatus: text("registration_status"),
    /** "youth" | "adult" | "family" | "all_ages"; overrides the program's when a specific offering targets a different audience. */
    audienceType: text("audience_type"),

    registrationFee: money("registration_fee"),
    currency: text("currency").notNull().default("USD"),
    additionalFees: text("additional_fees"),
    scholarshipAvailable: boolean("scholarship_available"),
    /**
     * Structured price tiers — resident/nonresident/early_bird/late_fee/
     * equipment/membership/deposit/daily/weekly/season/free/other. Additive:
     * `registrationFee`/`currency` remain the fast-path single price.
     */
    pricing: jsonb("pricing").notNull().default([]),
    /** Structured age/grade/residency/etc. rules beyond the flat min/max columns below. */
    eligibilityRules: jsonb("eligibility_rules").notNull().default([]),
    /** Structured windows beyond the single open/close date pair, e.g. early-bird vs. regular. */
    registrationPeriods: jsonb("registration_periods").notNull().default([]),
    /** Structured schedule/recurrence (RRULE-compatible), generalizing practiceSchedule/gameSchedule free text. */
    sessions: jsonb("sessions").notNull().default([]),
    /** Freeform labels for search/filtering beyond the sport/program-format taxonomy. */
    tags: text("tags").array().notNull().default([]),

    // Camp-only coverage facets. Null means "not posted", never "no".
    /** See CAMP_PERIODS in @openplay/core, e.g. "summer" | "february_break". */
    campPeriod: text("camp_period"),
    /** "half_day" | "full_day". */
    dayLength: text("day_length"),
    /** Local wall-clock time as written by the org, "HH:MM:SS". */
    dailyStartTime: time("daily_start_time"),
    dailyEndTime: time("daily_end_time"),
    beforeCare: boolean("before_care"),
    afterCare: boolean("after_care"),
    extendedCareDetails: text("extended_care_details"),

    tryoutRequired: boolean("tryout_required").notNull().default(false),
    tryoutDetails: text("tryout_details"),
    tryoutDate: date("tryout_date"),

    // Location overrides the org's when a specific offering meets elsewhere.
    town: text("town"),
    state: text("state"),
    zip: text("zip"),
    administrativeArea2: text("administrative_area_2"),
    countryCode: text("country_code"),
    timezone: text("timezone"),
    venueName: text("venue_name"),
    venueAddress: text("venue_address"),
    location: geographyPoint("location"),
    geocodePrecision: text("geocode_precision").notNull().default("none"),

    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactUrl: text("contact_url"),

    /**
     * The canonical page this listing was derived from. Every published
     * offering cites its source so the UI can always answer "where did this
     * come from?" — the core trust guarantee.
     */
    sourceUrl: text("source_url"),
    sourceType: text("source_type"),
    dateDiscovered: timestamp("date_discovered", { withTimezone: true }),
    verificationMethod: text("verification_method"),

    /** Drives the freshness SLA and the "checked N days ago" UI. */
    dateLastChecked: timestamp("date_last_checked", { withTimezone: true }),
    verificationStatus: text("verification_status").notNull().default("unverified"),
    /** Hash of extracted content; unchanged hash means skip the review queue. */
    contentHash: text("content_hash"),
    /** Unpublished offerings are invisible to parents but visible to admins. */
    published: boolean("published").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("offerings_program_season_unique").on(t.programId, t.season, t.seasonYear),
    index("offerings_program_idx").on(t.programId),
    index("offerings_location_gix").using("gist", t.location),
    index("offerings_season_idx").on(t.season, t.seasonYear),
    index("offerings_close_date_idx").on(t.registrationCloseDate),
    index("offerings_published_idx").on(t.published, t.seasonYear),
    index("offerings_last_checked_idx").on(t.dateLastChecked),
    index("offerings_content_hash_idx").on(t.contentHash),
  ],
)

/* -------------------------------------------------------------------------- */
/*  Ingestion                                                                 */
/* -------------------------------------------------------------------------- */

export const sources = pgTable(
  "sources",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id"),
    url: text("url").notNull().unique(),
    sourceType: text("source_type").notNull(),
    label: text("label"),
    parserHints: jsonb("parser_hints").notNull().default({}),
    /** `SourcePlatform` from @openplay/core, e.g. "myrec" | "sportsengine" | "webtrac" | "generic_html". Drives which ingest adapter parses this source. */
    platform: text("platform"),
    /**
     * `SourceAuthorityLevel` from @openplay/core. Drives conflict resolution
     * when two sources disagree on the same field.
     */
    authoritativeLevel: text("authoritative_level").notNull().default("secondary"),

    /** Re-crawl cadence; the freshness engine tightens this near deadlines. */
    crawlIntervalHours: integer("crawl_interval_hours").notNull().default(168),

    // Crawl legality is recorded per source, not assumed globally.
    robotsAllowed: boolean("robots_allowed").notNull().default(true),
    robotsCheckedAt: timestamp("robots_checked_at", { withTimezone: true }),
    permissionNote: text("permission_note"),

    /**
     * Terms of Service review, kept distinct from `robotsAllowed`: a page can
     * permit crawling by robots.txt while its ToS still restricts scraping
     * (common for SportsEngine/MyRec-hosted pages), and the two are checked by
     * different means — robots.txt automatically, ToS by a human reading it.
     * `active`/`sourceStatus` do not read this yet; an operator gates go-live
     * on it manually via the review/approve workflow.
     */
    termsStatus: text("terms_status").notNull().default("needs_review"),

    lastCrawledAt: timestamp("last_crawled_at", { withTimezone: true }),
    /** Set only when a crawl's content actually changed, unlike `lastCrawledAt` which updates on every attempt. */
    lastChangedAt: timestamp("last_changed_at", { withTimezone: true }),
    lastSucceededAt: timestamp("last_succeeded_at", { withTimezone: true }),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    active: boolean("active").notNull().default(true),
    /**
     * Human-readable lifecycle state backing `active`. `active` is what the
     * crawl-selection query actually filters on; `sourceStatus` records *why*
     * a source isn't crawling ("pending_review" vs "disabled" by robots.txt vs
     * "paused" after repeated failures vs manually "retired"), which `active`
     * alone can't distinguish. Keep the two in sync when either changes.
     */
    sourceStatus: text("source_status").notNull().default("pending_review"),

    /**
     * Denormalized cache of the newest `raw_documents.content_hash` for this
     * source. The change-detection gate already looks this up via an indexed
     * query on `raw_documents`, so this is not required for correctness — it
     * exists so an operator dashboard can show per-source freshness without a
     * join. Keep it in sync wherever a raw document is inserted.
     */
    lastContentHash: text("last_content_hash"),
    /**
     * Which crawler adapter (and version) last produced a successful fetch for
     * this source, e.g. "generic-llm@1" or "myrec@1". Distinct from
     * `extractionRuns.promptVersion`, which only exists for LLM-based
     * extractions — this covers dedicated non-LLM adapters too, once built.
     */
    parserVersion: text("parser_version"),

    /**
     * Set when this source was not registered by hand but found by the link
     * discovery pass on another source's homepage — the audit trail for
     * "why does this row exist." Null for every hand-registered source,
     * including everything in `register-sources.ts`.
     */
    discoveredFromSourceId: text("discovered_from_source_id"),
    /**
     * Why the discovery pass thought this URL worth registering (matched
     * keywords, link text) — kept so a reviewer can approve/reject a
     * `pending_review` discovered source without re-fetching the parent page.
     */
    discoveryNote: text("discovery_note"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sources_crawl_due_idx").on(t.lastCrawledAt),
    index("sources_organization_idx").on(t.organizationId),
  ],
)

/**
 * Immutable snapshot of every fetch. Kept so an extraction can be replayed
 * against a new prompt or model without re-crawling the source, and so a bad
 * extraction run can be audited after the fact.
 */
export const rawDocuments = pgTable(
  "raw_documents",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").notNull(),
    /** The exact URL fetched, distinct from the source's registered URL for sub-pages/pagination discovered mid-crawl. */
    documentUrl: text("document_url"),
    documentType: text("document_type"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    httpStatus: integer("http_status"),
    contentType: text("content_type"),
    contentHash: text("content_hash").notNull(),
    content: text("content"),
    storageUrl: text("storage_url"),
    bytes: integer("bytes"),
    fetchError: text("fetch_error"),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("raw_documents_source_idx").on(t.sourceId, t.fetchedAt),
    index("raw_documents_hash_idx").on(t.contentHash),
  ],
)

/**
 * Per-field trust ledger. One live row per (entity, field) enforced by a
 * partial unique index on `superseded_at IS NULL`; history is retained by
 * stamping the old row rather than deleting it.
 */
export const fieldProvenance = pgTable(
  "field_provenance",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    field: text("field").notNull(),
    /** Normalized value. `extractedValue` below holds the pre-normalization raw text. */
    value: text("value"),
    /** Raw value as it appeared in the source, before normalization into `value`. */
    extractedValue: text("extracted_value"),
    /** Verbatim quoted text backing the value — the human-checkable citation. */
    sourceExcerpt: text("source_excerpt"),
    /**
     * True when the value was inferred/guessed rather than explicitly stated
     * in the source. AI-inferred information must never be indistinguishable
     * from explicitly sourced data — see `needsHumanReview` in
     * @openplay/core, which floors confidence to "low" whenever this is true.
     */
    isInferred: boolean("is_inferred").notNull().default(false),

    sourceId: text("source_id"),
    rawDocumentId: text("raw_document_id"),
    sourceType: text("source_type"),
    extractionMethod: text("extraction_method").notNull(),
    extractionRunId: text("extraction_run_id"),
    confidence: confidenceScore("confidence"),
    extractionVersion: text("extraction_version"),

    verificationStatus: text("verification_status").notNull().default("unverified"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: text("verified_by"),
    /** Set by a parent report; flags the field for re-verification. */
    disputedAt: timestamp("disputed_at", { withTimezone: true }),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("provenance_entity_idx").on(t.entityType, t.entityId),
    index("provenance_disputed_idx").on(t.disputedAt),
  ],
)

/** Cost and quality telemetry per extraction, for regression tracking. */
export const extractionRuns = pgTable(
  "extraction_runs",
  {
    id: text("id").primaryKey(),
    rawDocumentId: text("raw_document_id").notNull(),
    sourceId: text("source_id").notNull(),
    /** "structured_parser" | "platform_adapter" | "html_parser" | "pdf_parser" | "llm_extraction" | "manual". */
    extractorType: text("extractor_type").notNull().default("llm_extraction"),
    /** Model name, e.g. "gpt-4o"; kept distinct from the new provider field below. */
    model: text("model").notNull(),
    /** Provider the model ran through, e.g. "openai" | "anthropic". Null for non-LLM extractor types. */
    modelProvider: text("model_provider"),
    promptVersion: text("prompt_version").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    status: text("status").notNull().default("running"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 5, mode: "number" }),
    /** Records found before the created/updated/rejected split below. */
    candidatesFound: integer("candidates_found").notNull().default(0),
    recordsCreated: integer("records_created").notNull().default(0),
    recordsUpdated: integer("records_updated").notNull().default(0),
    recordsRejected: integer("records_rejected").notNull().default(0),
    meanConfidence: confidenceScore("mean_confidence"),
    error: text("error"),
  },
  (t) => [index("extraction_runs_document_idx").on(t.rawDocumentId)],
)

/** Human review queue. Only genuine deltas land here — see change detection. */
export const reviewCandidates = pgTable(
  "review_candidates",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    extractionRunId: text("extraction_run_id"),
    sourceId: text("source_id"),
    rawDocumentId: text("raw_document_id"),
    targetProgramId: text("target_program_id"),
    targetOfferingId: text("target_offering_id"),
    /** Set when the candidate proposes a new organization rather than a program/offering. */
    targetOrganizationId: text("target_organization_id"),

    proposedTitle: text("proposed_title").notNull(),
    proposedOrganizationName: text("proposed_organization_name"),
    payload: jsonb("payload").notNull().default({}),
    /** Prior canonical values being compared against, distinct from the computed `changes` diff. */
    existingData: jsonb("existing_data"),
    changes: jsonb("changes").notNull().default([]),
    validationIssues: jsonb("validation_issues").notNull().default([]),
    /**
     * Why review is needed: "new_offering" | "new_organization" | "new_program"
     * | "ambiguous_taxonomy" | "changed_deadline" | "conflicting_age_range" |
     * "possible_duplicate" | "new_source". Distinct from `reviewNote` below,
     * which is the reviewer's note left after making a decision.
     */
    reviewReason: text("review_reason"),

    confidence: confidenceScore("confidence"),
    duplicateAssessment: text("duplicate_assessment").notNull().default("new"),
    matchScore: confidenceScore("match_score"),

    status: text("status").notNull().default("pending"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    reviewNote: text("review_note"),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("review_candidates_status_idx").on(t.status, t.discoveredAt)],
)

/* -------------------------------------------------------------------------- */
/*  Community feedback                                                        */
/* -------------------------------------------------------------------------- */

export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    programId: text("program_id"),
    offeringId: text("offering_id"),
    /**
     * Generic pointer, matching the convention already used by
     * `field_provenance`, for report targets `programId`/`offeringId` can't
     * express — e.g. "organization no longer operating" or a bad source.
     */
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    category: text("category").notNull(),
    /** Which field the report is about, so provenance can be disputed precisely. */
    field: text("field"),
    details: text("details"),
    reporterEmail: text("reporter_email"),
    reportedAt: timestamp("reported_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status").notNull().default("new"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNote: text("resolution_note"),
  },
  (t) => [
    index("reports_offering_idx").on(t.offeringId),
    index("reports_status_idx").on(t.status, t.reportedAt),
  ],
)

export const submissions = pgTable(
  "submissions",
  {
    id: text("id").primaryKey(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    submitterEmail: text("submitter_email"),
    /** Nullable link to an account, mirroring the `alerts.userId` pattern — logged-out submission stays supported. */
    submitterUserId: text("submitter_user_id"),
    organizationName: text("organization_name").notNull(),
    sportName: text("sport_name"),
    programName: text("program_name").notNull(),
    eligibility: text("eligibility"),
    registrationDates: text("registration_dates"),
    registrationUrl: text("registration_url"),
    sourceUrl: text("source_url"),
    comments: text("comments"),
    /**
     * Catch-all for fields beyond the sports-shaped columns above (e.g. camp
     * week dates, class schedule) so a non-sport submission isn't forced into
     * `sportName`/`registrationDates` free text.
     */
    submissionData: jsonb("submission_data").notNull().default({}),
    status: text("status").notNull().default("pending"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    /** Set once this submission is converted into a review candidate — submissions never publish directly. */
    reviewCandidateId: text("review_candidate_id"),
  },
  (t) => [index("submissions_status_idx").on(t.status, t.submittedAt)],
)

/* -------------------------------------------------------------------------- */
/*  Parent alerts (PRD 17)                                                    */
/* -------------------------------------------------------------------------- */

/**
 * A standing request to be emailed when something happens in the directory.
 *
 * Alerts are deliberately usable logged-out: `email` is the required identity
 * and `userId` is a nullable link that gets backfilled once accounts land in
 * the auth phase. There is no FK on `userId` yet because the users table does
 * not exist — adding the column now keeps the eventual migration a pure
 * backfill instead of a table rewrite.
 *
 * `kind` mirrors the frontend `AlertType`:
 *   - "activity"     watch ONE program for its next offering / changes. Points
 *                    at the durable `programs` row, never an offering, so the
 *                    alert survives into next season (see file header) and
 *                    fires when that program posts a new dated offering.
 *   - "sport"        watch a sport within a radius of a ZIP.
 *   - "child_match"  watch anything a given grade is eligible for within a
 *                    radius — matches activities that may not exist yet.
 *   - "organization" watch an org for any new offering it posts, regardless
 *                    of program.
 */
export const alerts = pgTable(
  "alerts",
  {
    id: text("id").primaryKey(),

    email: text("email").notNull(),
    userId: text("user_id"),

    kind: text("kind").notNull(),

    // Target by kind. "activity" sets programId; "sport" sets sportId;
    // "organization" sets organizationId; "child_match" uses grade +
    // location and leaves all three null.
    programId: text("program_id").references(() => programs.id, { onDelete: "cascade" }),
    sportId: text("sport_id").references(() => sports.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organizations.id, { onDelete: "cascade" }),

    // Geo criteria for "sport" and "child_match".
    grade: integer("grade"),
    zip: text("zip"),
    radiusMiles: integer("radius_miles"),

    // Which trigger events this alert wants (PRD 17). Stored as text[] so a
    // parent can pick any subset of a small fixed set without a join table.
    triggers: text("triggers").array().notNull(),

    // Captured at creation so the manage list stays stable even if the
    // underlying program is later renamed.
    label: text("label").notNull(),

    // Paused alerts stay saved but stop sending (manage UI switch).
    active: boolean("active").notNull().default(true),

    // Opaque token behind the one-click, no-login unsubscribe link that every
    // alert email must carry.
    unsubscribeToken: text("unsubscribe_token").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // The delivery job scans active alerts; the email index powers both the
    // logged-out manage-by-link flow and the future account view.
    index("alerts_active_idx").on(t.active),
    index("alerts_email_idx").on(t.email),
    index("alerts_program_idx").on(t.programId),
    index("alerts_sport_idx").on(t.sportId),
    uniqueIndex("alerts_unsubscribe_token_idx").on(t.unsubscribeToken),
  ],
)

/* -------------------------------------------------------------------------- */
/*  "This Week" editorial feature                                            */
/* -------------------------------------------------------------------------- */

/**
 * A single published weekly update ("What's happening this week" on the
 * homepage, `/this-week/[week]` as the full article). One row per calendar
 * week, keyed by `weekSlug` (e.g. "september-7-2026") rather than `id` for
 * routing, so the URL stays stable and readable independent of the row id.
 */
export const weeklyEditions = pgTable(
  "weekly_editions",
  {
    id: text("id").primaryKey(),
    weekSlug: text("week_slug").notNull(),
    weekStart: date("week_start").notNull(),
    weekEnd: date("week_end").notNull(),
    title: text("title").notNull(),
    intro: text("intro"),
    /** Unpublished editions stay invisible to parents but editable by admins, mirroring `program_offerings.published`. */
    published: boolean("published").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("weekly_editions_week_slug_idx").on(t.weekSlug),
    index("weekly_editions_week_start_idx").on(t.weekStart),
  ],
)

/**
 * One editorial development within a weekly edition. Deliberately
 * denormalized (org name, dates, status all copied in as plain text/labels
 * at authoring time) rather than purely joined from `programs`/
 * `program_offerings`, because a story is a snapshot of what was true when it
 * was written — the underlying offering can keep changing after the story
 * ships without silently rewriting last week's copy. The optional
 * `sportId`/`organizationId`/`programId`/`offeringId` links are what let the
 * UI still resolve real iconography and CTAs into the live directory.
 */
export const weeklyStories = pgTable(
  "weekly_stories",
  {
    id: text("id").primaryKey(),
    editionId: text("edition_id")
      .notNull()
      .references(() => weeklyEditions.id, { onDelete: "cascade" }),
    /** Manual display order within the edition's full article. */
    sortOrder: integer("sort_order").notNull().default(0),
    /** 1-3 for the homepage's "What's happening this week" module; null keeps a story archive-only. */
    featuredRank: integer("featured_rank"),

    headline: text("headline").notNull(),
    /** ~40-60 word homepage teaser. */
    teaser: text("teaser").notNull(),
    /** ~100-200 word full-article copy. */
    body: text("body").notNull(),

    /** Free-text fallback (e.g. "Winter sports") for stories that span more than one sport. */
    categoryLabel: text("category_label"),
    sportId: text("sport_id").references(() => sports.id),
    season: text("season"),
    locationLabel: text("location_label"),

    organizationName: text("organization_name"),
    organizationId: text("organization_id").references(() => organizations.id),
    programId: text("program_id").references(() => programs.id),
    offeringId: text("offering_id").references(() => programOfferings.id),

    registrationStatus: text("registration_status"),
    registrationOpensOn: date("registration_opens_on"),
    registrationClosesOn: date("registration_closes_on"),
    waitlistStatus: text("waitlist_status"),
    programDatesLabel: text("program_dates_label"),

    sourceUrl: text("source_url"),
    sourceLabel: text("source_label"),

    /** Optional artwork (e.g. the matching Instagram post), served from `public/`. `imageAlt` is required whenever `imageUrl` is set. */
    imageUrl: text("image_url"),
    imageAlt: text("image_alt"),

    ctaLabel: text("cta_label").notNull(),
    ctaHref: text("cta_href").notNull(),

    /** Set when the story references a real, verified program that isn't in the directory yet — flagged for ingestion, never fabricated. */
    missingActivity: boolean("missing_activity").notNull().default(false),
    missingActivityNote: text("missing_activity_note"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("weekly_stories_edition_id_idx").on(t.editionId),
    index("weekly_stories_featured_rank_idx").on(t.featuredRank),
  ],
)

/**
 * Auto-generated shortlist feeding the weekly "This Week" editorial loop.
 *
 * A scheduled scanner (`scan-weekly-story-candidates.ts`) mines signals
 * already proven out elsewhere in the schema — recently *approved*
 * `review_candidates` (i.e. already human-verified), and offerings whose
 * registration is closing soon or just opened — into a single ranked queue,
 * so "what might be worth a story this week" stops being a from-scratch SQL
 * query every Monday. Nothing here is ever auto-published: `draft-weekly-
 * story.ts` is the human-in-the-loop step that turns a candidate plus
 * verified copy into a real `weekly_stories` row, mirroring how
 * `review_candidates` never auto-creates a `program`/`program_offering`.
 */
export const weeklyStoryCandidates = pgTable(
  "weekly_story_candidates",
  {
    id: text("id").primaryKey(),
    /** "approved_review_candidate" | "closing_soon_offering" | "recently_opened_offering". */
    sourceKind: text("source_kind").notNull(),
    /** Set when sourced from an approved `review_candidates` row. */
    reviewCandidateId: text("review_candidate_id"),
    /** Set when sourced from an existing published offering (closing soon / recently opened). */
    offeringId: text("offering_id"),
    programId: text("program_id"),
    organizationId: text("organization_id"),
    sportId: text("sport_id"),

    /** Machine-drafted starting point; the editorial step in `draft-weekly-story.ts` supplies the verified copy. */
    headlineSuggestion: text("headline_suggestion").notNull(),
    teaserSuggestion: text("teaser_suggestion").notNull(),
    /** Why this surfaced, e.g. "Registration closes in 5 days" — shown in the admin queue. */
    summary: text("summary").notNull(),
    /** The date driving relevance/ranking: a close date, open date, or approval date. */
    signalDate: date("signal_date"),
    /** Ranking score, higher first; scanner-defined (e.g. urgency for deadlines, confidence for new programs). */
    score: numeric("score", { precision: 6, scale: 3, mode: "number" }).notNull().default(0),

    status: text("status").notNull().default("pending"),
    /** Set once turned into a real story, so a re-scan never re-surfaces it. */
    weeklyStoryId: text("weekly_story_id"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    reviewNote: text("review_note"),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("weekly_story_candidates_status_idx").on(t.status, t.discoveredAt),
    index("weekly_story_candidates_offering_idx").on(t.offeringId),
    index("weekly_story_candidates_review_candidate_idx").on(t.reviewCandidateId),
  ],
)

/* -------------------------------------------------------------------------- */
/*  Registration handoff events (product analytics)                          */
/* -------------------------------------------------------------------------- */

/**
 * One row per click on a registration/website handoff (the "Register" /
 * "View program page" / org-website buttons — see `RegistrationHandoffButton`
 * and `weekly-story-cta.tsx`). This is the durable, queryable counterpart to
 * the same click's `registration_handoff_clicked` beacon sent to Vercel
 * Analytics: that beacon answers product-analytics questions in the Vercel
 * dashboard, this table answers operational ones ("how many clicks did
 * Organization X get last week?") with plain SQL against our own database.
 *
 * Deliberately flattened rather than a pure `offering_id` FK: every field
 * needed to slice by the canonical taxonomy (organization, sport, location,
 * activity) is captured as its own column at click time, mirroring the same
 * snapshot approach `weekly_stories` already uses (see that table's comment)
 * and for the same reason — grouping by `organization_id`/`sport_id`/
 * `town`+`state`/`occurred_at` must never require a join back through
 * `program_offerings` -> `programs` -> `organizations`/`sports`, both because
 * that join can change out from under a historical click (a program's sport
 * gets recategorized, an org gets renamed/merged) and because a handoff can
 * legitimately have no offering at all (an organization's own website, a
 * weekly story pointing off-site). No FK constraints, matching the
 * `admin_audit_log`/`reports` convention for event/log tables: this is a
 * historical record of what was true at click time, not a live reference.
 */
export const handoffEvents = pgTable(
  "handoff_events",
  {
    id: text("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),

    ctaLabel: text("cta_label").notNull(),
    /** `CtaLocation` from `apps/web/lib/analytics.ts`, e.g. "activity_card" | "activity_detail_primary" | "organization_website". */
    ctaLocation: text("cta_location").notNull(),
    /** The actual outbound URL clicked — an org's registration link, source page, or website. */
    destinationUrl: text("destination_url").notNull(),

    /** `RegistrationStatus` at click time; null when the handoff has no offering behind it (e.g. organization_website). */
    registrationStatus: text("registration_status"),
    registrationProvider: text("registration_provider"),
    /** `SourceType` from `apps/web/lib/types.ts`. */
    sourceType: text("source_type"),

    offeringId: text("offering_id"),
    programId: text("program_id"),

    organizationId: text("organization_id"),
    /** Denormalized at click time so a later org rename/merge never rewrites this event's history. */
    organizationName: text("organization_name"),
    organizationType: text("organization_type"),

    sportId: text("sport_id"),
    sportSlug: text("sport_slug"),
    sportName: text("sport_name"),

    /** Denormalized location the click's activity/organization was tied to. */
    town: text("town"),
    state: text("state"),
    zip: text("zip"),

    /** Per-visit id from sessionStorage, so clicks can be joined to the same visit's other events. Null for clicks before this column existed. */
    sessionId: text("session_id"),
    /** `DiscoveryOrigin` from `apps/web/lib/analytics.ts` — the surface the visitor was last on ("homepage", "search", ...). */
    discoveryOrigin: text("discovery_origin"),
    /** "featured" when the click came from a Featured rail card; null for every organic surface. */
    placement: text("placement"),
    /** `PageType` the click happened on ("activity_detail", "camps", ...). Null for clicks recorded before this column existed. */
    page: text("page"),
  },
  (t) => [
    index("handoff_events_org_idx").on(t.organizationId, t.occurredAt),
    index("handoff_events_sport_idx").on(t.sportId, t.occurredAt),
    index("handoff_events_offering_idx").on(t.offeringId),
    index("handoff_events_occurred_at_idx").on(t.occurredAt),
    index("handoff_events_location_idx").on(t.town, t.state),
    index("handoff_events_placement_idx").on(t.placement, t.occurredAt),
  ],
)

/**
 * One row per Featured card that was actually seen (at least half on screen),
 * once per card per page view. Paired with `handoff_events.placement =
 * 'featured'` to produce the per-organization Featured report. Organization
 * fields are read server-side from the listing, never trusted from the client.
 */
export const featuredImpressions = pgTable(
  "featured_impressions",
  {
    id: text("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /** "homepage" | "sport_page". */
    surface: text("surface").notNull(),
    offeringId: text("offering_id").notNull(),
    programId: text("program_id"),
    organizationId: text("organization_id"),
    organizationName: text("organization_name"),
    sportSlug: text("sport_slug"),
    sessionId: text("session_id"),
  },
  (t) => [
    index("featured_impressions_org_idx").on(t.organizationId, t.occurredAt),
    index("featured_impressions_offering_idx").on(t.offeringId),
  ],
)

/**
 * One row per public page view, the denominator for the admin conversion
 * report (clicks in `handoff_events` ÷ views here). Only whitelisted page
 * types are recorded; organization and sport fields are resolved server-side
 * from the URL, never taken from the client. Admin sessions are not recorded.
 */
export const pageViews = pgTable(
  "page_views",
  {
    id: text("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /** `PageType` from `apps/web/lib/analytics.ts`. */
    page: text("page").notNull(),
    path: text("path").notNull(),
    offeringId: text("offering_id"),
    programId: text("program_id"),
    organizationId: text("organization_id"),
    organizationName: text("organization_name"),
    sportId: text("sport_id"),
    sportSlug: text("sport_slug"),
    sportName: text("sport_name"),
    sessionId: text("session_id"),
  },
  (t) => [
    index("page_views_page_idx").on(t.page, t.occurredAt),
    index("page_views_org_idx").on(t.organizationId, t.occurredAt),
    index("page_views_sport_idx").on(t.sportId, t.occurredAt),
  ],
)

/* -------------------------------------------------------------------------- */
/*  Newsletter                                                                */
/* -------------------------------------------------------------------------- */

/**
 * A single opt-in for the weekly digest email, independent of `alerts`.
 * Alerts are per-activity watch triggers with their own targeting criteria;
 * the newsletter is one flat opt-in per email address with its own
 * subscribe/unsubscribe lifecycle, so the two are kept as separate tables
 * rather than another `alerts.kind`.
 */
export const newsletterSubscribers = pgTable(
  "newsletter_subscribers",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    /** "subscribed" | "unsubscribed". Rows are kept (not deleted) on unsubscribe so history/KPIs stay intact. */
    status: text("status").notNull().default("subscribed"),
    /** Where the signup happened, e.g. "homepage" | "alerts_page" — for funnel reporting. */
    source: text("source"),
    /** Opaque token behind the one-click, no-login unsubscribe link every issue's footer must carry. */
    unsubscribeToken: text("unsubscribe_token").notNull(),
    subscribedAt: timestamp("subscribed_at", { withTimezone: true }).notNull().defaultNow(),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  },
  (t) => [
    index("newsletter_subscribers_status_idx").on(t.status, t.subscribedAt),
    uniqueIndex("newsletter_subscribers_unsubscribe_token_idx").on(t.unsubscribeToken),
  ],
)

/**
 * One weekly digest send. `editionId` links to the existing `weekly_editions`
 * editorial content (the same "What's happening this week" stories) so the
 * newsletter never maintains a second copy of that curated content — it
 * layers a subject line, intro, and a single labeled sponsorship block on
 * top of an edition that already exists.
 */
export const newsletterIssues = pgTable(
  "newsletter_issues",
  {
    id: text("id").primaryKey(),
    /** The weekly edition this issue's story content is drawn from; nullable so a standalone issue is still possible. */
    editionId: text("edition_id").references(() => weeklyEditions.id),

    subject: text("subject").notNull(),
    intro: text("intro"),

    // A single labeled sponsorship block per issue — deliberately simple
    // fields entered by hand each week rather than a separate sponsors
    // table, matching how few, manually-sold slots this actually is.
    sponsorName: text("sponsor_name"),
    sponsorBlurb: text("sponsor_blurb"),
    sponsorUrl: text("sponsor_url"),
    sponsorImageUrl: text("sponsor_image_url"),

    /** "draft" | "sent". Admin-triggered send only — nothing here ever sends itself. */
    status: text("status").notNull().default("draft"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Snapshot of how many subscribers this issue went to, taken at send time. */
    recipientCount: integer("recipient_count").notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("newsletter_issues_status_idx").on(t.status, t.createdAt)],
)

/**
 * One row per (issue, subscriber) — the per-recipient send record that open-rate
 * KPIs are computed from. `resendEmailId` is the id Resend's send API returns;
 * the webhook handler matches incoming `email.delivered`/`email.opened`/
 * `email.bounced` events back to a row by that id, not by email address, since
 * an address can appear across many issues.
 */
export const newsletterSends = pgTable(
  "newsletter_sends",
  {
    id: text("id").primaryKey(),
    issueId: text("issue_id")
      .notNull()
      .references(() => newsletterIssues.id, { onDelete: "cascade" }),
    subscriberId: text("subscriber_id")
      .notNull()
      .references(() => newsletterSubscribers.id, { onDelete: "cascade" }),
    /** Denormalized at send time so a later subscriber-email change never rewrites this row's history. */
    email: text("email").notNull(),
    resendEmailId: text("resend_email_id"),

    /** "queued" | "sent" | "delivered" | "opened" | "bounced" | "failed". */
    status: text("status").notNull().default("queued"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    error: text("error"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("newsletter_sends_issue_subscriber_idx").on(t.issueId, t.subscriberId),
    index("newsletter_sends_issue_idx").on(t.issueId),
    index("newsletter_sends_resend_email_idx").on(t.resendEmailId),
  ],
)

/* -------------------------------------------------------------------------- */
/*  Admin audit log                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Every change an admin makes through an admin write action, starting with the
 * activity editor. `entityType`/`entityId` generalize beyond offerings (e.g.
 * organizations) the same way `reports.entityType`/`entityId` do.
 *
 * `actor` is a plain string, not a foreign key: there is no admin auth yet, so
 * every row currently reads `"Admin"`. Kept as its own column (not inferred
 * from a session) so it is a one-line change to start recording a real
 * identity once auth exists, without touching every write site.
 */
export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    actor: text("actor").notNull().default("Admin"),
    /** `{ [field]: { before, after } }` — only fields that actually changed. */
    changes: jsonb("changes").notNull(),
    /** Set when this edit was made to resolve a specific "suggested edit" report. */
    reportId: text("report_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_audit_log_entity_idx").on(t.entityType, t.entityId, t.createdAt)],
)

/* -------------------------------------------------------------------------- */
/*  Inferred row types                                                       */
/* -------------------------------------------------------------------------- */

export type SportRow = typeof sports.$inferSelect
export type OrganizationRow = typeof organizations.$inferSelect
export type ProgramRow = typeof programs.$inferSelect
export type ProgramOfferingRow = typeof programOfferings.$inferSelect
export type SourceRow = typeof sources.$inferSelect
export type RawDocumentRow = typeof rawDocuments.$inferSelect
export type FieldProvenanceRow = typeof fieldProvenance.$inferSelect
export type ExtractionRunRow = typeof extractionRuns.$inferSelect
export type ReviewCandidateRow = typeof reviewCandidates.$inferSelect
export type ReportRow = typeof reports.$inferSelect
export type SubmissionRow = typeof submissions.$inferSelect
export type AlertRow = typeof alerts.$inferSelect
export type WeeklyEditionRow = typeof weeklyEditions.$inferSelect
export type WeeklyStoryRow = typeof weeklyStories.$inferSelect
export type WeeklyStoryCandidateRow = typeof weeklyStoryCandidates.$inferSelect
export type AdminAuditLogRow = typeof adminAuditLog.$inferSelect
export type HandoffEventRow = typeof handoffEvents.$inferSelect
export type NewsletterSubscriberRow = typeof newsletterSubscribers.$inferSelect
export type NewsletterIssueRow = typeof newsletterIssues.$inferSelect
export type NewsletterSendRow = typeof newsletterSends.$inferSelect

export type NewSport = typeof sports.$inferInsert
export type NewOrganization = typeof organizations.$inferInsert
export type NewProgram = typeof programs.$inferInsert
export type NewProgramOffering = typeof programOfferings.$inferInsert
export type NewSource = typeof sources.$inferInsert
export type NewFieldProvenance = typeof fieldProvenance.$inferInsert
export type NewReviewCandidate = typeof reviewCandidates.$inferInsert
export type NewAlert = typeof alerts.$inferInsert
export type NewWeeklyEdition = typeof weeklyEditions.$inferInsert
export type NewWeeklyStory = typeof weeklyStories.$inferInsert
export type NewWeeklyStoryCandidate = typeof weeklyStoryCandidates.$inferInsert
export type NewHandoffEvent = typeof handoffEvents.$inferInsert
export type NewFeaturedImpression = typeof featuredImpressions.$inferInsert
export type NewPageView = typeof pageViews.$inferInsert
export type NewNewsletterSubscriber = typeof newsletterSubscribers.$inferInsert
export type NewNewsletterIssue = typeof newsletterIssues.$inferInsert
export type NewNewsletterSend = typeof newsletterSends.$inferInsert
