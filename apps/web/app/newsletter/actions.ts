"use server"

import { after } from "next/server"
import {
  QA_SOURCE_PREFIX,
  sendEmail,
  subscribeToNewsletter,
  unsubscribeFromNewsletterByEmail,
  unsubscribeFromNewsletterByToken,
} from "@openplay/db"
import { buildNewsletterWelcomeEmail } from "@/lib/emails/newsletter-welcome"
import { siteUrl } from "@/lib/site-url"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type SubscribeResult =
  | { ok: true; outcome: "subscribed" | "already_subscribed" | "resubscribed" }
  | { ok: false; error: string }

/**
 * Opts an email into the weekly digest from the homepage or Alerts page.
 * Login-free by design (same as alerts), and email is re-validated here
 * because a server action is a public endpoint reachable without the form's
 * client-side checks.
 */
export async function subscribeToNewsletterAction(
  rawEmail: string,
  source?: "homepage" | "alerts_page" | "camps_page" | "camps_top",
): Promise<SubscribeResult> {
  const email = rawEmail.trim().toLowerCase()
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return { ok: false, error: "That email address does not look right." }
  }

  // Preview/dev signups and sink addresses are QA traffic: tagged so they stay
  // out of subscriber KPIs and are never included in a real issue send.
  const isTest =
    process.env.VERCEL_ENV !== "production" || /@(resend\.dev|example\.com)$/.test(email)
  const storedSource = isTest ? `${QA_SOURCE_PREFIX}${source ?? "unknown"}` : source

  try {
    const result = await subscribeToNewsletter(email, storedSource)

    // Welcome only on a genuine opt-in; a repeat submit of an active address
    // must not send a second email. Runs after the response so a slow or
    // failed send never delays or breaks the signup itself.
    if (result.status !== "already_subscribed") {
      after(async () => {
        const sent = await sendEmail(
          buildNewsletterWelcomeEmail({
            to: result.email,
            baseUrl: siteUrl(),
            unsubscribeToken: result.unsubscribeToken,
            resubscribed: result.status === "resubscribed",
          }),
        )
        if (!sent.ok) console.error("[v0] Newsletter welcome email failed:", sent.error)
      })
    }

    return { ok: true, outcome: result.status }
  } catch (error) {
    console.error("[v0] Failed to subscribe to newsletter:", error)
    return { ok: false, error: "Something went wrong. Please try again." }
  }
}

/** One-click, login-free unsubscribe from an email footer link. Idempotent. */
export async function unsubscribeNewsletterByToken(token: string): Promise<{ ok: boolean }> {
  try {
    const row = await unsubscribeFromNewsletterByToken(token)
    return { ok: row !== null }
  } catch (error) {
    console.error("[v0] Failed to unsubscribe from newsletter by token:", error)
    return { ok: false }
  }
}

/** Unsubscribe by typing an email on the Alerts page (no token in hand). */
export async function unsubscribeNewsletterByEmailAction(
  rawEmail: string,
): Promise<{ ok: boolean; error?: string }> {
  const email = rawEmail.trim().toLowerCase()
  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: "That email address does not look right." }
  }
  try {
    // A missing row means the address wasn't subscribed — report success
    // anyway so we never disclose whether a given email is on the list.
    await unsubscribeFromNewsletterByEmail(email)
    return { ok: true }
  } catch (error) {
    console.error("[v0] Failed to unsubscribe from newsletter by email:", error)
    return { ok: false, error: "Something went wrong. Please try again." }
  }
}
