/**
 * verdictFade.ts - how much of someone a proven break moved is drawn (trust then verify, design step 4; ruling 1 of
 * 12-25: back to spawn). They fade out where they were over VERDICT_FADE_MS, then in at their spawn over the same
 * again, so a verdict move never snaps (store/usePresence.ts `fading`, Person `verdictAt`).
 */

import { useEffect, useState } from 'react'
import { VERDICT_FADE_MS } from '../store/usePresence'

/** Steps the fade is drawn in: enough to read as smooth, few enough that a fade is a dozen redraws, not one a frame. */
export const FADE_STEPS = 12

/** How much is drawn `now` (ms since the epoch): fading out from `startedAt`, or in after waiting for the fade-out. */
export function verdictFadeAt(mode: 'out' | 'in', startedAt: number, now: number): number {
  const t = (now - startedAt) / VERDICT_FADE_MS
  const k = mode === 'out' ? 1 - t : t - 1
  const share = Math.min(1, Math.max(0, k))
  return Math.round(share * FADE_STEPS) / FADE_STEPS
}

/**
 * The fade now, stepped on a timer while it changes (FADE_STEPS a fade), so it needs no render loop and costs nothing
 * once done; 1 with no `startedAt`.
 */
export function useVerdictFade(mode: 'out' | 'in', startedAt: number | undefined): number {
  const [, redraw] = useState(0)
  const share = startedAt === undefined ? 1 : verdictFadeAt(mode, startedAt, Date.now())
  const done = startedAt === undefined || (mode === 'out' ? share <= 0 : share >= 1)
  useEffect(() => {
    if (done) return
    const t = setTimeout(() => redraw((n) => n + 1), VERDICT_FADE_MS / FADE_STEPS)
    return () => clearTimeout(t)
  })
  return share
}
