// GA4 is wired through the GTM container in the root layout, so events are
// pushed to `window.dataLayer`. Payloads must never carry an email address or
// any other personal data — only campaign/placement context.

type DataLayerValue = string | number | boolean | null

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[]
  }
}

const QA_FLAG_KEY = "suv.analytics.qa"

/**
 * True for anything that must stay out of adoption metrics: every non-production
 * deployment (preview, local dev) plus any production visit opened with `?qa=1`,
 * which stays flagged for the rest of the browser session.
 */
export function isTestTraffic(): boolean {
  if (typeof window === "undefined") return true
  if (process.env.NEXT_PUBLIC_VERCEL_ENV !== "production") return true
  if (new URLSearchParams(window.location.search).get("qa") === "1") {
    window.sessionStorage.setItem(QA_FLAG_KEY, "1")
  }
  return window.sessionStorage.getItem(QA_FLAG_KEY) === "1"
}

/**
 * Pushes a GA4 event. Test traffic carries `traffic_type: "internal"`, which a
 * GA4 internal-traffic data filter excludes from reporting.
 */
export function pushGtmEvent(event: string, params: Record<string, DataLayerValue>): void {
  if (typeof window === "undefined") return
  window.dataLayer = window.dataLayer ?? []
  window.dataLayer.push({
    event,
    ...params,
    ...(isTestTraffic() ? { traffic_type: "internal" } : {}),
  })
}
