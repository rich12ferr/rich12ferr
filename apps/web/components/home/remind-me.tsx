"use client"

import { createContext, useContext, useId, useState, useTransition } from "react"
import { BellIcon, CheckIcon } from "lucide-react"
import { toast } from "sonner"
import { createActivityAlert } from "@/app/alerts/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { trackEvent } from "@/lib/analytics"

type RememberedEmail = { email: string; setEmail: (email: string) => void }

const RememberedEmailContext = createContext<RememberedEmail | null>(null)

/** Shares the email typed for one reminder with every other row, so a parent types it once per visit. */
export function RemindMeProvider({ children }: { children: React.ReactNode }) {
  const [email, setEmail] = useState("")
  return <RememberedEmailContext value={{ email, setEmail }}>{children}</RememberedEmailContext>
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function RemindMe({ programId, title }: { programId: string; title: string }) {
  const remembered = useContext(RememberedEmailContext)
  const inputId = useId()
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState(false)
  const [email, setEmail] = useState(remembered?.email ?? "")
  const [pending, startTransition] = useTransition()

  function save(value: string) {
    if (!EMAIL_RE.test(value)) {
      toast.error("That email address does not look right.")
      return
    }
    startTransition(async () => {
      const result = await createActivityAlert({ email: value, programId, label: title })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      remembered?.setEmail(value)
      trackEvent("alert_created", {
        alert_type: "activity",
        sport_id: null,
        has_zip: false,
        trigger_count: null,
        source: "home_calendar",
      })
      setDone(true)
      setOpen(false)
      toast.success("Reminder set", { description: `We'll email you about ${title}.` })
    })
  }

  if (done) {
    return (
      <span className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground">
        <CheckIcon className="size-4" aria-hidden="true" />
        Reminder set
      </span>
    )
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="h-11"
        aria-label={`Remind me about ${title}`}
        disabled={pending}
        onClick={() => {
          if (remembered?.email) save(remembered.email)
          else setOpen(true)
        }}
      >
        <BellIcon data-icon="inline-start" />
        {pending ? "Saving..." : "Remind me"}
      </Button>
    )
  }

  return (
    <form
      className="flex w-full gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        save(email.trim())
      }}
    >
      <label htmlFor={inputId} className="sr-only">
        Email for a reminder about {title}
      </label>
      <Input
        id={inputId}
        type="email"
        autoComplete="email"
        required
        autoFocus
        placeholder="you@example.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className="h-11 flex-1 text-base"
      />
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? "Saving..." : "Save"}
      </Button>
    </form>
  )
}
