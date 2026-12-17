/**
 * glintRamp.ts: until when a far glint is still easing in (FarShardGlints.tsx
 * GLINT_RAMP_MS), so the view keeps drawing frames while one does
 * (frameDriver viewBusy). Its own module, so the frame driver reads it without
 * taking in the glints' scene code.
 */

/** performance.now(), whole ms, until which a glint is easing in. */
let until = 0

/** A glint born at `now` eases in for `ms`: frames are wanted until it is done. */
export function glintsRampUntil(at: number): void {
  if (at > until) until = at
}

/** Whether a glint is still easing in at `now` (performance.now()). No allocation: asked every display frame. */
export function glintsRamping(now: number): boolean {
  return now < until
}
