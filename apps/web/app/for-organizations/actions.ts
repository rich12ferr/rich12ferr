"use server"

import { createReport, recentReportsByEmail } from "@openplay/db"
import {
  PROGRAM_TYPES as PROGRAM_TYPE_OPTIONS,
  PROMOTION_INTERESTS as INTEREST_OPTIONS,
  type PromotionInterestValue as PromotionInterest,
} from "@/lib/promotion-interest"

const PROMOTION_INTERESTS: readonly string[] = INTEREST_OPTIONS.map((option) => option.value)
const PROGRAM_TYPES: readonly string[] = PROGRAM_TYPE_OPTIONS.map((option) => option.value)

export type PromotionInterestInput = {
  requestId: string
  contactName: string
  organizationName: string
  email: string
  website?: string
  programType?: string
  interests: string[]
  message?: string
  consent: boolean
  /** Honeypot: hidden from people, filled by naive bots. */
  fax?: string
}

export type PromotionInterestResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; error: string; fieldErrors?: Partial<Record<keyof PromotionInterestInput, string>> }

const CATEGORY = "promotion_interest"
const CONSENT_TEXT_VERSION = "promotion-interest-v1"
const MAX_PER_DAY = 3
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Stores a provider's promotional interest in the shared `reports` review
 * queue under its own category, so it is reviewable in /admin/reports and
 * never touches the newsletter or alert lists. Sends no email.
 *
 * Returns `duplicate: true` (no new row) for a replayed request ID or an
 * identical inquiry from the same address within a day, so a retry can never
 * create a second inquiry or a second conversion.
 */
export async function submitPromotionInterest(input: PromotionInterestInput): Promise<PromotionInterestResult> {
  if (input.fax?.trim()) return { ok: true, duplicate: true }

  const contactName = input.contactName?.trim() ?? ""
  const organizationName = input.organizationName?.trim() ?? ""
  const email = input.email?.trim().toLowerCase() ?? ""
  const website = input.website?.trim() ?? ""
  const message = input.message?.trim() ?? ""
  const requestId = input.requestId?.trim() ?? ""
  const programType = input.programType && PROGRAM_TYPES.includes(input.programType) ? input.programType : null
  const interests = Array.from(new Set(input.interests ?? []))
    .filter((value): value is PromotionInterest => PROMOTION_INTERESTS.includes(value))
    .sort()

  const fieldErrors: Partial<Record<keyof PromotionInterestInput, string>> = {}
  if (!contactName || contactName.length > 120) fieldErrors.contactName = "Enter your name."
  if (!organizationName || organizationName.length > 160)
    fieldErrors.organizationName = "Enter your organization or camp name."
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    fieldErrors.email = "Enter a valid email address."
  if (website) {
    try {
      const url = new URL(website)
      if (!["http:", "https:"].includes(url.protocol) || website.length > 500) throw new Error()
    } catch {
      fieldErrors.website = "Enter a full website address starting with https://, or leave it blank."
    }
  }
  if (interests.length === 0) fieldErrors.interests = "Choose at least one option."
  if (message.length > 1000) fieldErrors.message = "Keep your message under 1,000 characters."
  if (!input.consent) fieldErrors.consent = "Confirm how we will use these details."
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) {
    return { ok: false, error: "Please reload the page and try again." }
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors }
  }

  try {
    const recent = await recentReportsByEmail(CATEGORY, email, new Date(Date.now() - DAY_MS))
    const signature = `Interests: ${interests.join(", ")}`
    if (recent.some((row) => row.details?.includes(`Request ID: ${requestId}`))) {
      return { ok: true, duplicate: true }
    }
    if (recent.some((row) => row.details?.includes(signature) && row.details.includes(`Organization: ${organizationName}`))) {
      return { ok: true, duplicate: true }
    }
    if (recent.length >= MAX_PER_DAY) {
      return {
        ok: false,
        error: "We already have several requests from this email today. We'll be in touch, so there's no need to resend.",
      }
    }

    const acceptedAt = new Date().toISOString()
    await createReport({
      category: CATEGORY,
      reporterEmail: email,
      entityType: "promotion_interest",
      entityId: requestId,
      details: [
        `Contact: ${contactName}`,
        `Organization: ${organizationName}`,
        `Website: ${website || "not provided"}`,
        `Program type: ${programType ?? "not provided"}`,
        signature,
        `Message: ${message || "none"}`,
        `Consent: yes (${CONSENT_TEXT_VERSION}) at ${acceptedAt}`,
        `Intent: promotion_interest · Campaign: provider_activation_exp2 · Placement: organizations_promotion`,
        `Request ID: ${requestId}`,
      ].join("\n"),
    })
    return { ok: true, duplicate: false }
  } catch (error) {
    console.error("[v0] Failed to save promotion interest:", error)
    return { ok: false, error: "We couldn't save your request. Your details are still here. Please try again." }
  }
}
