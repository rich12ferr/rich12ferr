"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { LocateFixedIcon, MapPinIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { encodeNear, writeOriginPreference } from "@/lib/location-preference"

/** Lets a visitor re-center "Open now near you" by ZIP or device location; remembered in the shared origin cookie. */
export function NearYouLocation({ label }: { label: string }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [zip, setZip] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function apply(preference: string) {
    writeOriginPreference(preference)
    setEditing(false)
    setError(null)
    startTransition(() => router.refresh())
  }

  function useDeviceLocation() {
    if (!("geolocation" in navigator)) {
      setError("Location isn't available in this browser. Enter a ZIP instead.")
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => apply(`geo:${encodeNear(coords.latitude, coords.longitude)}`),
      () => setError("We couldn't get your location. Enter a ZIP instead."),
      { timeout: 10_000, maximumAge: 600_000 },
    )
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
        <MapPinIcon className="size-4" aria-hidden="true" />
        <span>{pending ? "Updating..." : `Near ${label}`}</span>
        <Button type="button" variant="link" className="h-11 px-1" onClick={() => setEditing(true)}>
          Change location
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!/^\d{5}$/.test(zip)) {
            setError("Enter a 5-digit ZIP code.")
            return
          }
          apply(`zip:${zip}`)
        }}
      >
        <label htmlFor="near-zip" className="sr-only">
          ZIP code
        </label>
        <Input
          id="near-zip"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="ZIP code"
          maxLength={5}
          value={zip}
          onChange={(event) => setZip(event.target.value.replace(/\D/g, ""))}
          className="h-11 flex-1 text-base sm:max-w-40"
        />
        <Button type="submit" className="h-11">
          Update
        </Button>
        <Button type="button" variant="ghost" className="h-11" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </form>
      <Button type="button" variant="outline" className="h-11 w-fit" onClick={useDeviceLocation}>
        <LocateFixedIcon data-icon="inline-start" />
        Use my location
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
