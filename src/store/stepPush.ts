/**
 * stepPush.ts - the step WALK's pushes into a face (fluid WALK off). Fluid WALK keeps the faces that hold its
 * crossings (store/walkFluid.ts fluidState().held), and Mossweave reads them to know which wall you are walking into
 * (store/mossCaught.ts). The step WALK has no such frame, so a press notes here each way it pushed and did not go,
 * on the ground or in the air (store/useWalk.ts press, airStep), on the walk's clock (lib/stallDt.ts walkNow). Keys
 * are as the fluid walk's: the axis and its sign, `x+`.
 */

import type { AxisDirection, Position } from '../lib/space'
import type { WalkHeading } from '../lib/walkSlide'

const pushes = new Map<string, number>()

/** The key of a way, as the fluid walk keys its held faces. */
export const pushKey = (d: Readonly<AxisDirection>): string => `${d.axis}${d.dir > 0 ? '+' : '-'}`

/** A press from `from` along `heading` that ended at `to`: each way it pushed and did not go is pushed now. */
export function noteStepPushes(from: Position, to: Position, heading: WalkHeading, now: number): void {
  for (const d of [heading.main, heading.side]) {
    if (d && to[d.axis] === from[d.axis]) pushes.set(pushKey(d), now)
  }
}

/** `d` pushed now, and held (a Mossweave edge that stops you, as fluid WALK holds it). */
export function noteStepPush(d: Readonly<AxisDirection>, now: number): void {
  pushes.set(pushKey(d), now)
}

/** The ways pushed into, by key, and when (walk clock, ms). */
export function stepPushes(): ReadonlyMap<string, number> {
  return pushes
}

/** For tests, and a walk begun anew: nothing pushed. */
export function clearStepPushes(): void {
  pushes.clear()
}
