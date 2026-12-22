/**
 * reducedMotion.ts: whether the viewer prefers reduced motion, read each
 * frame: one media query and one listener for the whole page. The scene
 * holds every `anim` at its rest pose then (scene/animMotion.ts), and WALK
 * meets each moving object there too (lib/walkMotion.ts; DECK-0003 §1.14
 * "Reduced motion").
 */

let reducedQuery: MediaQueryList | null | undefined
let reduced = false

/** Whether the viewer prefers reduced motion now. */
export function reducedMotionNow(): boolean {
  if (reducedQuery === undefined) {
    try { reducedQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null } catch { reducedQuery = null }
    reduced = reducedQuery?.matches ?? false
    reducedQuery?.addEventListener?.('change', () => { reduced = reducedQuery?.matches ?? false })
  }
  return reduced
}
