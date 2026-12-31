export const PROMOTION_INTERESTS = [
  { value: "guide_feature", label: "Seasonal camp guide feature" },
  { value: "newsletter_sponsorship", label: "Newsletter sponsorship" },
  { value: "social_promotion", label: "Social media promotion" },
  { value: "not_sure", label: "Not sure yet" },
] as const

export const PROGRAM_TYPES = [
  { value: "summer_camp", label: "Summer camp" },
  { value: "school_break_camp", label: "School-break camp" },
  { value: "sports_league", label: "Sports league or club" },
  { value: "recreation_department", label: "Town recreation department" },
  { value: "arts_enrichment", label: "Arts or enrichment program" },
  { value: "other", label: "Other" },
] as const

export type PromotionInterestValue = (typeof PROMOTION_INTERESTS)[number]["value"]
export type ProgramTypeValue = (typeof PROGRAM_TYPES)[number]["value"]
