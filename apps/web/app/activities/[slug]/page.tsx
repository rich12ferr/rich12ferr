import Link from "next/link"
import { notFound } from "next/navigation"
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  BuildingIcon,
  CalendarIcon,
  ClipboardListIcon,
  ExternalLinkIcon,
  MailIcon,
  MapPinIcon,
  PencilLineIcon,
  PhoneIcon,
  ShieldCheckIcon,
  TentIcon,
  TicketIcon,
  UsersIcon,
} from "lucide-react"
import { campGroupKey, groupCampSessions } from "@/lib/camp-results"
import { priceSummary, tierLabel, tierPrice } from "@/lib/pricing"
import {
  blockDatesLabel,
  blockSpotsLabel,
  sessionBlocks,
  campDatesLabel,
  campFocusLabel,
  campPeriodLabel,
  campStayLabel,
  careLabel,
  dailyHoursLabel,
  dayLengthLabel,
  isCamp,
  sessionLengthLabel,
} from "@/lib/camp-format"
import { ActivityActions } from "@/components/activity-actions"
import { ActivityBadges } from "@/components/activity-badges"
import { ActivityCard } from "@/components/activity-card"
import { CustomerStatusPill } from "@/components/customer-status-pill"
import { RegistrationHandoffButton } from "@/components/registration-handoff-button"
import { RegisterCta } from "@/components/register-cta"
import { TrackView } from "@/components/track-view"
import { ReportDialog } from "@/components/report-dialog"
import { SectionHeading } from "@/components/section-heading"
import { SportMarker } from "@/components/sport-marker"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { allPublishedActivitySlugs, activityBySlug, activitiesForSport, genderLabels, programTypeLabels } from "@/lib/queries"
import { distanceLabel, eligibilityLabel, freshnessLabel, isDemoListing, seasonLabel, sourceHost } from "@/lib/format"
import {
  customerFacingState,
  formatDate,
  formatFee,
  hasSeasonEnded,
  registrationStatus,
  showStaleDetailsNudge,
} from "@/lib/registration-status"
import { VerificationBadge } from "@/components/verification-badge"
import { buildHandoffProps } from "@/lib/analytics"
import { activityMetadata } from "@/lib/seo"

/**
 * Registration status and "checked N days ago" are computed from the current
 * time, so this page must not be frozen at build time. Re-rendered at most
 * every 5 minutes — well inside the day-level granularity of a deadline.
 */
export const revalidate = 300

export async function generateStaticParams() {
  const slugs = await allPublishedActivitySlugs()
  return slugs.map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const activity = await activityBySlug(slug)
  if (!activity) return { title: "Activity not found" }
  return activityMetadata(activity)
}

function DetailRow({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof CalendarIcon
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-start gap-3 py-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
        <dd className="text-sm leading-relaxed">{children}</dd>
      </div>
    </div>
  )
}

export default async function ActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const { slug } = await params
  const { from } = await searchParams
  const activity = await activityBySlug(slug)
  if (!activity) notFound()
  // Only same-site camp result URLs, so this can't become an open redirect.
  const backHref = typeof from === "string" && /^\/camps(\?|$)/.test(from) ? from : null

  const now = new Date()
  const { state: status, detail: statusDetail } = customerFacingState(activity, now)
  const canRegister = status === "open"
  // The granular status is kept only for analytics attribution — every
  // parent-facing label and CTA in this page reads `status` (the collapsed
  // 4-state value) instead.
  const analyticsStatus = registrationStatus(activity, now)

  const sportActivities = await activitiesForSport(activity.sport.slug)
  const groupKey = campGroupKey(activity)
  const sessions = groupCampSessions(sportActivities.filter((a) => campGroupKey(a) === groupKey))[0]?.sessions ?? []
  const sessionIds = new Set(sessions.map((s) => s.id))
  const similar = sportActivities
    .filter((a) => a.id !== activity.id && !sessionIds.has(a.id) && !hasSeasonEnded(a, now))
    .slice(0, 2)
  const sessionQuery = backHref ? `?from=${encodeURIComponent(backHref)}` : ""

  const camp = isCamp(activity)
  const campBlocks = camp ? sessionBlocks(activity) : []
  const campHours = camp && campBlocks.length === 0 ? dailyHoursLabel(activity) : null
  const hasSchedule = Boolean(activity.practice_schedule || activity.game_schedule || campBlocks.length || campHours)
  const tiers = activity.pricing ?? []
  const cost = priceSummary(activity) ?? "Cost not published"

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <TrackView
        event="program_offering_viewed"
        payload={{
          offering_id: activity.id,
          program_id: activity.program_id,
          sport_id: activity.sport_id,
          sport_name: activity.sport.name,
          organization_id: activity.organization_id,
          source_type: activity.source_type,
          registration_status: analyticsStatus,
        }}
      />
      {backHref ? (
        <Link
          href={backHref}
          className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          Back to camp results
        </Link>
      ) : null}
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/search" className="hover:text-foreground hover:underline">
              Activities
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href={`/sports/${activity.sport.slug}`} className="hover:text-foreground hover:underline">
              {activity.sport.name}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="truncate font-medium text-foreground">
            {activity.title}
          </li>
        </ol>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <article className="flex min-w-0 flex-col gap-6">
          <header className="flex flex-col gap-4">
            <div className="flex items-start gap-4">
              <SportMarker slug={activity.sport.slug} name={activity.sport.name} size="lg" />
              <div className="flex min-w-0 flex-col gap-1">
                <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight text-balance">
                  {activity.title}
                </h1>
                {!isDemoListing(activity) ? <VerificationBadge status={activity.verification_status} /> : null}
                <p className="text-muted-foreground">
                  <Link
                    href={`/organizations/${activity.organization_id}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {activity.organization.name}
                  </Link>
                  {" \u00b7 "}
                  {activity.sport.name}
                  {" \u00b7 "}
                  {seasonLabel(activity)}
                </p>
              </div>
            </div>

            <RegisterCta activity={activity} now={now} placement="header" />

            <ActivityBadges activity={activity} now={now} />

            <p className="max-w-2xl leading-relaxed text-muted-foreground text-pretty">
              {activity.description}
            </p>
          </header>

          {sessions.length > 1 ? (
            <section id="sessions" aria-labelledby="sessions-heading" className="scroll-mt-24 flex flex-col gap-3">
              <h2 id="sessions-heading" className="font-display text-lg font-bold">
                {sessions.length} sessions
              </h2>
              <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
                {sessions.map((session) => {
                  const sessionState = customerFacingState(session, now)
                  const current = session.id === activity.id
                  return (
                    <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="text-sm font-semibold">
                          {current ? (
                            <span aria-current="page">{session.title}</span>
                          ) : (
                            <Link href={`/activities/${session.slug}${sessionQuery}`} className="hover:underline">
                              {session.title}
                            </Link>
                          )}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {campDatesLabel(session) ?? "Dates not posted yet"}
                          {" \u00b7 "}
                          {priceSummary(session) ?? "Price not listed"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <CustomerStatusPill state={sessionState.state} />
                        {current ? <span className="text-xs font-semibold text-muted-foreground">Viewing</span> : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          <Separator />

          <section aria-labelledby="details-heading">
            <h2 id="details-heading" className="mb-2 font-display text-lg font-bold">
              Program details
            </h2>
            <dl className="divide-y divide-border">
              <DetailRow icon={UsersIcon} label="Who can play">
                {eligibilityLabel(activity)}
                <br />
                <span className="text-muted-foreground">
                  {genderLabels[activity.gender]} &middot; {programTypeLabels[activity.program_type]}
                  {activity.experience_level ? ` \u00b7 ${activity.experience_level}` : ""}
                </span>
                {activity.residency_requirement ? (
                  <>
                    <br />
                    <span className="text-muted-foreground">{activity.residency_requirement}</span>
                  </>
                ) : null}
              </DetailRow>

              {isCamp(activity) ? (
                <DetailRow icon={TentIcon} label="Camp details">
                  <ul className="flex flex-col gap-0.5">
                    {campStayLabel(activity.camp_stay) || campFocusLabel(activity.camp_focus) ? (
                      <li>
                        {[campStayLabel(activity.camp_stay), campFocusLabel(activity.camp_focus)]
                          .filter(Boolean)
                          .join(" \u00b7 ")}
                      </li>
                    ) : null}
                    {campPeriodLabel(activity.camp_period) ? (
                      <li>When: {campPeriodLabel(activity.camp_period)}</li>
                    ) : null}
                    {dayLengthLabel(activity.day_length) || dailyHoursLabel(activity) ? (
                      <li>
                        Daily: {[dayLengthLabel(activity.day_length), dailyHoursLabel(activity)].filter(Boolean).join(", ")}
                      </li>
                    ) : null}
                    {sessionLengthLabel(activity) ? <li>Session: {sessionLengthLabel(activity)}</li> : null}
                    {careLabel(activity) ? <li>{careLabel(activity)} available</li> : null}
                  </ul>
                </DetailRow>
              ) : null}

              <DetailRow icon={CalendarIcon} label="Dates">
                <ul className="flex flex-col gap-0.5">
                  {!activity.season_start_date &&
                  !activity.season_end_date &&
                  !activity.registration_open_date &&
                  !activity.registration_close_date ? (
                    <li className="text-muted-foreground">No dates published yet.</li>
                  ) : null}
                  {activity.season_start_date || activity.season_end_date ? (
                    <li>
                      {activity.season_start_date && activity.season_end_date
                      ? `Season: ${formatDate(activity.season_start_date)} to ${formatDate(activity.season_end_date)}`
                      : activity.season_start_date
                        ? `Season begins: ${formatDate(activity.season_start_date)}`
                        : `Season ends: ${formatDate(activity.season_end_date)}`}
                    </li>
                  ) : null}
                  {activity.registration_open_date ? (
                    <li>Registration opens: {formatDate(activity.registration_open_date)}</li>
                  ) : null}
                  {activity.registration_close_date ? (
                    <li>Registration closes: {formatDate(activity.registration_close_date)}</li>
                  ) : null}
                  {activity.tryout_required && activity.tryout_date ? (
                    <li>Tryouts / evaluations: {formatDate(activity.tryout_date)}</li>
                  ) : null}
                </ul>
                {/* One consolidated sentence instead of several independent "not
                    published" lines — matches the status rail's explanation so a
                    parent doesn't read two different accounts of the same gap. */}
                {status === "check_with_org" ? (
                  <p className="mt-1 text-muted-foreground">{statusDetail}</p>
                ) : null}
                {showStaleDetailsNudge(activity, now) ? (
                  <p className="mt-2 flex items-start gap-2 rounded-md border border-soon/40 bg-soon/10 px-3 py-2 text-sm leading-relaxed text-foreground">
                    <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-soon" aria-hidden="true" />
                    <span>
                      Details not confirmed recently — double-check times on the org&apos;s site before you
                      register.
                    </span>
                  </p>
                ) : null}
              </DetailRow>

              <DetailRow icon={TicketIcon} label="Cost">
                {activity.registration_fee !== null || tiers.length === 0 ? (
                  <span className="font-medium">{cost}</span>
                ) : null}
                {tiers.length ? (
                  <ul className="flex flex-col gap-0.5">
                    {tiers.map((tier, index) => (
                      <li key={`${tier.type}-${index}`}>
                        {tierLabel(tier)}: <span className="font-medium">{tierPrice(tier)}</span>
                        {tier.deadline ? (
                          <span className="text-muted-foreground"> {"\u00b7"} by {formatDate(tier.deadline)}</span>
                        ) : null}
                        {tier.notes ? <span className="block text-muted-foreground">{tier.notes}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {activity.additional_fees ? (
                  <>
                    <br />
                    <span className="text-muted-foreground">{activity.additional_fees}</span>
                  </>
                ) : null}
                {activity.equipment_requirements ? (
                  <>
                    <br />
                    <span className="text-muted-foreground">
                      Equipment: {activity.equipment_requirements}
                    </span>
                  </>
                ) : null}
              </DetailRow>

              <DetailRow icon={ClipboardListIcon} label="Schedule and commitment">
                <ul className="flex flex-col gap-0.5">
                  {activity.practice_schedule ? <li>Practices: {activity.practice_schedule}</li> : null}
                  {activity.game_schedule ? <li>Games: {activity.game_schedule}</li> : null}
                  {campBlocks.map((block) => (
                    <li key={block.start}>
                      <span className="font-medium">{blockDatesLabel(block)}</span>
                      {block.dayCount > 1 ? ` (${block.dayCount} days)` : ""}
                      {block.hours ? `, ${block.hours}` : ""}
                      {blockSpotsLabel(block) ? (
                        <span className="block text-muted-foreground">{blockSpotsLabel(block)}</span>
                      ) : null}
                    </li>
                  ))}
                  {campHours ? <li>Daily: {campHours}</li> : null}
                  {activity.tryout_details ? <li>{activity.tryout_details}</li> : null}
                  {!hasSchedule ? (
                    <li className="text-muted-foreground">Schedule not published yet.</li>
                  ) : null}
                </ul>
              </DetailRow>

              <DetailRow icon={MapPinIcon} label="Where">
                {activity.venue_name ?? `${activity.town}, ${activity.state}`}
                {activity.venue_address ? (
                  <>
                    <br />
                    <span className="text-muted-foreground">{activity.venue_address}</span>
                  </>
                ) : null}
                {distanceLabel(activity.distance_from_hub) ? (
                  <>
                    <br />
                    <span className="text-muted-foreground">{distanceLabel(activity.distance_from_hub)}</span>
                  </>
                ) : null}
              </DetailRow>

              <DetailRow icon={BuildingIcon} label="Run by">
                <Link href={`/organizations/${activity.organization_id}`} className="font-medium hover:underline">
                  {activity.organization.name}
                </Link>
                <ul className="mt-1 flex flex-col gap-1 text-muted-foreground">
                  {activity.contact_email ? (
                    <li className="flex items-center gap-1.5">
                      <MailIcon className="size-3.5" aria-hidden="true" />
                      <a href={`mailto:${activity.contact_email}`} className="hover:text-foreground hover:underline">
                        {activity.contact_email}
                      </a>
                      {activity.contact_name ? ` (${activity.contact_name})` : ""}
                    </li>
                  ) : null}
                  {activity.organization.phone ? (
                    <li className="flex items-center gap-1.5">
                      <PhoneIcon className="size-3.5" aria-hidden="true" />
                      {activity.organization.phone}
                    </li>
                  ) : null}
                </ul>
              </DetailRow>
            </dl>
            <RegisterCta activity={activity} now={now} placement="inline" className="mt-4" />
          </section>

          <section
            aria-labelledby="source-heading"
            className="rounded-2xl border border-border bg-secondary/60 p-5"
          >
            <h2 id="source-heading" className="mb-2 flex items-center gap-2 font-display text-base font-bold">
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              Where this information came from
            </h2>
            {isDemoListing(activity) ? (
              <p className="text-sm font-medium text-foreground">
                This is a demo listing seeded for the launch region &mdash; it does not represent a
                real program, and there is no source to verify it against yet.
              </p>
            ) : (
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">Source</dt>
                  <dd>
                    <a
                      href={activity.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
                    >
                      {sourceHost(activity.source_url)}
                      <ExternalLinkIcon className="size-3" aria-hidden="true" />
                    </a>
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">Organization</dt>
                  <dd className="font-medium">{activity.organization.name}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">Listing updated</dt>
                  <dd className="font-medium">{freshnessLabel(activity, now)}</dd>
                </div>
              </dl>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Sign Up Vermont is a directory, not the organizer. Always confirm details on the
              organization&apos;s own page before you pay &mdash; and tell us if something looks off.
            </p>
            <div className="mt-2 -ml-2 flex flex-wrap items-center gap-1">
              <ReportDialog
                activityTitle={activity.title}
                programId={activity.program_id}
                offeringId={activity.id}
              />
              <Button
                render={<Link href={`/activities/${activity.slug}/suggest-edit`} />}
                nativeButton={false}
                variant="ghost"
                size="sm"
              >
                <PencilLineIcon data-icon="inline-start" />
                Suggest an edit
              </Button>
            </div>
          </section>

          {similar.length > 0 ? (
            <section aria-labelledby="similar-heading">
              <SectionHeading
                title={`Other ${activity.sport.name.toLowerCase()} programs`}
                className="mb-4"
              />
              <h2 id="similar-heading" className="sr-only">
                Similar activities
              </h2>
              <ul className="grid gap-4 [&>li]:min-w-0">
                {similar.map((item) => (
                  <li key={item.id}>
                    <ActivityCard activity={item} now={now} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>

        {/* Registration rail */}
        <aside className="lg:sticky lg:top-20 lg:h-fit">
          <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-col gap-2">
              <CustomerStatusPill state={status} className="w-fit" />
              {statusDetail ? (
                <p className="font-display text-lg leading-snug font-bold text-pretty">{statusDetail}</p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {cost}
                {activity.capacity ? ` \u00b7 ${activity.capacity} spots` : ""}
              </p>
            </div>

            {isDemoListing(activity) ? (
              <Button size="lg" disabled>
                No registration &mdash; demo listing
              </Button>
            ) : canRegister && activity.registration_url ? (
              <RegistrationHandoffButton
                href={activity.registration_url}
                handoff={buildHandoffProps(activity, {
                  ctaLabel: "Register",
                  ctaLocation: "activity_detail_primary",
                  status: analyticsStatus,
                })}
                size="lg"
              >
                Register
                <ExternalLinkIcon data-icon="inline-end" />
              </RegistrationHandoffButton>
            ) : status !== "closed" && activity.source_url ? (
              <RegistrationHandoffButton
                href={activity.source_url}
                handoff={buildHandoffProps(activity, {
                  ctaLabel: "View program page",
                  ctaLocation: "activity_detail_source",
                  status: analyticsStatus,
                })}
                size="lg"
                variant="outline"
              >
                View program page
                <ExternalLinkIcon data-icon="inline-end" />
              </RegistrationHandoffButton>
            ) : (
              <Button size="lg" disabled>
                {status === "closed"
                  ? "Registration closed"
                  : status === "coming_up"
                    ? "Registration not open yet"
                    : "No link available yet"}
              </Button>
            )}

            {!isDemoListing(activity) && !activity.registration_url && status !== "closed" && activity.source_url ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                We don&apos;t have a direct signup link yet &mdash; this opens the organization&apos;s
                program page, where you can find how to register.
              </p>
            ) : null}

            {/* R1: an "email me when registration opens" offer contradicts a confirmed-open session. */}
            {canRegister ? null : (
              <>
                <Separator />
                <ActivityActions
                  activityTitle={activity.title}
                  programId={activity.program_id}
                  layout="stack"
                />
              </>
            )}

            <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">
              Registration happens on {activity.registration_provider ?? activity.organization.name}
              &apos;s site. Sign Up Vermont never collects payment or personal details.
            </p>
          </div>
        </aside>
      </div>

      <RegisterCta activity={activity} now={now} placement="sticky" />
    </div>
  )
}
