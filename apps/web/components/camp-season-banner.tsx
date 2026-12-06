import Link from "next/link"
import { BellRing, CalendarClock } from "lucide-react"
import { cn } from "@/lib/utils"

export type CampDatesView = "all" | "posted" | "soon"

export function CampSeasonBanner({
  year,
  postedCount,
  soonCount,
  view,
  viewHref,
}: {
  year: number
  postedCount: number
  soonCount: number
  view: CampDatesView
  viewHref: (view: CampDatesView) => string
}) {
  const options: [CampDatesView, string][] = [
    ["all", `All ${postedCount + soonCount}`],
    ["posted", `Dates posted ${postedCount}`],
    ["soon", `Coming soon ${soonCount}`],
  ]
  return (
    <section
      aria-labelledby="camp-season-heading"
      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground md:flex-row md:items-center md:justify-between md:p-5"
    >
      <div className="flex gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-upcoming text-upcoming-foreground">
          <CalendarClock size={20} aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 id="camp-season-heading" className="font-display text-lg leading-tight font-bold text-balance">
            Planning for summer {year}
          </h2>
          <p className="text-sm leading-relaxed text-pretty text-muted-foreground">
            {soonCount > 0
              ? `${soonCount} camps haven't posted ${year} dates or registration yet. They're listed from last season so you can plan ahead.`
              : `Every camp listed here has posted its ${year} dates.`}{" "}
            <Link href="#camps-newsletter" className="inline-flex items-center gap-1 font-semibold text-primary underline">
              <BellRing size={14} aria-hidden="true" />
              Get an alert when dates post
            </Link>
          </p>
        </div>
      </div>
      <nav aria-label="Filter by dates" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:shrink-0 md:pb-0">
        {options.map(([value, label]) => (
          <Link
            key={value}
            href={viewHref(value)}
            aria-current={view === value ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold whitespace-nowrap transition-colors",
              view === value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-muted",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
    </section>
  )
}
