"use server"

import { createSubmission, recentSubmissionsByEmail } from "@openplay/db"
import { activityBySlug } from "@/lib/queries"

export type SubmitActivityInput = {
  organizationName: string
  sportName?: string
  programName: string
  eligibility?: string
  registrationDates?: string
  registrationUrl?: string
  sourceUrl: string
  comments?: string
  submitterEmail: string
  /** Provider flow additions. All optional so the plain community form is unchanged. */
  intent?: "new_listing" | "update_listing"
  context?: "camp"
  existingListingUrl?: string
  sessionDates?: string
  requestId?: string
}

export type SubmitActivityResult = { ok: true; duplicate?: boolean } | { ok: false; error: string }

const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/
const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000
const ALLOWED_LISTING_HOSTS = new Set(["signupvermont.com", "www.signupvermont.com", "localhost"])

function clip(value: string | undefined, max: number) {
  return value?.trim().slice(0, max) || ""
}

/**
 * Accepts only a link to one of our own listing pages and returns its slug.
 * Anything else is rejected so the update queue never stores arbitrary URLs as
 * a reference to a canonical program.
 */
function listingSlugFrom(raw: string): string | null {
  try {
    const url = new URL(raw)
    const hostAllowed =
      ALLOWED_LISTING_HOSTS.has(url.hostname) ||
      url.hostname.endsWith(".vercel.app") ||
      url.hostname.endsWith(".vusercontent.net")
    if (!hostAllowed) return null
    const match = url.pathname.match(/^\/activities\/([A-Za-z0-9_-]{1,160})\/?$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

/**
 * Validates and persists a community submission.
 *
 * Client-side validation already blocks empty required fields, but a public
 * form is reachable without JavaScript-driven checks (disabled JS, direct
 * POST, a future non-browser client), so the required fields are re-checked
 * here before anything is written.
 *
 * Update requests never modify the canonical program. They enter the same
 * pending-review queue, tagged with the program they refer to.
 */
export async function submitActivity(input: SubmitActivityInput): Promise<SubmitActivityResult> {
  const isUpdate = input.intent === "update_listing"
  const submitterEmail = clip(input.submitterEmail, 254)
  let organizationName = clip(input.organizationName, 160)
  let programName = clip(input.programName, 200)
  let sourceUrl = clip(input.sourceUrl, 500)
  const sessionDates = clip(input.sessionDates, 300)
  const requestId = input.requestId && REQUEST_ID_PATTERN.test(input.requestId) ? input.requestId : null
  let listingReference = ""

  if (!submitterEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
    return { ok: false, error: "That email address does not look right." }
  }

  if (isUpdate) {
    const slug = listingSlugFrom(clip(input.existingListingUrl, 500))
    if (!slug) {
      return { ok: false, error: "Paste the link to your listing on Sign Up Vermont (it contains /activities/)." }
    }
    const activity = await activityBySlug(slug)
    if (!activity) {
      return { ok: false, error: "We couldn't find that listing. Check the link and try again." }
    }
    organizationName = organizationName || activity.organization.name
    programName = programName || activity.title
    sourceUrl = sourceUrl || clip(input.existingListingUrl, 500)
    listingReference = `Update for existing listing: /activities/${slug} (program "${activity.title}")`
  } else if (!organizationName || !programName || !sourceUrl) {
    return { ok: false, error: "A few required fields are still empty." }
  }

  try {
    new URL(sourceUrl)
  } catch {
    return { ok: false, error: "The source link needs to be a valid URL." }
  }

  const requestMarker = requestId ? `[request:${requestId}]` : ""
  if (requestId) {
    const recent = await recentSubmissionsByEmail(submitterEmail, new Date(Date.now() - DEDUPE_WINDOW_MS))
    if (recent.some((row) => row.comments?.includes(requestMarker))) {
      return { ok: true, duplicate: true }
    }
  }

  const reviewerNotes = [
    listingReference,
    input.context === "camp" ? "Context: camp" : "",
    sessionDates ? `Session dates: ${sessionDates}` : "",
    clip(input.comments, 1000),
    requestMarker,
  ].filter(Boolean)

  try {
    await createSubmission({
      organizationName,
      sportName: clip(input.sportName, 80) || null,
      programName,
      eligibility: clip(input.eligibility, 120) || null,
      registrationDates: clip(input.registrationDates, 200) || null,
      registrationUrl: clip(input.registrationUrl, 500) || null,
      sourceUrl,
      comments: reviewerNotes.length ? reviewerNotes.join("\n") : null,
      submitterEmail,
    })
    return { ok: true }
  } catch (error) {
    console.error("[v0] Failed to save submission:", error)
    return { ok: false, error: "Something went wrong saving your submission. Please try again." }
  }
}
