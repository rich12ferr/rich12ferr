import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"
import { ActivityCard } from "@/components/activity-card"
import { NearYouLocation } from "@/components/home/near-you-location"
import { SectionHeading } from "@/components/section-heading"
import { Button } from "@/components/ui/button"
import { openNearYou } from "@/lib/home-modules"

export async function OpenNearYou({ now }: { now: Date }) {
  const { results, total, widened, origin } = await openNearYou(now)
  const place = origin.source === "geo" ? "you" : origin.label
  const seeAllParams = new URLSearchParams({ status: "open", sort: "deadline" })
  if (origin.zip && origin.source === "zip") seeAllParams.set("zip", origin.zip)

  return (
    <section data-home-section="open_near_you" className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-10 sm:px-6">
      <SectionHeading
        eyebrow="Ready to register"
        title={`Open now near ${place}`}
        description={
          widened
            ? "Nothing open within 25 miles, so these are the closest open programs."
            : "Signups are open today. Soonest deadline first."
        }
        action={
          total > results.length ? (
            <Button
              render={<Link href={`/search?${seeAllParams.toString()}`} />}
              nativeButton={false}
              variant="outline"
              size="sm"
            >
              See all {total}
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          ) : null
        }
        className="mb-0"
      />
      <NearYouLocation label={origin.source === "geo" ? "your location" : origin.label} />
      {results.length > 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {results.map((activity) => (
            <li key={activity.id}>
              <ActivityCard activity={activity} eligibilityNote={activity.eligibilityNote} now={now} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Nothing is open for registration right now. The{" "}
          <a href="#closing-soon" className="font-medium text-foreground underline underline-offset-4">
            registration calendar
          </a>{" "}
          shows what opens next.
        </p>
      )}
    </section>
  )
}

export function OpenNearYouSkeleton() {
  return (
    <section aria-busy="true" className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-10 sm:px-6">
      <span className="sr-only">Loading programs open near you</span>
      <div className="h-4 w-28 animate-pulse rounded bg-muted" />
      <div className="h-7 w-64 animate-pulse rounded bg-muted" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {[0, 1].map((key) => (
          <div key={key} className="h-56 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
    </section>
  )
}
