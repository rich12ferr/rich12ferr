import Link from "next/link"
import { Suspense } from "react"
import { ArrowDownIcon, ArrowRightIcon, BellIcon, CalendarDaysIcon, PlusIcon, TentIcon } from "lucide-react"
import { CAMPS_ENRICHMENT_SPORT_SLUG } from "@openplay/core"
import { ActivityCard } from "@/components/activity-card"
import { CalendarEventRow } from "@/components/calendar-event-row"
import { FeaturedImpression } from "@/components/featured-impression"
import { GuidedSearch } from "@/components/home/guided-search"
import { OpenNearYou, OpenNearYouSkeleton } from "@/components/home/open-near-you"
import { RegistrationCalendar } from "@/components/home/registration-calendar"
import { HomepageEngagementTracker } from "@/components/homepage-engagement-tracker"
import { NewsletterCta } from "@/components/newsletter-cta"
import { SeasonMarker } from "@/components/season-marker"
import { SectionHeading } from "@/components/section-heading"
import { SportMarker } from "@/components/sport-marker"
import { TrackView } from "@/components/track-view"
import { WeeklyStoryCard } from "@/components/weekly-story-card"
import { Button } from "@/components/ui/button"
import {
  allActivities,
  currentWeeklyEdition,
  featuredActivities,
  organizationSummaries,
  recentlyOpened,
  seasonLabels,
  seasonStartsInCurrentMonth,
  sportSummaries,
  upcomingSeasonCounts,
} from "@/lib/queries"
import { guidedSearchIndex, registrationCalendar } from "@/lib/home-modules"

/**
 * Registration status and "checked N days ago" are computed from the current
 * time, so this page must not be frozen at build time. Re-rendered at most
 * every 5 minutes — well inside the day-level granularity of a deadline.
 */
export const revalidate = 300

export default async function HomePage() {
  const now = new Date()
  // Youth is the priority scope for every homepage count and browse list
  // (PRD: youth-only is the default). Family/adult programs stay reachable
  // through the search page's audience filter.
  const YOUTH = ["youth"]
  // Issued together: these six reads are independent, so serialising them would
  // add six round trips to the database for no reason.
  const [calendar, opened, allSportRows, seasons, all, orgRows, weeklyEdition, featured] = await Promise.all([
    registrationCalendar(now, YOUTH),
    recentlyOpened(now),
    sportSummaries(now, YOUTH),
    upcomingSeasonCounts(now, YOUTH),
    allActivities(YOUTH),
    organizationSummaries(now, YOUTH),
    currentWeeklyEdition(),
    featuredActivities({ now }),
  ])
  const total = all.length
  const orgCount = orgRows.length
  const openNowTotal = allSportRows.reduce((sum, row) => sum + row.openNow, 0)
  // Camps have their own hub at /camps, so the catch-all camp "sport" is not a sport tile.
  const sportRows = allSportRows.filter(({ sport }) => sport.slug !== CAMPS_ENRICHMENT_SPORT_SLUG)
  // Never manufacture stories to fill the module — show only the stories an
  // editor actually marked featured (rank 1-3), and hide the section
  // entirely once there is no published edition at all.
  const featuredStories = (weeklyEdition?.stories ?? [])
    .filter((story) => story.featuredRank !== null)
    .sort((a, b) => (a.featuredRank ?? 0) - (b.featuredRank ?? 0))
  // The module stays at three cards: when a listing is flagged Featured, it
  // takes the third slot and the stories give it room.
  const featuredActivity = featured[0] ?? null
  const weeklyStories = featuredStories.slice(0, featuredActivity ? 2 : 3)
  // Only queried on the empty path — the common case (deadlines exist) never
  // pays for this extra read.
  const calendarEmpty = calendar.closingThisWeek.length === 0 && calendar.openingSoon.length === 0
  const monthStarts = calendarEmpty ? await seasonStartsInCurrentMonth(now) : []
  const guidedEntries = guidedSearchIndex(all, now)
  const campRow = allSportRows.find(({ sport }) => sport.slug === CAMPS_ENRICHMENT_SPORT_SLUG)
  const interests = [
    ...(campRow ? [{ value: campRow.sport.slug, label: "Camps" }] : []),
    ...[...sportRows]
      .sort((a, b) => b.total - a.total)
      .slice(0, 8)
      .map(({ sport }) => ({ value: sport.slug, label: sport.name })),
  ]
  const seasonOptions = seasons.map(({ season }) => ({ value: season, label: seasonLabels[season] }))
  const monthLabel = now.toLocaleDateString("en-US", { month: "long", year: "numeric" })

  return (
    <div className="flex flex-col">
      <TrackView discoveryOrigin="homepage" />
      <HomepageEngagementTracker />
      {/* Hero — mission-led typography on a forest-green gradient. Native text, no media,
          so nothing heavy sits in the homepage loading path. */}
      <section className="relative isolate flex items-center overflow-hidden border-b border-border bg-gradient-to-br from-forest to-forest-deep text-forest-foreground">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:gap-7 sm:px-6 sm:py-12 lg:py-14">
          <div className="flex max-w-3xl flex-col gap-4 sm:gap-5">
            <h1 className="font-display text-[2rem] leading-[1.08] font-extrabold tracking-tight text-balance text-forest-foreground sm:text-5xl sm:leading-[1.04] lg:text-6xl">
              Every child deserves a chance to <span className="text-highlight">discover what moves them.</span>
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-pretty text-forest-foreground/90 sm:text-lg">
              To explore new interests, build confidence, develop teamwork, make friends and feel a sense of{" "}
              <span className="font-semibold text-highlight">belonging</span>. We&apos;re here to help Vermont
              families find those opportunities,{" "}
              <span className="font-semibold text-highlight">
                regardless of ability, experience or who they know.
              </span>
            </p>
          </div>

          <GuidedSearch entries={guidedEntries} interests={interests} seasons={seasonOptions} />
        </div>
      </section>

      {/* Directory stats — moved below the search so the hero leads with the search itself */}
      <section className="w-full bg-[#F5B642]">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-semibold text-neutral-900">
            {openNowTotal > 0 ? (
              <Link
                href="/search?status=open"
                className="inline-flex items-center gap-1.5 underline decoration-neutral-900/40 underline-offset-4 hover:decoration-neutral-900"
              >
                {openNowTotal} open now
                <ArrowRightIcon className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            <a
              href="#closing-soon"
              className="inline-flex items-center gap-1.5 underline decoration-neutral-900/40 underline-offset-4 hover:decoration-neutral-900"
            >
              Closing soon
              <ArrowDownIcon className="size-3.5" aria-hidden="true" />
            </a>
          </div>
          <p className="text-sm leading-relaxed text-pretty text-neutral-900">
            {total} youth programs from {orgCount} local schools, rec departments, leagues, and clubs.
          </p>
        </div>
      </section>

      <Suspense fallback={<OpenNearYouSkeleton />}>
        <OpenNearYou now={now} />
      </Suspense>

      {/* Deadlines — the signature section */}
      <section
        id="closing-soon"
        data-home-section="closing_soon"
        className="mx-auto w-full max-w-6xl scroll-mt-4 px-4 py-12 sm:px-6"
      >
        <SectionHeading
          eyebrow="Don't miss these"
          title="Registration calendar"
          description="Deadlines this week and signups opening this month. Tap Remind me and we'll email you."
          action={
            <Button render={<Link href="/calendar" />} nativeButton={false} variant="outline" size="sm">
              <CalendarDaysIcon data-icon="inline-start" />
              Full calendar
            </Button>
          }
        />
        {!calendarEmpty ? (
          <RegistrationCalendar
            closingThisWeek={calendar.closingThisWeek}
            openingSoon={calendar.openingSoon}
            now={now}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
              No deadlines this week and nothing opening in the next 30 days. Check the{" "}
              <Link href="/calendar" className="font-medium text-foreground underline underline-offset-4">
                full calendar
              </Link>{" "}
              for what&apos;s ahead.
            </p>
            {monthStarts.length > 0 ? (
              <div className="flex flex-col gap-3">
                <h3 className="font-display text-lg font-bold tracking-tight">{monthLabel}</h3>
                <ul className="flex flex-col gap-2">
                  {monthStarts.map((event) => (
                    <li key={event.id}>
                      <CalendarEventRow event={event} now={now} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Recently opened */}
      {opened.length > 0 ? (
        <section data-home-section="newly_open" className="border-y border-border bg-secondary/60">
          <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
            <SectionHeading
              eyebrow="Just opened"
              title="Newly open registration"
              description="Programs that started accepting signups in the last three weeks."
            />
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {opened.map((activity) => (
                <li key={activity.id}>
                  <ActivityCard activity={activity} now={now} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {/* What's happening around Vermont — timely editorial context, not a blog. */}
      {weeklyStories.length > 0 || featuredActivity ? (
        <section data-home-section="weekly_stories" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
          <SectionHeading
            title="What's happening around Vermont"
            description="New programs, registration openings, and deadlines worth knowing about this week."
            action={
              <Button render={<Link href="/this-week" />} nativeButton={false} variant="outline" size="sm">
                View this week&apos;s full update
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            }
          />
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {weeklyStories.map((story) => (
              <li key={story.id}>
                <WeeklyStoryCard story={story} />
              </li>
            ))}
            {featuredActivity ? (
              <li>
                <FeaturedImpression
                  offeringId={featuredActivity.id}
                  organizationId={featuredActivity.organization_id}
                  surface="homepage"
                  className="h-full"
                >
                  <ActivityCard activity={featuredActivity} now={now} placement="featured" className="h-full" />
                </FeaturedImpression>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {/* Weekly digest — the newsletter opt-in, TLDR-style. */}
      <section data-home-section="newsletter" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        <NewsletterCta
          source="homepage"
          eyebrow="Free weekly email"
          title="The week in Vermont youth activities, in five minutes."
          description="Bite-sized summaries of new programs, registration openings, and deadlines. One email a week, one-click unsubscribe."
        />
      </section>

      {/* Browse by sport */}
      <section data-home-section="by_sport" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
        <SectionHeading
          eyebrow="Browse"
          title="By sport"
          action={
            <Button render={<Link href="/sports" />} nativeButton={false} variant="ghost" size="sm">
              All sports
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          }
        />
        <Link
          href="/camps"
          className="mb-3 flex min-h-11 items-center gap-3 rounded-xl border border-border bg-secondary p-3.5 transition-colors hover:border-ring hover:bg-accent/50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <TentIcon className="size-5" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="font-display text-sm font-bold">Looking for camps?</span>
            <span className="text-xs text-muted-foreground text-pretty">
              School-vacation and summer camps, year-round, by date, age and town
            </span>
          </span>
          <ArrowRightIcon className="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sportRows.map(({ sport, total: count, openNow }) => (
            <li key={sport.id}>
              <Link
                href={`/sports/${sport.slug}`}
                className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-ring hover:bg-accent/50"
              >
                <SportMarker slug={sport.slug} name={sport.name} size="sm" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-display text-sm font-bold">{sport.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {count} {count === 1 ? "program" : "programs"}
                    {openNow > 0 ? ` \u00b7 ${openNow} open now` : ""}
                  </span>
                </span>
                <ArrowRightIcon className="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Seasons */}
      <section data-home-section="by_season" className="border-t border-border bg-secondary/60">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
          <SectionHeading eyebrow="Plan ahead" title="By season" />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {seasons.map(({ season, total: count, openNow }) => (
              <li key={season}>
                <Link
                  href={`/search?season=${season}`}
                  className="flex h-full items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-ring hover:bg-accent/50"
                >
                  <SeasonMarker season={season} />
                  <span className="flex flex-col gap-1">
                    <span className="font-display text-lg font-bold">{seasonLabels[season]}</span>
                    <span className="text-sm text-muted-foreground">
                      {count} {count === 1 ? "program" : "programs"}
                    </span>
                    {openNow > 0 ? (
                      <span className="mt-1 w-fit rounded-full bg-open px-2 py-0.5 text-xs font-semibold text-open-foreground">
                        {openNow} open now
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Trust + contribute */}
      <section data-home-section="trust_and_contribute" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-6">
            <h3 className="font-display text-lg font-bold">Where this comes from</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Every listing shows its original source and when we last checked it. Sign Up Vermont never
              handles registration or payment &mdash; you always finish on the organization&apos;s own
              site.
            </p>
            <Link
              href="/about"
              className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4"
            >
              How Sign Up Vermont works
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-6">
            <h3 className="font-display text-lg font-bold">Get signup alerts</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Get an email when registration opens for a sport you care about, and a reminder before the
              deadline closes.
            </p>
            <Button
              render={<Link href="/alerts" />}
              nativeButton={false}
              variant="outline"
              size="sm"
              className="mt-2 w-fit"
            >
              <BellIcon data-icon="inline-start" />
              Get signup alerts
            </Button>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-6">
            <h3 className="font-display text-lg font-bold">Know a program we&apos;re missing?</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Coaches and parents keep this directory honest. Send us a program and we&apos;ll verify it
              before it goes live.
            </p>
            <Button
              render={<Link href="/submit" />}
              nativeButton={false}
              variant="outline"
              size="sm"
              className="mt-2 w-fit"
            >
              <PlusIcon data-icon="inline-start" />
              Submit an activity
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
