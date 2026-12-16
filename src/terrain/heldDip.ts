/**
 * heldDip.ts - the carried block's dip when a block is mined or placed (TerrainView.tsx HeldBlock, HeldGenesis.tsx):
 * its length and the throttle that starts it, at most once each DIP_MS. Moved here unchanged from TerrainView.tsx.
 */

import { useEffect, useRef, useState } from 'react'

/** The carried block's dip, ms (styles.css terrain-held-dip). */
export const DIP_MS = 220

/**
 * A number that goes up each time `value` changes, at most once each `ms`
 * (a change sooner is let pass): so an animation started on it plays out
 * whole, even under a stream of changes.
 */
export function useThrottledBump<T>(value: T, ms: number): number {
  const was = useRef(value)
  const at = useRef(-Infinity)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (was.current === value) return
    was.current = value
    const t = performance.now()
    if (t - at.current < ms) return
    at.current = t
    setN((v) => v + 1)
  }, [value, ms])
  return n
}
