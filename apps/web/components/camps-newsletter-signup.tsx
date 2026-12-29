"use client"

import { useEffect, useId, useRef, useState, useTransition } from "react"
import { CheckCircle2Icon, MailIcon } from "lucide-react"
import { subscribeToNewsletterAction } from "@/app/newsletter/actions"
import { trackEvent } from "@/lib/analytics"
import { pushGtmEvent } from "@/lib/gtm"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const CONTEXT = {
  placement: "camps_top",
  campaign: "newsletter_activation_exp1",
  page_type: "camps",
} as const

export function CampsNewsletterSignup() {
  const inputId = useId()
  const errorId = useId()
  const rootRef = useRef<HTMLElement>(null)
  const viewed = useRef(false)
  const started = useRef(false)
  const completed = useRef(false)
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<null | "new" | "existing">(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    const node = rootRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !viewed.current) {
          viewed.current = true
          pushGtmEvent("newsletter_cta_viewed", CONTEXT)
          observer.disconnect()
        }
      },
      { threshold: 0.5 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  function markStarted() {
    if (started.current) return
    started.current = true
    pushGtmEvent("newsletter_signup_started", CONTEXT)
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    markStarted()
    const trimmed = email.trim()
    if (!trimmed) {
      setError("Enter your email address.")
      return
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setError("That doesn't look like a valid email address.")
      return
    }
    setError(null)

    startTransition(async () => {
      try {
        const result = await subscribeToNewsletterAction(trimmed, "camps_top")
        if (!result.ok) {
          setError(result.error)
          return
        }
        if (result.outcome === "already_subscribed") {
          setDone("existing")
          return
        }
        if (!completed.current) {
          completed.current = true
          pushGtmEvent("newsletter_signup_completed", { ...CONTEXT, outcome: result.outcome })
          trackEvent("newsletter_subscribed", { source: "camps_top", outcome: result.outcome })
        }
        setDone("new")
      } catch {
        setError("We couldn't reach the server. Check your connection and try again.")
      }
    })
  }

  return (
    <section
      ref={rootRef}
      aria-labelledby="camps-newsletter-heading"
      className="flex flex-col gap-4 rounded-2xl border border-border bg-secondary/60 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:p-6"
    >
      <div className="flex max-w-xl flex-col gap-1.5">
        <h2
          id="camps-newsletter-heading"
          className="font-display text-xl font-extrabold tracking-tight text-balance sm:text-2xl"
        >
          {"Don't miss Vermont camp signups."}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
          Get camp openings and registration deadlines in your inbox. Free, no account needed.
        </p>
      </div>

      <div className="w-full sm:max-w-md sm:shrink-0" aria-live="polite">
        {done ? (
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-open text-open-foreground">
              <CheckCircle2Icon className="size-5" aria-hidden="true" />
            </span>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {done === "new"
                ? "You're on the list. Every email has a one-click unsubscribe."
                : "You're already subscribed. Camp updates will keep coming to your inbox."}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-2">
            <label htmlFor={inputId} className="sr-only">
              Email address
            </label>
            <Input
              id={inputId}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onFocus={markStarted}
              onChange={(e) => {
                setEmail(e.target.value)
                if (error) setError(null)
              }}
              placeholder="you@example.com"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-12 border-input bg-background px-3.5 text-base shadow-sm"
            />
            {error && (
              <p id={errorId} className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending} size="lg" className="h-12 w-full">
              <MailIcon data-icon="inline-start" />
              {pending ? "Signing you up…" : "Send me camp updates"}
            </Button>
          </form>
        )}
      </div>
    </section>
  )
}
