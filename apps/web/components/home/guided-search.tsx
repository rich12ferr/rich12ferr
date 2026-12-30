"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useRef, useState } from "react"
import { ArrowLeftIcon, ArrowRightIcon, SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { trackEvent } from "@/lib/analytics"
import { gradeLabel } from "@/lib/format"
import { matchGuidedSearch, type GuidedSearchEntry } from "@/lib/guided-search"
import { cn } from "@/lib/utils"

type Option = { value: string; label: string }

type Props = {
  entries: GuidedSearchEntry[]
  interests: Option[]
  seasons: Option[]
}

const STEPS = ["Who", "What", "When", "Where"] as const
const GRADES = Array.from({ length: 13 }, (_, grade) => grade)

function shortGrade(grade: number) {
  return grade === 0 ? "K" : String(grade)
}

function Chip({
  selected,
  onClick,
  children,
  className,
  label,
}: {
  selected: boolean
  onClick: () => void
  children: React.ReactNode
  className?: string
  label?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background text-foreground hover:border-ring hover:bg-accent",
        className,
      )}
    >
      {children}
    </button>
  )
}

/**
 * One question at a time — grade, interest, timing, then place — with a live
 * count of matching programs so a parent sees results forming before leaving
 * the homepage. Replaces the separate search and alert forms in the hero.
 */
export function GuidedSearch({ entries, interests, seasons }: Props) {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [grade, setGrade] = useState<number | null>(null)
  const [sport, setSport] = useState<string | null>(null)
  const [season, setSeason] = useState<string | null>(null)
  const [zip, setZip] = useState("")
  const focusReported = useRef(false)

  const result = useMemo(() => matchGuidedSearch(entries, { grade, sport, season }), [entries, grade, sport, season])

  const summary = [
    grade === null ? "Any grade" : gradeLabel(grade),
    sport === null ? "Any activity" : (interests.find((o) => o.value === sport)?.label ?? sport),
    season === null ? "Any time" : (seasons.find((o) => o.value === season)?.label ?? season),
    zip.length === 5 ? `Near ${zip}` : "Near Montpelier",
  ]

  function advance() {
    setStep((current) => Math.min(current + 1, STEPS.length - 1))
  }

  function choose<T>(setter: (value: T) => void, value: T) {
    setter(value)
    advance()
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const params = new URLSearchParams()
    if (grade !== null) params.set("grade", String(grade))
    if (sport) params.set("sport", sport)
    if (season) params.set("season", season)
    if (zip.length === 5) params.set("zip", zip)
    trackEvent("search_submitted", {
      source: "home_guided_search",
      sport,
      grade: grade === null ? null : String(grade),
      season,
      has_zip: zip.length === 5,
    })
    const query = params.toString()
    router.push(`/search${query ? `?${query}` : ""}`)
  }

  return (
    <form
      onSubmit={submit}
      onFocusCapture={() => {
        if (focusReported.current) return
        focusReported.current = true
        trackEvent("search_focused", { source: "home_guided_search" })
      }}
      aria-label="Find a youth activity"
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5"
    >
      <ol className="grid grid-cols-4 gap-1.5" aria-label="Search steps">
        {STEPS.map((name, index) => (
          <li key={name}>
            <button
              type="button"
              onClick={() => setStep(index)}
              aria-current={index === step ? "step" : undefined}
              className="flex min-h-11 w-full flex-col items-start gap-1 rounded-lg px-1 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span
                className={cn(
                  "h-1 w-full rounded-full",
                  index <= step ? "bg-primary" : "bg-muted",
                )}
                aria-hidden="true"
              />
              <span className={cn("text-xs font-semibold", index === step ? "text-foreground" : "text-muted-foreground")}>
                {name}
              </span>
              <span className="w-full truncate text-xs text-muted-foreground">{summary[index]}</span>
            </button>
          </li>
        ))}
      </ol>

      <fieldset className="flex min-h-40 flex-col gap-3">
        {step === 0 ? (
          <>
            <legend className="mb-3 font-display text-lg font-bold">What grade is your child in?</legend>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-7">
              {GRADES.map((value) => (
                <Chip
                  key={value}
                  selected={grade === value}
                  onClick={() => choose(setGrade, value)}
                  label={gradeLabel(value)}
                  className="rounded-xl px-0"
                >
                  {shortGrade(value)}
                </Chip>
              ))}
              <Chip
                selected={grade === null}
                onClick={() => choose(setGrade, null)}
                className="col-span-2 rounded-xl px-0"
              >
                Any grade
              </Chip>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <legend className="mb-3 font-display text-lg font-bold">What are they into?</legend>
            <div className="flex flex-wrap gap-2">
              <Chip selected={sport === null} onClick={() => choose(setSport, null)}>
                Anything
              </Chip>
              {interests.map((option) => (
                <Chip key={option.value} selected={sport === option.value} onClick={() => choose(setSport, option.value)}>
                  {option.label}
                </Chip>
              ))}
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <legend className="mb-3 font-display text-lg font-bold">When are you looking?</legend>
            <div className="flex flex-wrap gap-2">
              <Chip selected={season === null} onClick={() => choose(setSeason, null)}>
                Any time
              </Chip>
              {seasons.map((option) => (
                <Chip
                  key={option.value}
                  selected={season === option.value}
                  onClick={() => choose(setSeason, option.value)}
                >
                  {option.label}
                </Chip>
              ))}
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <legend className="mb-3 font-display text-lg font-bold">Where do you live?</legend>
            <label htmlFor="gs-zip" className="text-sm text-muted-foreground">
              ZIP code (optional, we&apos;ll sort by distance)
            </label>
            <Input
              id="gs-zip"
              name="zip"
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="05602"
              maxLength={5}
              value={zip}
              onChange={(event) => setZip(event.target.value.replace(/\D/g, ""))}
              className="h-11 text-base"
            />
            {result.preview.length > 0 ? (
              <div className="flex flex-col gap-2 pt-1">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Top matches</p>
                <ul className="flex flex-col gap-1.5">
                  {result.preview.map((entry) => (
                    <li key={entry.slug}>
                      <Link
                        href={`/activities/${entry.slug}`}
                        className="flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 py-2 hover:border-ring hover:bg-accent"
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-medium">{entry.title}</span>
                          <span className="truncate text-xs text-muted-foreground">{entry.organization}</span>
                        </span>
                        {entry.open ? (
                          <span className="ml-auto shrink-0 rounded-full bg-open px-2 py-0.5 text-xs font-semibold text-open-foreground">
                            Open
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className="text-sm">
          <span className="font-display text-xl font-bold tabular-nums">{result.total}</span>{" "}
          {result.total === 1 ? "program fits" : "programs fit"}
          {result.openNow > 0 ? (
            <span className="text-muted-foreground"> &middot; {result.openNow} open now</span>
          ) : null}
        </p>
        <div className="flex gap-2">
          {step > 0 ? (
            <Button type="button" variant="outline" className="h-11" onClick={() => setStep(step - 1)}>
              <ArrowLeftIcon data-icon="inline-start" />
              Back
            </Button>
          ) : null}
          {step < STEPS.length - 1 ? (
            <>
              <Button type="submit" variant="ghost" className="h-11">
                See results
              </Button>
              <Button type="button" className="h-11 flex-1 sm:flex-none" onClick={advance}>
                Next
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </>
          ) : (
            <Button type="submit" className="h-11 flex-1 sm:flex-none" disabled={result.total === 0}>
              <SearchIcon data-icon="inline-start" />
              {result.total === 0 ? "No matches" : `Show ${result.total} programs`}
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
