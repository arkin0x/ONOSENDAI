/**
 * wellsTry.ts - two gravity wells to fly past, a small and a large one, ahead of the ship you sit in: so nobody has to
 * build one to try what they do (lib/ships/wells.ts).
 *
 * Only on a page opened with `?shipwells=1` itself, where that switch works at all (wellsSwitch.ts: a preview build,
 * localhost or a dev server, never the production host). They are this page's own: in no bag, signed by nobody, sent
 * nowhere and kept nowhere, gone when the page is.
 *
 * They stand where you first sit down, and the ship is turned to them (store/shipWellsTry.ts): the small one a few
 * seconds ahead, the large one behind it, its reach ending short of you. Sit down again far from them, in another room or the other plane, and they stand
 * ahead of you there instead.
 */

import type { Plane } from 'cyberspace-core'
import { inRoom, roomBaseOf } from '../aurora/auroraEntry'
import { radiusOf, type Well } from '../gravityWell/wellRules'
import type { Position } from '../space'

/** Whose they are said to be: a public key's shape, and nobody's. */
export const TRY_OWNER = '5'.repeat(63) + '7'
/**
 * Each one: its cores, and how far ahead of you and to the right it stands, gibsons. The small one swings a ship to the
 * right, so the large one stands there: at the top step or on the afterburner, straight ahead with the hands off is
 * thrown by both and flies free (__tests__/wellsTry.test.ts).
 */
export const TRY_WELLS = [{ id: 'try-small', cores: 1, ahead: 60, right: 14 }, { id: 'try-large', cores: 8, ahead: 320, right: 140 }] as const
/** Farther than this from the small one, sitting down puts them ahead of you again. */
export const TRY_AGAIN = 700

type V3 = readonly [number, number, number]
const KEYS = ['x', 'y', 'z'] as const
const plus = (p: Position, v: V3): Position => ({ x: p.x + BigInt(Math.round(v[0])), y: p.y + BigInt(Math.round(v[1])), z: p.z + BigInt(Math.round(v[2])) })
/** `a` turned by `deg` toward `b`, both unit and square to each other. */
const toward = (a: V3, b: V3, deg: number): V3 => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180)
  return [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s]
}

/** The ways looked at, best first: turned from the nose, and risen over the level, degrees. */
const TURNS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]
const RISES = [0, 20, -20, 40, -40]

/** The two wells, and the way that is straight ahead for them: the ship is turned to it (store/shipWellsTry.ts). */
export interface Ahead { wells: Well[]; way: V3 }

/**
 * The two wells for someone at `head` whose nose points along `nose`, `right` and `up` being the screen's (unit vectors,
 * cyberspace axes, `right` level): on the first way whose ground is all open (`open` says so of a place), else on the
 * first there is. Always inside the room `head` is in, since a well acts nowhere else, and with the large one's whole
 * reach in it where that can be.
 */
export function wellsAhead(head: Position, plane: Plane, nose: V3, right: V3, up: V3, open: (p: Position) => boolean): Ahead | null {
  // Level ahead: square to up and to the right hand, on the nose's side of it (looking straight up or down: either).
  let level: V3 = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]]
  if (level[0] * nose[0] + level[1] * nose[1] + level[2] * nose[2] < 0) level = [-level[0], -level[1], -level[2]]
  const base = roomBaseOf(head)
  const [small, large] = TRY_WELLS
  let fallback: Ahead | null = null
  // Past the room's edge it would let go of you.
  for (const margin of [radiusOf(large.cores), 40]) for (const rise of RISES) for (const deg of TURNS) {
    const way = toward(toward(level, right, deg), up, rise), side = toward(right, [-level[0], -level[1], -level[2]], deg)
    const at = (d: number, o: number): Position => plus(head, [0, 1, 2].map((k) => way[k] * d + side[k] * o) as unknown as V3)
    const inside = (p: Position, by: number): boolean => KEYS.every((k) => inRoom({ ...p, [k]: p[k] + BigInt(by) }, base) && inRoom({ ...p, [k]: p[k] - BigInt(by) }, base))
    if (!inside(at(large.ahead, large.right), margin) || !inside(at(small.ahead, small.right), small.cores + 4)) continue
    const ahead: Ahead = { way, wells: TRY_WELLS.map((w): Well => ({ owner: TRY_OWNER, id: w.id, at: at(w.ahead, w.right), plane, cores: w.cores, strength: '1', placed: 1, createdAt: 1, out: false })) }
    fallback ??= ahead
    let clear = true
    // Out to the small one, from there to the large one, and on past it: a lane 64 wide.
    const lane: Array<[number, number]> = [[0, 0], ...TRY_WELLS.map((w): [number, number] => [w.ahead, w.right]), [large.ahead + 64, large.right + 64]]
    for (let i = 1; clear && i < lane.length; i++) for (let t = 0; clear && t <= 1; t += 1 / 16) for (const o of [-32, 0, 32]) for (const h of [-32, 0, 32]) {
      const d = lane[i - 1][0] + (lane[i][0] - lane[i - 1][0]) * t, s = lane[i - 1][1] + (lane[i][1] - lane[i - 1][1]) * t
      // Not where you stand: you are there already.
      if (d >= 32 && !open(plus(at(d, s + o), [up[0] * h, up[1] * h, up[2] * h]))) clear = false
    }
    if (clear) return ahead
  }
  return fallback
}

let wells: Well[] = []
const heard = new Set<() => void>()

/** The two as they stand now, in the room whose base corner is `base`; none before anyone sat down. */
export const tryWellsIn = (base: Position): Well[] => wells.filter((w) => inRoom(w.at, base))

/** Whether someone at `head` has them near: the same room and plane, and not far from the small one. */
export function tryWellsNear(head: Position, plane: Plane): boolean {
  const w = wells[0]
  return !!w && w.plane === plane && inRoom(w.at, roomBaseOf(head)) && Math.hypot(...KEYS.map((k) => Number(w.at[k] - head[k]))) <= TRY_AGAIN
}

export function setTryWells(next: Well[]): void {
  wells = next
  for (const f of heard) f()
}

/** Told when they are put somewhere. Returns how to stop. */
export function onTryWells(f: () => void): () => void { heard.add(f); return () => { heard.delete(f) } }
