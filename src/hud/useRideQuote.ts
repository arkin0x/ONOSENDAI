/**
 * useRideQuote.ts - HOSAKA's price for the ride the Hyperspace panel is
 * showing (onosendai-launch #35 P5; arkinox, 2026-10-11).
 *
 * Asked only when the provider says it sells rides and this one fits what it
 * sells (lib/cloudRide.ts rideFits), and never while cloud compute is off.
 * The quote is public and unsigned, so asking costs no signer prompt and no
 * sats. Every change of ride asks again; an answer for a ride no longer on
 * screen is dropped.
 *
 * The menu's panel and the HYPERSPACE chip ask for the same ride at once
 * when both are open: they share one request (sharedQuote), and an answer
 * stays good for QUOTE_FRESH_MS, so opening the second shows the price
 * at once instead of asking HOSAKA again.
 */

import { useEffect, useMemo, useState } from 'react'
import { rideFits, rideOfferOf, rideServiceOf, type RideOffer } from '../lib/cloudRide'
import { cloudClient, useCyberspace } from '../store/useCyberspace'

export type RideQuoteState =
  /** No HOSAKA option for this ride: cloud off, no ride service, or the ride does not fit it. */
  | { status: 'hidden' }
  | { status: 'loading' }
  | { status: 'ready'; offer: RideOffer }
  /** HOSAKA was asked and did not answer with a price it would sell at. */
  | { status: 'unavailable' }

/** How long an answered quote is reused for the same ride, in milliseconds. */
export const QUOTE_FRESH_MS = 30_000

interface SharedQuote {
  /** The offer, or null for no price HOSAKA would sell at. */
  promise: Promise<RideOffer | null>
  /** Set once answered: when, for QUOTE_FRESH_MS. */
  answeredAt: number | null
  /** Hooks waiting on it; the last one leaving an unanswered request aborts it. */
  users: number
  abort: AbortController
}

const quotes = new Map<string, SharedQuote>()

/**
 * One request per ride for every hook asking: joins one in flight, reuses a
 * fresh answer, asks otherwise. Returns the answer and what leaves it. A
 * failure is not kept, so the next ask tries again.
 */
export function sharedQuote(apiUrl: string, fromHeight: number, toHeight: number, now = Date.now()): { promise: Promise<RideOffer | null>; leave: () => void } {
  const key = `${apiUrl}|${fromHeight}|${toHeight}`
  let q = quotes.get(key)
  if (q && q.answeredAt !== null && now - q.answeredAt > QUOTE_FRESH_MS) {
    quotes.delete(key)
    q = undefined
  }
  if (!q) {
    const abort = new AbortController()
    const entry: SharedQuote = { promise: Promise.resolve(null), answeredAt: null, users: 0, abort }
    entry.promise = cloudClient(apiUrl).rideQuote(fromHeight, toHeight, abort.signal)
      .then((raw) => {
        entry.answeredAt = Date.now()
        return rideOfferOf(raw, fromHeight, toHeight)
      })
      .catch((err) => {
        if (quotes.get(key) === entry) quotes.delete(key)
        throw err
      })
    // Nobody may be listening by the time it fails (all left): never an unhandled rejection.
    entry.promise.catch(() => {})
    quotes.set(key, entry)
    q = entry
  }
  const held = q
  held.users += 1
  let left = false
  return {
    promise: held.promise,
    leave: () => {
      if (left) return
      left = true
      held.users -= 1
      if (held.users === 0 && held.answeredAt === null) {
        held.abort.abort()
        if (quotes.get(key) === held) quotes.delete(key)
      }
    },
  }
}

/** Hooks to tell when a ride's price was put in by hand (repriceRide). */
const repriced = new Set<() => void>()

/**
 * A ride HOSAKA refused at the price pressed, asking more (its 409 price_above_approved, or an answer over it): its
 * price now becomes the ride's quote, so the button shows what a fresh yes is for. Unknown (null): asked afresh.
 */
export function repriceRide(apiUrl: string, fromHeight: number, toHeight: number, costMsats: number | null): void {
  const key = `${apiUrl}|${fromHeight}|${toHeight}`
  const was = quotes.get(key)
  quotes.delete(key)
  if (costMsats !== null) {
    const entry: SharedQuote = { promise: Promise.resolve(null), answeredAt: Date.now(), users: 0, abort: new AbortController() }
    entry.promise = (was ? was.promise.catch(() => null) : Promise.resolve(null)).then((old) => ({
      fromHeight, toHeight, costMsats, estSeconds: old?.estSeconds ?? null, estTime: old?.estTime ?? null,
    }))
    quotes.set(key, entry)
  }
  for (const tell of repriced) tell()
}

export function useRideQuote(fromHeight: number | null, toHeight: number | null): RideQuoteState {
  const provider = useCyberspace((s) => s.cloud.provider)
  const mode = useCyberspace((s) => s.cloudPrefs.mode)
  const apiUrl = useCyberspace((s) => s.cloudPrefs.apiUrl)
  const offered = useMemo(
    () => mode !== 'off' && fromHeight !== null && toHeight !== null && rideFits(rideServiceOf(provider), fromHeight, toHeight),
    [mode, provider, fromHeight, toHeight],
  )
  const [state, setState] = useState<RideQuoteState>({ status: 'hidden' })
  // A price put in by repriceRide is read again.
  const [nudge, setNudge] = useState(0)
  useEffect(() => {
    const tell = (): void => setNudge((n) => n + 1)
    repriced.add(tell)
    return () => { repriced.delete(tell) }
  }, [])

  useEffect(() => {
    if (!offered || fromHeight === null || toHeight === null) {
      setState({ status: 'hidden' })
      return
    }
    let gone = false
    setState({ status: 'loading' })
    const ask = sharedQuote(apiUrl, fromHeight, toHeight)
    ask.promise
      .then((offer) => {
        if (gone) return
        setState(offer ? { status: 'ready', offer } : { status: 'unavailable' })
      })
      .catch(() => { if (!gone) setState({ status: 'unavailable' }) })
    return () => { gone = true; ask.leave() }
  }, [offered, apiUrl, fromHeight, toHeight, nudge])

  return state
}
