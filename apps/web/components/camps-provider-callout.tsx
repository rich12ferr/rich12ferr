import { ArrowRightIcon } from "lucide-react"
import { ProviderCtaLink } from "@/components/provider-cta-link"

export function CampsProviderCallout() {
  return (
    <aside
      aria-labelledby="camps-provider-heading"
      className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-card p-5 text-card-foreground sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="camps-provider-heading" className="font-display text-lg font-bold text-balance">
          Run a Vermont camp?
        </h2>
        <p className="text-sm leading-relaxed text-pretty text-muted-foreground">
          List it free, or send us your 2027 session dates so families can find you.
        </p>
      </div>
      <ProviderCtaLink
        href="/for-organizations#camps"
        event="provider_camps_callout_clicked"
        placement="camps_provider_callout"
        pageType="camps"
        className="inline-flex min-h-11 w-fit shrink-0 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Get listed or update your camp
        <ArrowRightIcon className="size-4" aria-hidden="true" />
      </ProviderCtaLink>
    </aside>
  )
}
