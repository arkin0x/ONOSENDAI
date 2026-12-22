/**
 * unlockReveal.ts - how a NEW BLUEPRINT's picture comes together on its chip (hud/BlueprintUnlockChip.tsx; owner,
 * 2026-12-16: "when you get a blueprint because you found a block that the blueprint uses, we need something
 * juicier").
 *
 * The picture starts as the game's own word for a block not known yet, smoke (lib/blueprint/draw.ts), and its blocks
 * come out of it layer by layer from the ground up, in a few steps; then a light crosses it once. A beat, about a
 * second and a half, on one clock: the steps here, the light and the glow in CSS (hud/blueprint/unlock.css), the
 * sound in lib/sfx.ts (NEW_BLUEPRINT), each timed by the numbers below. Nothing runs after it, and under reduced
 * motion nothing runs at all: the picture is whole from the start.
 */

import { isoOrder } from './draw'
import { cellAt, type FinderView } from './format'

/** How many steps the blocks come in. */
export const REVEAL_STEPS = 5
/** When the first step lands, from the chip coming on screen. */
export const REVEAL_START_MS = 100
/** Between two steps. */
export const REVEAL_STEP_MS = 100
/** When the whole moment is over and the chip is at rest. */
export const REVEAL_MS = 1500

/** The cells a finder sees, in the order they come out of the smoke: the lowest layer first, each layer back to front. */
export function assemblyOrder(view: FinderView): number[] {
  const depth = new Map(isoOrder(view).map((i, at) => [i, at]))
  return [...view.revealed.keys()]
    .filter((i) => depth.has(i))
    .sort((a, b) => cellAt(view.size, a)[1] - cellAt(view.size, b)[1] || depth.get(a)! - depth.get(b)!)
}

/**
 * The picture at `step` of `steps`: the same shape, with only the first blocks of the order shown and the rest still
 * smoke. Step 0 is all smoke; the last step (and anything past it) is `view` itself.
 */
export function assembledView(view: FinderView, step: number, steps: number = REVEAL_STEPS): FinderView {
  if (step >= steps) return view
  const order = assemblyOrder(view)
  const n = Math.max(0, Math.ceil((order.length * step) / steps))
  const revealed = new Map<number, number>()
  for (const i of order.slice(0, n)) revealed.set(i, view.revealed.get(i)!)
  return { size: view.size, occupied: view.occupied, revealed }
}

/** Which step the picture starts on: the first when the moment plays, the last when it does not (seen already, or reduced motion). */
export function firstStep(played: boolean, reduced: boolean): number {
  return played || reduced ? REVEAL_STEPS : 0
}
