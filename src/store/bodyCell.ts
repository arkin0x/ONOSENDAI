/**
 * bodyCell.ts - the block your body is at, for whatever asks what you stand on or walk into.
 *
 * Fluid WALK keeps a smooth position some way from its gibson's middle (store/walkFluid.ts `frac`), and a
 * diagonal step moves the gibson one over while the body is still up to a quarter of a block inside the one
 * beside it (lib/fluidWalk.ts dueCrossing), until it has walked that last quarter: most of a second at a
 * shallow angle. Read by the gibson alone, the block under you, or the wall in front of you, is then the one
 * beside yours. Mossweave took you at a wall's end while you still stood in front of the rock beside it, and
 * was soft and slow underfoot a moment before your feet were on it (probe of 2026-12-26,
 * scripts/mossweave-body-cell-probe.mjs).
 *
 * So Mossweave (store/mossCaught.ts) and the footfalls (store/footsteps.ts) ask here. The walk's own steps and
 * walls stay the gibson's, as the chain's are.
 */

import { solid } from '../lib/terrain/blocks'
import { useCyberspace } from './useCyberspace'
import { headNow, offsetOf, type TerrainSession } from './useTerrain'
import { fluidState } from './walkFluid'

type Cell = [number, number, number]

/** How many whole blocks a point `v` blocks from a block's middle is from it: none up to half a block out, either way; past half, the next. */
function blocksOut(v: number): number {
  const n = Math.ceil(Math.abs(v) - 0.5)
  return n > 0 ? (v > 0 ? n : -n) : 0
}

/**
 * The cell a body stands in: its gibson's (`cell`, cs offsets), moved by the whole blocks its smooth position
 * (`frac`, steps of `step` gibsons from the gibson's middle) is from there: past half a block out, and exactly
 * half a block out is still the gibson's, the same either way. Never a cell `filled` says a block fills (a
 * corner cut on a diagonal): no body is inside a block, so there it is the gibson's.
 */
export function bodyCellOf(cell: readonly number[], frac: { x: number; y: number; z: number } | null, step: number, filled: (c: Cell) => boolean): Cell {
  const at: Cell = [cell[0], cell[1], cell[2]]
  if (!frac) return at
  const by = [blocksOut(frac.x * step), blocksOut(frac.y * step), blocksOut(frac.z * step)]
  if (!by.every(Number.isFinite) || !(by[0] || by[1] || by[2])) return at
  const body: Cell = [at[0] + by[0], at[1] + by[1], at[2] + by[2]]
  return filled(body) ? at : body
}

/** The cell your body stands in now, in a field (cs offsets): bodyCellOf of the walk's gibson and fluid WALK's smooth position, the gibson's own when fluid WALK is not walking it. */
export function bodyCell(s: Pick<TerrainSession, 'world'>): Cell {
  const head = headNow()
  const cell = offsetOf(s, head)
  const fluid = fluidState()
  const a = fluid.anchor
  // The smooth position counts from fluid WALK's own gibson: any other (a move it has not seen yet) has none.
  if (!a || a.x !== head.x || a.y !== head.y || a.z !== head.z) return bodyCellOf(cell, null, 1, () => false)
  // A step is 2^zoom gibsons, as fluid WALK has it (store/walkFluid.ts stepGibsons); a block is one. The blocks' own
  // walk is at zoom 0 (store/useTerrain.ts enter), and the zoom is never under 0 (store/useCyberspace.ts).
  const zoom = useCyberspace.getState().scaleExp
  return bodyCellOf(cell, fluid.frac, zoom >= 0 ? 2 ** zoom : 1, (c) => solid(s.world.blockCs(c[0], c[1], c[2])))
}
