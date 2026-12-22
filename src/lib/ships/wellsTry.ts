/**
 * wellsTry.ts - two gravity wells to fly past, a small and a large one, ahead of the ship you sit in: so nobody has to
 * build one to try what they do (lib/ships/wells.ts).
 *
 * Only on a page opened with `?shipwells=1` itself, where that switch works at all (wellsSwitch.ts: a preview build,
 * localhost or a dev server, never the production host). They are this page's own: in no bag, signed by nobody, sent
 * nowhere and kept nowhere, gone when the page is.
 *
 * They stand where you first sit down (store/shipWellsTry.ts): the small one a few seconds ahead, the large one behind
 * it, its reach ending short of you. Sit down again far from them, in another room or the other plane, and they stand
 * ahead of you there instead.
 */

import type { Plane } from 'cyberspace-core'
import { inRoom, roomBaseOf } from '../aurora/auroraEntry'
import { coreRadiusOf, radiusOf, type Well } from '../gravityWell/wellRules'
import type { Position } from '../space'

/** Whose they are said to be: a public key's shape, and nobody's. */
export const TRY_OWNER = '5'.repeat(63) + '7'
/** Each one: its cores, how far ahead, and how far to the right a straight course leaves it, gibsons. */
export const TRY_WELLS = [{ id: 'try-small', cores: 1, ahead: 60, right: 5 }, { id: 'try-large', cores: 8, ahead: 350, right: 16 }] as const
/** Farther than this from the small one, sitting down puts them ahead of you again. */
export const TRY_AGAIN = 700

type V3 = readonly [number, number, number]
const KEYS = ['x', 'y', 'z'] as const
const plus = (p: Position, v: V3): Position => ({ x: p.x + BigInt(Math.round(v[0])), y: p.y + BigInt(Math.round(v[1])), z: p.z + BigInt(Math.round(v[2])) })
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** The ways looked at, best first: turned from the nose, degrees, and climbed over the way, gibsons. */
const TURNS = [0, 30, -30, 60, -60, 90, -90, 135, -135, 180]
const CLIMBS = [0, 48, -48]

/**
 * The two wells for someone at `head` looking along `nose`, `up` being up (unit vectors, cyberspace axes): level with
 * them, on the first way whose ground is all open (`open` says so of a place), else straight ahead. Always inside the
 * room `head` is in, since a well acts nowhere else.
 */
export function wellsAhead(head: Position, plane: Plane, nose: V3, up: V3, open: (p: Position) => boolean): Well[] {
  const lift = nose[0] * up[0] + nose[1] * up[1] + nose[2] * up[2]
  let f: V3 = [nose[0] - up[0] * lift, nose[1] - up[1] * lift, nose[2] - up[2] * lift]
  // Looking straight up or down: any level way.
  if (Math.hypot(...f) < 1e-3) f = Math.abs(up[0]) < 0.5 ? cross(up, [1, 0, 0]) : cross(up, [0, 1, 0])
  const n = Math.hypot(...f)
  f = [f[0] / n, f[1] / n, f[2] / n]
  const r = cross(f, up)
  const base = roomBaseOf(head)
  let fallback: Well[] | null = null
  for (const climb of CLIMBS) for (const deg of TURNS) {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180)
    const go: V3 = [f[0] * c + r[0] * s, f[1] * c + r[1] * s, f[2] * c + r[2] * s]
    const side: V3 = [r[0] * c - f[0] * s, r[1] * c - f[1] * s, r[2] * c - f[2] * s]
    const at = (d: number, o: number): Position => plus(head, [0, 1, 2].map((k) => go[k] * d + side[k] * o + up[k] * climb) as unknown as V3)
    // Its whole reach in the room, or it would let go of you at the room's edge.
    const large = TRY_WELLS[1]
    const far = at(large.ahead, large.right)
    if (KEYS.some((k) => !inRoom({ ...far, [k]: far[k] + BigInt(radiusOf(large.cores)) }, base) || !inRoom({ ...far, [k]: far[k] - BigInt(radiusOf(large.cores)) }, base))) continue
    const wells = TRY_WELLS.map((w): Well => ({ owner: TRY_OWNER, id: w.id, at: at(w.ahead, w.right), plane, cores: w.cores, strength: '1', placed: 1, createdAt: 1, out: false }))
    fallback ??= wells
    let clear = true
    for (let d = 16; clear && d <= large.ahead + 2 * coreRadiusOf(large.cores) + 60; d += 16) for (const o of [-16, 0, 16]) for (const h of [-16, 0, 16]) {
      if (!open(plus(at(d, o), [up[0] * h, up[1] * h, up[2] * h]))) { clear = false; break }
    }
    if (clear) return wells
  }
  return fallback ?? []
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
