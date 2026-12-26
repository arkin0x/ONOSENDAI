/**
 * mossCorner.ts - Mossweave's corners and edges (owner, rulings of
 * 2026-12-25: "i feel like i should be able to walk up mossweave walls from
 * another mossweave wall, or walk easily over the top edge", and of where the
 * Mossweave ends: "maybe reaching a corner stops you and you press the CAUGHT
 * button to disconnect"). The rule, as numbers, with nothing of the walk in
 * it (store/mossCaught.ts reads the walk; store/useWalk.ts takes the step).
 *
 * Caught on a face, a step along it is one of three:
 *
 * - `go`: Mossweave under the gibson it steps to (level, a step up of one, a
 *   step down of one). The walk's own step.
 * - `roll`: an outer edge, nothing under the gibson ahead for two or more. You
 *   go over the edge onto the side of the block you stood on, which is
 *   Mossweave as it is, and down becomes that face.
 * - `stop`: anything else is under it (the wall carries on in another
 *   material, or steps down onto one). You stay on the last Mossweave block,
 *   still caught, until a tap on CAUGHT or the second jump lets go.
 *
 * A Mossweave floor under the world's own gravity rolls you over its edge as
 * any face does (the owner, 2026-12-25: "if im on mossweave and upright ...
 * and i walk off the edge i dont stick to the mossweave"), but never stops
 * you: where it carries on in another material you walk on, and it lets go
 * as a floor always has (store/mossCaught.ts). An inner corner (a Mossweave
 * face met ahead) is a wall moved into, taken as any face is; and the foot of
 * a wall on other ground is stepped out onto, upright (the same file).
 */

import type { AxisDirection, AxisName } from '../space'

export type Cell = readonly [number, number, number]
export type CornerStep = 'go' | 'roll' | 'stop'
type Vec = { x: number; y: number; z: number }

const AXES: readonly AxisName[] = ['x', 'y', 'z']

/**
 * A step from `from` to `to`, gibsons, on a face whose down is `down`. `floored`: the walk stands at `to` (a floor of
 * any kind under it). `moss` and `solid` read a gibson's block.
 */
export function cornerStep(from: Cell, to: Cell, down: Readonly<AxisDirection>, floored: boolean, moss: (c: Cell) => boolean, solid: (c: Cell) => boolean): CornerStep {
  const a = AXES.indexOf(down.axis)
  const below = (n: number): Cell => { const c: [number, number, number] = [to[0], to[1], to[2]]; c[a] += down.dir * n; return c }
  if (moss(below(1))) return 'go'
  if (floored || solid(below(1))) return 'stop'
  if (!solid(below(2))) {
    // An edge: over it, when the step is one gibson straight along the face. A slant over an edge is held: straighten up.
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    return d[a] === 0 && Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) === 1 ? 'roll' : 'stop'
  }
  return moss(below(2)) ? 'go' : 'stop'
}

/** How near its gibson's edge the smooth position is put as it comes over, in steps from the middle. */
export const ROLL_EDGE = 0.5 - 1e-3

/**
 * Over the edge: the anchor went one gibson `along` and one `down`, and down is now against `along`. The smooth
 * position (`frac`, steps from the anchor's middle), the eye's glide and the speed (`v`) are rewritten so that the
 * drawn point (anchor + frac + glide) is where it was, and the speed you came with carries on round the edge, the way
 * that was down: you keep moving. The glide fades as any does (store/walkFluid.ts GLIDE_TAU_S).
 */
export function rollOver(frac: Vec, glide: Vec, v: Vec, along: Readonly<AxisDirection>, down: Readonly<AxisDirection>): void {
  const m = along.axis, d = down.axis
  const speed = Math.abs(v[m])
  // Along the old way: the anchor went one, and the new down has nothing smooth along it.
  glide[m] += frac[m] - along.dir
  frac[m] = 0
  // Along the old down: the anchor went one, and you stand at the edge you came over.
  const at = -down.dir * ROLL_EDGE
  glide[d] += frac[d] - down.dir - at
  frac[d] = at
  v[m] = 0
  v[d] = down.dir * speed
}
