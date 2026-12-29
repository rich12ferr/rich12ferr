import { formatFee } from "@/lib/registration-status"
import type { Activity, PriceTier } from "@/lib/types"

type PricedActivity = Pick<Activity, "registration_fee" | "currency" | "additional_fees" | "pricing">

const TIER_LABELS: Record<string, string> = {
  resident: "Resident",
  nonresident: "Non-resident",
  early_bird: "Early bird",
  late: "Late registration",
  late_fee: "Late fee",
  membership: "Members",
  registration: "Registration",
  tuition: "Tuition",
  program_fee: "Program fee",
  uniform: "Uniform",
  equipment: "Equipment",
  deposit: "Deposit",
  daily: "Per day",
  weekly: "Per week",
  season: "Season",
  free: "Free",
}

/** Validates the jsonb column; anything without a usable amount is dropped. */
export function parsePriceTiers(value: unknown, fallbackCurrency: string): PriceTier[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): PriceTier[] => {
    if (!item || typeof item !== "object") return []
    const raw = item as Record<string, unknown>
    const amount = typeof raw.amount === "number" ? raw.amount : Number(raw.amount)
    if (!Number.isFinite(amount) || amount < 0) return []
    const text = (key: string) => (typeof raw[key] === "string" && (raw[key] as string).trim() ? (raw[key] as string).trim() : null)
    return [
      {
        type: text("type") ?? "other",
        label: text("original_type"),
        amount,
        currency: text("currency") ?? fallbackCurrency,
        notes: text("notes"),
        deadline: text("deadline"),
      },
    ]
  })
}

/** Per-day and per-week rates must say so; a bare "$83" reads as the whole camp. */
function tierUnit(tier: PriceTier) {
  const hint = `${tier.type} ${tier.label ?? ""} ${tier.notes ?? ""}`.toLowerCase()
  if (/\b(daily|per[ _]day)\b|\/day/.test(hint)) return "/day"
  if (/\b(weekly|per[ _]week)\b|\/week/.test(hint)) return "/week"
  if (/\bper[ _]session\b|\/session/.test(hint)) return "/session"
  return ""
}

export function tierPrice(tier: PriceTier) {
  const amount = formatFee(tier.amount, tier.currency)
  return tier.amount === 0 ? amount : `${amount}${tierUnit(tier)}`
}

export function tierLabel(tier: PriceTier) {
  if (tier.type in TIER_LABELS) return TIER_LABELS[tier.type]
  if (tier.type === "other" && tier.label) return tier.label.replace(/_/g, " ")
  return tier.type === "other" ? "Other" : tier.type.replace(/_/g, " ")
}

/** Prose such as "$83 per day" that was never captured as a structured price. */
export function hasPriceInNotes(activity: Pick<Activity, "additional_fees">) {
  return /\$\s?\d/.test(activity.additional_fees ?? "")
}

/**
 * The one-line price. Never claims "not published" when a price exists in
 * tiers or notes, and never picks a figure out of prose, which may conflict.
 */
export function priceSummary(activity: PricedActivity) {
  if (activity.registration_fee !== null) return formatFee(activity.registration_fee, activity.currency)
  const tiers = activity.pricing ?? []
  const charged = tiers.filter((tier) => tier.amount > 0)
  if (charged.length) {
    const lowest = charged.reduce((min, tier) => (tier.amount < min.amount ? tier : min))
    return charged.length > 1 ? `From ${tierPrice(lowest)}` : tierPrice(lowest)
  }
  if (tiers.length) return "Free"
  if (hasPriceInNotes(activity)) return "See pricing notes"
  return null
}
