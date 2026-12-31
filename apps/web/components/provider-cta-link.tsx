"use client"

import Link from "next/link"
import { useEffect, useRef } from "react"
import {
  trackProviderEvent,
  type ProviderEvent,
  type ProviderIntent,
  type ProviderPageType,
  type ProviderPlacement,
} from "@/lib/provider-analytics"

/** A plain internal link that records one provider click event; no UTM params are added to the URL. */
export function ProviderCtaLink({
  href,
  event,
  placement,
  pageType,
  intent,
  className,
  children,
}: {
  href: string
  event: Extract<ProviderEvent, `${string}_clicked`>
  placement: ProviderPlacement
  pageType: ProviderPageType
  intent?: ProviderIntent
  className?: string
  children: React.ReactNode
}) {
  return (
    <Link
      href={href}
      className={className}
      onClick={() => trackProviderEvent(event, { placement, page_type: pageType, intent })}
    >
      {children}
    </Link>
  )
}

/** Fires `provider_page_viewed` once per mount; the ref survives React's dev double-invoke. */
export function ProviderPageView() {
  const fired = useRef(false)
  useEffect(() => {
    if (fired.current) return
    fired.current = true
    trackProviderEvent("provider_page_viewed", { placement: "organizations_hero", page_type: "for_organizations" })
  }, [])
  return null
}
