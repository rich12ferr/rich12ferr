import type { EmailMessage } from "@openplay/db"

/**
 * Sender for the welcome email. Resend only sends from verified domains;
 * `updates.signupvt.com` is verified today, so the default uses it and routes
 * replies to Rich's real inbox. Once `signupvt.com` itself is verified in
 * Resend, set `WELCOME_FROM_EMAIL="Rich at Sign Up Vermont <rich@signupvt.com>"`.
 */
const WELCOME_FROM =
  process.env.WELCOME_FROM_EMAIL ?? "Rich at Sign Up Vermont <rich@updates.signupvt.com>"
const WELCOME_REPLY_TO = process.env.WELCOME_REPLY_TO_EMAIL ?? "rich@signupvt.com"

export function buildNewsletterWelcomeEmail(input: {
  to: string
  baseUrl: string
  unsubscribeToken: string
  resubscribed: boolean
}): EmailMessage {
  const { to, baseUrl, unsubscribeToken, resubscribed } = input
  const unsubscribeUrl = `${baseUrl}/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`
  const campsUrl = `${baseUrl}/camps`
  const searchUrl = `${baseUrl}/search`
  const alertsUrl = `${baseUrl}/alerts`

  const subject = resubscribed
    ? "Welcome back to Sign Up Vermont"
    : "Welcome to Sign Up Vermont"
  const opener = resubscribed
    ? "Welcome back, and thanks for rejoining the Sign Up Vermont newsletter."
    : "Thanks for signing up for the Sign Up Vermont newsletter. I'm glad you're here."

  const text = [
    "Hi there,",
    "",
    opener,
    "",
    "Every week I'll send you the youth activities, camps and registration deadlines worth knowing about across Vermont, so you don't miss a signup.",
    "",
    "While you wait for the first one:",
    `- Browse camps: ${campsUrl}`,
    `- Find activities near you: ${searchUrl}`,
    `- Get an alert when a specific registration opens: ${alertsUrl}`,
    "",
    "Have a program we should list, or a question? Just reply to this email. It comes straight to me.",
    "",
    "Rich",
    "Sign Up Vermont",
    "",
    "---",
    "You're getting this because this address subscribed at signupvt.com.",
    `Unsubscribe anytime (one click, no login): ${unsubscribeUrl}`,
  ].join("\n")

  const link = (href: string, label: string) =>
    `<a href="${href}" style="color:#0f5132;font-weight:600;text-decoration:underline;">${label}</a>`

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f6f5;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f5;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:#1f2a24;">
            <tr>
              <td style="background:#0b3d2a;border-radius:12px 12px 0 0;padding:24px 28px;">
                <p style="margin:0;font-size:22px;line-height:1.3;font-weight:700;color:#ffffff;">${resubscribed ? "Welcome back" : "Welcome"} to Sign Up <span style="color:#f5c518;">Vermont</span></p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;font-size:16px;line-height:1.6;">
                <p style="margin:0 0 16px;">Hi there,</p>
                <p style="margin:0 0 16px;">${opener}</p>
                <p style="margin:0 0 16px;">Every week I&apos;ll send you the youth activities, camps and registration deadlines worth knowing about across Vermont, so you don&apos;t miss a signup.</p>
                <p style="margin:0 0 8px;">While you wait for the first one:</p>
                <ul style="margin:0 0 16px;padding-left:20px;">
                  <li style="margin-bottom:6px;">${link(campsUrl, "Browse camps")}</li>
                  <li style="margin-bottom:6px;">${link(searchUrl, "Find activities near you")}</li>
                  <li>${link(alertsUrl, "Get an alert when a registration opens")}</li>
                </ul>
                <p style="margin:0 0 16px;">Have a program we should list, or a question? Just reply to this email. It comes straight to me.</p>
                <p style="margin:0;">Rich<br />Sign Up Vermont</p>
              </td>
            </tr>
            <tr>
              <td style="border-top:1px solid #e3e8e5;padding:16px 28px;font-size:13px;line-height:1.5;color:#5b6660;">
                You&apos;re getting this because this address subscribed at signupvt.com.
                <a href="${unsubscribeUrl}" style="color:#5b6660;text-decoration:underline;">Unsubscribe</a> anytime, one click, no login.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  return {
    to,
    subject,
    text,
    html,
    from: WELCOME_FROM,
    replyTo: WELCOME_REPLY_TO,
    headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
  }
}
