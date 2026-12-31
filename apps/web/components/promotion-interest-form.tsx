"use client"

import Link from "next/link"
import { useRef, useState, useTransition } from "react"
import { CheckCircle2Icon } from "lucide-react"
import { submitPromotionInterest, type PromotionInterestInput } from "@/app/for-organizations/actions"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { PROGRAM_TYPES, PROMOTION_INTERESTS } from "@/lib/promotion-interest"
import { newRequestId, trackProviderCompletion } from "@/lib/provider-analytics"

type FieldErrors = Partial<Record<keyof PromotionInterestInput, string>>

const MESSAGE_LIMIT = 1000

export function PromotionInterestForm() {
  const formRef = useRef<HTMLFormElement>(null)
  const requestId = useRef<string>("")
  const [interests, setInterests] = useState<string[]>([])
  const [consent, setConsent] = useState(false)
  const [messageLength, setMessageLength] = useState(0)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [pending, startTransition] = useTransition()

  function toggleInterest(value: string, checked: boolean) {
    setInterests((current) => (checked ? [...current, value] : current.filter((item) => item !== value)))
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    // One ID per attempt-until-success, so a retry after a network failure is
    // recognized server-side as the same request rather than a second inquiry.
    if (!requestId.current) requestId.current = newRequestId()

    const input: PromotionInterestInput = {
      requestId: requestId.current,
      contactName: String(data.get("contactName") ?? ""),
      organizationName: String(data.get("organizationName") ?? ""),
      email: String(data.get("email") ?? ""),
      website: String(data.get("website") ?? ""),
      programType: String(data.get("programType") ?? ""),
      message: String(data.get("message") ?? ""),
      fax: String(data.get("fax") ?? ""),
      interests,
      consent,
    }

    startTransition(async () => {
      setFormError(null)
      try {
        const result = await submitPromotionInterest(input)
        if (!result.ok) {
          setFieldErrors(result.fieldErrors ?? {})
          setFormError(result.error)
          const firstInvalid = Object.keys(result.fieldErrors ?? {})[0]
          if (firstInvalid) {
            formRef.current?.querySelector<HTMLElement>(`[data-field="${firstInvalid}"]`)?.focus()
          }
          return
        }
        setFieldErrors({})
        if (!result.duplicate) {
          trackProviderCompletion(requestId.current, "sponsorship_interest_submitted", {
            placement: "organizations_promotion",
            page_type: "for_organizations",
            intent: "promotion_interest",
          })
        }
        setSubmitted(true)
      } catch {
        setFormError("We couldn't reach the server. Your details are still here. Please try again.")
      }
    })
  }

  if (submitted) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6 text-card-foreground"
      >
        <CheckCircle2Icon className="size-6 text-primary" aria-hidden="true" />
        <p className="font-display text-lg font-bold">Thanks for your interest.</p>
        <p className="leading-relaxed text-muted-foreground">
          We&apos;ll follow up with information on future promotional options. No commitment or payment is
          required.
        </p>
      </div>
    )
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={formError ? "promotion-form-error" : undefined}
      className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 text-card-foreground sm:p-6"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field data-invalid={!!fieldErrors.contactName}>
          <FieldLabel htmlFor="promo-contact-name">Contact name</FieldLabel>
          <Input
            id="promo-contact-name"
            name="contactName"
            data-field="contactName"
            autoComplete="name"
            required
            maxLength={120}
            aria-invalid={!!fieldErrors.contactName}
          />
          {fieldErrors.contactName && <FieldError>{fieldErrors.contactName}</FieldError>}
        </Field>
        <Field data-invalid={!!fieldErrors.organizationName}>
          <FieldLabel htmlFor="promo-organization">Organization or camp name</FieldLabel>
          <Input
            id="promo-organization"
            name="organizationName"
            data-field="organizationName"
            autoComplete="organization"
            required
            maxLength={160}
            aria-invalid={!!fieldErrors.organizationName}
          />
          {fieldErrors.organizationName && <FieldError>{fieldErrors.organizationName}</FieldError>}
        </Field>
        <Field data-invalid={!!fieldErrors.email}>
          <FieldLabel htmlFor="promo-email">Business email</FieldLabel>
          <Input
            id="promo-email"
            name="email"
            type="email"
            data-field="email"
            autoComplete="email"
            required
            maxLength={254}
            aria-invalid={!!fieldErrors.email}
          />
          {fieldErrors.email && <FieldError>{fieldErrors.email}</FieldError>}
        </Field>
        <Field data-invalid={!!fieldErrors.website}>
          <FieldLabel htmlFor="promo-website">
            Website <span className="font-normal text-muted-foreground">(optional)</span>
          </FieldLabel>
          <Input
            id="promo-website"
            name="website"
            type="url"
            data-field="website"
            inputMode="url"
            placeholder="https://"
            maxLength={500}
            aria-invalid={!!fieldErrors.website}
          />
          {fieldErrors.website && <FieldError>{fieldErrors.website}</FieldError>}
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor="promo-program-type">
          Program type <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <select
          id="promo-program-type"
          name="programType"
          defaultValue=""
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">Choose one</option>
          {PROGRAM_TYPES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>

      <FieldSet data-invalid={!!fieldErrors.interests}>
        <FieldLegend variant="label">What would be useful to you?</FieldLegend>
        <FieldDescription>Choose one or more.</FieldDescription>
        <div className="grid gap-3 sm:grid-cols-2">
          {PROMOTION_INTERESTS.map((option, index) => (
            <label
              key={option.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 py-2 text-sm has-[[data-checked]]:border-primary"
            >
              <Checkbox
                checked={interests.includes(option.value)}
                onCheckedChange={(checked) => toggleInterest(option.value, checked === true)}
                aria-invalid={!!fieldErrors.interests}
                {...(index === 0 ? { "data-field": "interests" } : {})}
              />
              {option.label}
            </label>
          ))}
        </div>
        {fieldErrors.interests && <FieldError>{fieldErrors.interests}</FieldError>}
      </FieldSet>

      <Field data-invalid={!!fieldErrors.message}>
        <FieldLabel htmlFor="promo-message">
          Message <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <Textarea
          id="promo-message"
          name="message"
          data-field="message"
          rows={3}
          maxLength={MESSAGE_LIMIT}
          onChange={(event) => setMessageLength(event.target.value.length)}
          aria-describedby="promo-message-count"
          aria-invalid={!!fieldErrors.message}
        />
        <FieldDescription id="promo-message-count">
          {messageLength}/{MESSAGE_LIMIT} characters. Please don&apos;t include details about children.
        </FieldDescription>
        {fieldErrors.message && <FieldError>{fieldErrors.message}</FieldError>}
      </Field>

      <div className="sr-only" aria-hidden="true">
        <label htmlFor="promo-fax">Leave this field empty</label>
        <input id="promo-fax" name="fax" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <Field orientation="horizontal" data-invalid={!!fieldErrors.consent}>
        <Checkbox
          id="promo-consent"
          checked={consent}
          onCheckedChange={(checked) => setConsent(checked === true)}
          data-field="consent"
          aria-invalid={!!fieldErrors.consent}
          aria-describedby={fieldErrors.consent ? "promo-consent-error" : undefined}
        />
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="promo-consent" className="font-normal leading-relaxed">
            Sign Up Vermont will use these details to respond to your request about promotional opportunities.
            This does not subscribe you to our newsletter or create a paid commitment.
          </FieldLabel>
          <Link href="/privacy" className="w-fit text-sm text-primary underline underline-offset-4">
            Privacy notice
          </Link>
          {fieldErrors.consent && <FieldError id="promo-consent-error">{fieldErrors.consent}</FieldError>}
        </div>
      </Field>

      {formError && (
        <p id="promotion-form-error" role="alert" className="text-sm font-medium text-destructive">
          {formError}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="h-12 w-full sm:w-fit">
        {pending ? "Sending..." : "Send my interest"}
      </Button>
    </form>
  )
}
