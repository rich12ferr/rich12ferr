// Experiment 2 (provider acquisition + promotional interest) dataLayer events.
//
// Kept separate from the newsletter Experiment 1 events so those stay
// byte-for-byte unchanged. Every parameter is a bounded enum: no names, emails,
// URLs, free text or database IDs ever reach GA.

import { pushGtmEvent } from "@/lib/gtm"

export const PROVIDER_CAMPAIGN = "provider_activation_exp2"

export type ProviderEvent =
  | "provider_page_viewed"
  | "provider_camps_callout_clicked"
  | "provider_listing_cta_clicked"
  | "provider_listing_update_clicked"
  | "provider_listing_submitted"
  | "provider_listing_update_submitted"
  | "sponsorship_interest_cta_clicked"
  | "sponsorship_interest_submitted"

export type ProviderPlacement =
  | "camps_provider_callout"
  | "organizations_hero"
  | "organizations_existing_listing"
  | "organizations_promotion"
  | "submit_form"

export type ProviderPageType = "camps" | "for_organizations" | "submit"
export type ProviderIntent = "new_listing" | "update_listing" | "promotion_interest"

const PLACEMENTS: ProviderPlacement[] = [
  "camps_provider_callout",
  "organizations_hero",
  "organizations_existing_listing",
  "organizations_promotion",
  "submit_form",
]

const ENTRY_PLACEMENT_KEY = "suv.provider.entry_placement"
const COMPLETED_KEY = "suv.provider.completed_requests"

/**
 * The first provider placement clicked this session (e.g. the /camps callout),
 * kept in sessionStorage like the rest of the analytics session context so it
 * survives client navigation without putting attribution in internal URLs.
 */
function entryPlacement(): ProviderPlacement | null {
  if (typeof window === "undefined") return null
  const stored = window.sessionStorage.getItem(ENTRY_PLACEMENT_KEY)
  return PLACEMENTS.includes(stored as ProviderPlacement) ? (stored as ProviderPlacement) : null
}

function rememberEntryPlacement(placement: ProviderPlacement) {
  if (typeof window === "undefined") return
  if (!window.sessionStorage.getItem(ENTRY_PLACEMENT_KEY)) {
    window.sessionStorage.setItem(ENTRY_PLACEMENT_KEY, placement)
  }
}

export function trackProviderEvent(
  event: ProviderEvent,
  params: {
    placement: ProviderPlacement
    page_type: ProviderPageType
    intent?: ProviderIntent
    outcome?: "submitted"
  },
) {
  if (event.endsWith("_clicked")) rememberEntryPlacement(params.placement)
  pushGtmEvent(event, {
    campaign: PROVIDER_CAMPAIGN,
    placement: params.placement,
    page_type: params.page_type,
    ...(params.intent ? { intent: params.intent } : {}),
    ...(params.outcome ? { outcome: params.outcome } : {}),
    entry_placement: entryPlacement(),
  })
}

/**
 * Fires a completion event at most once per server-accepted request. The
 * server already refuses duplicate rows; this guards the client side against
 * re-renders, double-clicks and retries resolving after the first success.
 */
export function trackProviderCompletion(
  requestId: string,
  event: Extract<
    ProviderEvent,
    "provider_listing_submitted" | "provider_listing_update_submitted" | "sponsorship_interest_submitted"
  >,
  params: { placement: ProviderPlacement; page_type: ProviderPageType; intent: ProviderIntent },
) {
  if (typeof window === "undefined") return
  const done = new Set<string>(JSON.parse(window.sessionStorage.getItem(COMPLETED_KEY) ?? "[]"))
  if (done.has(requestId)) return
  done.add(requestId)
  window.sessionStorage.setItem(COMPLETED_KEY, JSON.stringify([...done].slice(-20)))
  trackProviderEvent(event, { ...params, outcome: "submitted" })
}

export function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
