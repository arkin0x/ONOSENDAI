/**
 * verdictFade.ts - how much of someone a proven break moved is drawn, avatar and HUD marker alike (trust then verify,
 * design step 4; ruling 1 of 12-25: back to spawn). They fade out where they were over VERDICT_FADE_MS, then in at their
 * spawn over the same again, so a verdict move never snaps (store/usePresence.ts `fading`, Person `verdictAt`).
 */

/** How long someone a proven break moves fades out where they were, and then in at their spawn, ms. */
export const VERDICT_FADE_MS = 600

/** Steps the fade is drawn in: enough to read as smooth, few enough that a fade is a dozen redraws, not one a frame. */
export const FADE_STEPS = 12

/** How much is drawn `now` (ms since the epoch): fading out from `startedAt`, or in after waiting for the fade-out. */
export function verdictFadeAt(mode: 'out' | 'in', startedAt: number, now: number): number {
  const t = (now - startedAt) / VERDICT_FADE_MS
  const k = mode === 'out' ? 1 - t : t - 1
  const share = Math.min(1, Math.max(0, k))
  return Math.round(share * FADE_STEPS) / FADE_STEPS
}
