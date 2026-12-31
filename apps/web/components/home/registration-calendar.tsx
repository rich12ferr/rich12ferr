import Link from "next/link"
import { calendarDaysAwayLabel } from "@/components/calendar-event-row"
import { RemindMe, RemindMeProvider } from "@/components/home/remind-me"
import type { CalendarEvent } from "@/lib/queries"
import { cn } from "@/lib/utils"

function CalendarItem({ event, now }: { event: CalendarEvent; now: Date }) {
  const closing = event.kind === "registration_close"
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div
          className={cn(
            "flex size-12 shrink-0 flex-col items-center justify-center rounded-lg",
            closing ? "bg-soon text-soon-foreground" : "bg-open text-open-foreground",
          )}
        >
          <span className="text-[0.625rem] leading-none font-semibold uppercase">
            {event.date.toLocaleDateString("en-US", { month: "short" })}
          </span>
          <span className="font-display text-lg leading-tight font-bold tabular-nums">{event.date.getDate()}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            href={`/activities/${event.activity.slug}`}
            className="line-clamp-2 font-medium text-pretty underline-offset-4 hover:underline"
          >
            {event.activity.title}
          </Link>
          <span className="truncate text-xs text-muted-foreground">
            {event.activity.organization.name} &middot; {closing ? "Closes" : "Opens"}{" "}
            {calendarDaysAwayLabel(event.date, now)}
          </span>
        </div>
      </div>
      <div className="sm:shrink-0">
        <RemindMe programId={event.activity.program_id} title={event.activity.title} />
      </div>
    </li>
  )
}

function CalendarGroup({ title, events, now }: { title: string; events: CalendarEvent[]; now: Date }) {
  if (events.length === 0) return null
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-display text-lg font-bold tracking-tight">{title}</h3>
      <ul className="flex flex-col gap-2">
        {events.map((event) => (
          <CalendarItem key={event.id} event={event} now={now} />
        ))}
      </ul>
    </div>
  )
}

export function RegistrationCalendar({
  closingThisWeek,
  openingSoon,
  now,
}: {
  closingThisWeek: CalendarEvent[]
  openingSoon: CalendarEvent[]
  now: Date
}) {
  return (
    <RemindMeProvider>
      <div className="grid gap-8 lg:grid-cols-2">
        <CalendarGroup title="Closes this week" events={closingThisWeek} now={now} />
        <CalendarGroup title="Opens in the next 30 days" events={openingSoon} now={now} />
      </div>
    </RemindMeProvider>
  )
}
