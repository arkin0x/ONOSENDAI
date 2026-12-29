/**
 * mossCorner.ts - Mossweave's corners and edges (owner, rulings of
 * 2026-12-25: "i feel like i should be able to walk up mossweave walls from
 * another mossweave wall, or walk easily over the top edge", and of where the
 * Mossweave ends: "maybe reaching a corner stops you and you press the CAUGHT
 * button to disconnect"; and the rule sheet he approved on 2026-12-26). The
 * rule, as numbers, with nothing of the walk in it (store/mossCaught.ts reads
 * the walk; store/useWalk.ts takes the step).
 *
 * Mossweave decides, never what lies beside or under it (the owner,
 * 2026-12-26: "behavior is different when there is another floor below versus
 * not"). Caught on a face, a step along it is one of these:
 *
 * - `go`: Mossweave under the gibson it steps to (level, a step up of one, a
 *   step down of one). The walk's own step.
 * - over an edge (`{ over }`): where the Mossweave you stand on ends in open
 *   space, you go over its edge onto its side, which is Mossweave as it is,
 *   and down becomes that face. Whatever stands behind the edge or lies below
 *   it: open space, other ground one or two lower ("i dont go over the edge
 *   when the result would be a 1-wide mossweave next to a non-mossweave
 *   block. i should"), Mossweave two lower. Only when you walk more toward
 *   the edge than along it (the owner: "within 45° of the edge").
 * - `hold`: an edge met while walking mostly along it. You are held at it,
 *   still caught, as a slant always was.
 * - `stop`: the face carries on level in another material. On a wall or a
 *   ceiling you stay on the last Mossweave block, still caught, until a tap
 *   on CAUGHT or the second jump lets go. A Mossweave floor under the world's
 *   own gravity never stops you there: you walk on, and it lets go as a floor
 *   always has (store/mossCaught.ts).
 *
 * An inner corner (a Mossweave face met ahead) is a wall moved into, taken as
 * any face is; and the foot of a wall on other ground is stepped out onto,
 * upright (the same file).
 */

import type { AxisDirection, AxisName } from '../space'

export type Cell = readonly [number, number, number]
export type CornerStep = 'go' | 'stop' | 'hold' | { over: AxisDirection }
type Vec = { x: number; y: number; z: number }

const AXES: readonly AxisName[] = ['x', 'y', 'z']

/**
 * A step from `from` to `to`, gibsons, on a face whose down is `down`. `to` is where the walk's own step would stand:
 * settled onto a floor up to two lower, or lifted one. `floored`: the walk stands at `to` (a floor of any kind under
 * it). `moss` and `solid` read a gibson's block. `toward(axis)`: the walk goes more that way than across it. `first`:
 * of a slanted step's two ways, the one asked first. `deep`: how many blocks deep the face round an edge must be to be
 * gone over (1 for Mossweave; a ground vehicle's wrapDepth, lib/ships/ground/ride.ts, so a thin sheet is a ledge).
 */
export function cornerStep(from: Cell, to: Cell, down: Readonly<AxisDirection>, floored: boolean, moss: (c: Cell) => boolean, solid: (c: Cell) => boolean, toward: (axis: AxisName) => boolean = () => true, first: AxisName | null = null, deep = 1): CornerStep {
  const a = AXES.indexOf(down.axis)
  const by = (c: Cell, i: number, n: number): Cell => { const o: [number, number, number] = [c[0], c[1], c[2]]; o[i] += n; return o }
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  // How far down the walk's step settled (up: under 0).
  const sank = d[a] * down.dir
  const under = by(to, a, down.dir)
  const ways = [0, 1, 2].filter((i) => i !== a && d[i] !== 0)
  const straight = ways.length === 1
  // Mossweave under where it steps to: level, up one, down one.
  if (sank <= 1 && moss(under)) return 'go'
  // Lifted onto, or level on, anything else: the face carries on in another material.
  if (straight && (sank < 0 || (sank === 0 && floored))) return 'stop'
  // An outer edge of the Mossweave you stand on, across one of the ways the step goes: nothing level ahead, nothing
  // beside the block under you, no Mossweave a step down, and room for you on its side.
  const edge = (i: number): AxisDirection | null => {
    if (Math.abs(d[i]) !== 1) return null
    for (let n = 1; n <= Math.max(1, deep); n++) if (!moss(by(from, a, n * down.dir))) return null
    const level = by(from, i, d[i]), beside = by(level, a, down.dir)
    if (solid(level) || solid(beside) || moss(by(beside, a, down.dir)) || solid(by(beside, i, d[i]))) return null
    return { axis: AXES[i], dir: d[i] > 0 ? 1 : -1 }
  }
  let held = false
  for (const i of ways.slice().sort((x, y) => (AXES[y] === first ? 1 : 0) - (AXES[x] === first ? 1 : 0))) {
    const e = edge(i)
    if (!e) continue
    if (toward(e.axis)) return { over: e }
    held = true
  }
  if (held) return 'hold'
  // No edge of the Mossweave's own: a straight step is the walk's (off it, and it lets go); a slant over a gap is held.
  return straight ? (floored || solid(under) ? 'stop' : 'go') : 'stop'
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
