/**
 * flingStop.ts - whether a finger landing now only stops a panel that is
 * still gliding from a flick (review of #1238, owner item #72).
 *
 * A tap on a list that is still moving stops it. The browser sends that
 * finger pointerdown and pointerup but no click, so a control that acts on
 * the pointer events itself (the scroll-safe steppers, useRepeatable; the
 * rails, workshop/railGesture.ts) would step or jump under a finger that
 * only meant to stop the glide. Every scroll is noted here, by the box that
 * scrolled; a press that lands within FLING_STOP_MS of a scroll of a box
 * holding it is a stop, not a press.
 */

/** How long after a box last scrolled a finger landing in it still only stops it, in ms. */
export const FLING_STOP_MS = 120

const scrolled = new WeakMap<EventTarget, number>()

function note(e: Event): void {
  if (e.target) scrolled.set(e.target, e.timeStamp || performance.now())
}

// Scroll does not bubble: the document hears every box's in the capture phase.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('scroll', note, { capture: true, passive: true })
}

/** Whether a press on `el` at `now` (a performance.now() time) lands on a box that scrolled within FLING_STOP_MS. */
export function stopsAFling(el: Element | null, now: number = performance.now()): boolean {
  for (let n: Element | null = el; n; n = n.parentElement) {
    const t = scrolled.get(n)
    if (t !== undefined && now - t < FLING_STOP_MS) return true
  }
  return false
}

/** For tests: a scroll of `el` noted at `at`. */
export function noteScroll(el: EventTarget, at: number = performance.now()): void {
  scrolled.set(el, at)
}
