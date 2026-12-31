import { SubmitActivityForm, type SubmitIntent } from "@/components/submit-activity-form"
import { organizationOptions } from "@/lib/queries"

export const metadata = {
  title: "Submit an activity",
  description: "Know about a youth sports program or camp that is not listed? Add it to the directory.",
}

type SubmitSearchParams = Promise<Record<string, string | string[] | undefined>>

const COPY: Record<SubmitIntent | "community", { title: string; body: string }> = {
  community: {
    title: "Submit an activity",
    body: "The directory is only as complete as the community makes it. If you know about a program that is not listed, add what you know. You do not need every field, and you do not need an account.",
  },
  new_listing: {
    title: "Get your camp listed (free)",
    body: "Tell us about your camp or program. Partial details are fine. A reviewer checks every listing before it appears, and free listings never depend on promotion.",
  },
  update_listing: {
    title: "Send us your 2027 dates",
    body: "Paste the link to your existing listing and add whatever you know so far. Partial updates are welcome. A reviewer checks every change before it goes live.",
  },
}

export default async function SubmitPage({ searchParams }: { searchParams: SubmitSearchParams }) {
  const params = await searchParams
  const intent: SubmitIntent | null =
    params.intent === "new_listing" || params.intent === "update_listing" ? params.intent : null
  const context = params.context === "camp" ? "camp" : null
  const organizations = await organizationOptions()
  const copy = COPY[intent ?? "community"]

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex flex-col gap-3">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-balance">{copy.title}</h1>
        <p className="text-sm leading-relaxed text-pretty text-muted-foreground">{copy.body}</p>
      </header>

      <SubmitActivityForm organizations={organizations} intent={intent} context={context} />
    </div>
  )
}
