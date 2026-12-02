/**
 * askGuard.ts - HOSAKA's yes, deaf for a moment after it appears (review of
 * #1030): the ask takes the place of a button just tapped (HIDE on the deploy
 * bar, SEAL in the chest composer), so a double tap must never pay.
 */

import { useEffect, useRef } from 'react'

/** How long HOSAKA's yes ignores taps after it appears. */
export const ASK_ARM_MS = 600

/**
 * Whether a yes that appeared when `shown` went true may be taken now:
 * false until ASK_ARM_MS has passed since then. Call `armed()` in the tap.
 */
export function useAskArmed(shown: boolean): () => boolean {
  const since = useRef<number | null>(shown ? Date.now() : null)
  useEffect(() => { since.current = shown ? Date.now() : null }, [shown])
  return () => since.current !== null && Date.now() - since.current >= ASK_ARM_MS
}
