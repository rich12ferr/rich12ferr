import { ArrowRightIcon } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { ProviderCtaLink, ProviderPageView } from "@/components/provider-cta-link"
import { PromotionInterestForm } from "@/components/promotion-interest-form"
import { cn } from "@/lib/utils"

export const metadata = {
  title: "For organizations",
  description:
    "List your Vermont camp or youth program on Sign Up Vermont for free, send us your 2027 dates, and reach parents while they are deciding.",
}

const OPPORTUNITIES = [
  {
    title: "Seasonal camp guide feature",
    body: "A disclosed feature in a seasonal guide families use while planning summer.",
  },
  {
    title: "Newsletter sponsorship",
    body: "A clearly labeled mention in the family newsletter during planning season.",
  },
  {
    title: "Social media promotion",
    body: "A disclosed post sharing what makes your camp or program special.",
  },
]

export default function ForOrganizationsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-16 px-4 py-10 sm:px-6 sm:py-16">
      <ProviderPageView />

      <section id="camps" className="flex scroll-mt-24 flex-col gap-6" aria-labelledby="for-orgs-heading">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">For organizations</p>
        <h1
          id="for-orgs-heading"
          className="font-display text-3xl font-extrabold tracking-tight text-balance sm:text-5xl"
        >
          Reach Vermont parents when they&apos;re deciding. Free.
        </h1>
        <div className="flex max-w-prose flex-col gap-4 leading-relaxed text-muted-foreground">
          <p className="text-pretty">
            Sign Up Vermont is the directory where Vermont parents search for youth activities by sport, grade,
            and ZIP — and where they find out before registration closes. Listing your camps and programs is free
            and takes about two minutes.
          </p>
          <p className="text-pretty">
            What you get: your programs in front of parents searching right now, an &apos;Organization
            verified&apos; badge once you confirm your details, and listing views you can actually see. Claim your
            listing any time to update details yourself.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <ProviderCtaLink
            href="/submit?intent=new_listing&context=camp"
            event="provider_listing_cta_clicked"
            placement="organizations_hero"
            pageType="for_organizations"
            intent="new_listing"
            className={cn(buttonVariants({ size: "lg" }), "h-12 w-full text-base sm:w-fit")}
          >
            Get my camp listed (free)
            <ArrowRightIcon data-icon="inline-end" />
          </ProviderCtaLink>
          <ProviderCtaLink
            href="#promotion-interest"
            event="sponsorship_interest_cta_clicked"
            placement="organizations_hero"
            pageType="for_organizations"
            intent="promotion_interest"
            className={cn(buttonVariants({ size: "lg", variant: "outline" }), "h-12 w-full text-base sm:w-fit")}
          >
            Explore promotion options
          </ProviderCtaLink>
        </div>
        <p className="text-sm text-muted-foreground">
          Listings are reviewed before they appear. Free listings and search ranking never depend on promotion.
        </p>
      </section>

      <section
        className="flex flex-col gap-4 rounded-xl border border-border bg-muted/40 p-5 sm:p-6"
        aria-labelledby="existing-listing-heading"
      >
        <h2 id="existing-listing-heading" className="font-display text-xl font-bold tracking-tight text-balance">
          Already listed? Send us your 2027 dates.
        </h2>
        <p className="max-w-prose leading-relaxed text-pretty text-muted-foreground">
          Paste your existing Sign Up Vermont listing link and whatever you know so far: session dates, when
          registration opens, ages, or price. Partial updates are welcome. We review every change before it
          goes live and never replace your listing automatically.
        </p>
        <ProviderCtaLink
          href="/submit?intent=update_listing&context=camp"
          event="provider_listing_update_clicked"
          placement="organizations_existing_listing"
          pageType="for_organizations"
          intent="update_listing"
          className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "h-11 w-full sm:w-fit")}
        >
          Send us your 2027 dates
          <ArrowRightIcon data-icon="inline-end" />
        </ProviderCtaLink>
      </section>

      <section
        id="promotion-interest"
        className="flex scroll-mt-24 flex-col gap-6"
        aria-labelledby="promotion-heading"
      >
        <div className="flex flex-col gap-3">
          <h2 id="promotion-heading" className="font-display text-2xl font-extrabold tracking-tight text-balance sm:text-3xl">
            Reach Vermont families as they plan summer.
          </h2>
          <p className="max-w-prose leading-relaxed text-pretty text-muted-foreground">
            We&apos;re exploring ways to help local camps and youth programs share what makes them special in our
            seasonal camp guide, newsletter and social channels. Let us know which opportunities would be useful
            to you. There&apos;s no charge or commitment to express interest.
          </p>
        </div>

        <ul className="grid gap-3 sm:grid-cols-3">
          {OPPORTUNITIES.map((item) => (
            <li key={item.title} className="flex flex-col gap-2 rounded-lg border border-border p-4">
              <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                Under consideration
              </span>
              <h3 className="font-semibold leading-snug">{item.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{item.body}</p>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-3">
          <h3 className="font-display text-lg font-bold">Tell us what you&apos;re interested in</h3>
          <PromotionInterestForm />
        </div>
      </section>
    </div>
  )
}
