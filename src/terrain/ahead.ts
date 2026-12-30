/**
 * ahead.ts - which chunks come first, and which are drawn in full, while you walk or fly (owner, 2026-12-22: "can we
 * make the chunks draw sooner? we could prioritize chunks in your line of sight ... you have to get so close to load
 * the actual blocks").
 *
 * ONE NUMBER. Everything made for a chunk (its ground, its light, its mesh, its far copy) is made in the order of its
 * rank: how far it is from you in chunks, counted longer the further it lies to the side of where you are going and
 * longest behind you. The rank is worked out from now, not from when the work was asked for, so a chunk that has left
 * the way ahead gives up its place in the line.
 *
 * ONE SHAPE. In full are the chunks beside yours, always (walls, falling, SMASH and PLACE need them), and those whose
 * rank is within `fullRank`: an egg round you, its long end ahead. It never holds more chunks than the even ring it
 * takes the place of (terrain/fieldRing.ts), and mostly about a third fewer: more of them are on the screen at once,
 * and it is what is on the screen that costs. So narrow, a full load of them is as many triangles in view as
 * the even ring's standing still, the finer copies with them.
 *
 * | | ahead | to the side | behind |
 * |---|---|---|---|
 * | a touch screen, in a ship | 4.6 | 1.0 | 0.6 |
 * | a touch screen, on foot | 3.8 | 1.9 | 1.3 |
 * | a mouse, in a ship | 6.4 | 1.4 | 0.8 |
 * | a mouse, on foot | 5.3 | 2.6 | 1.8 |
 *
 * CALM. The way ahead is where you look, pulled to where you travel the faster you go. It is followed only once it has
 * been more than TURN_MIN away for TURN_REST_MS and has settled there: neither a glance nor spinning round changes it.
 * A chunk drawn in full stays so until its rank is a good way past the line (keepRank), and one no longer drawn in full
 * is kept made, hidden, up to keptMax: a look back finds it there.
 *
 * Away from first-person walking (VIEW, HOP, zoomed out) none of this holds: the even ring, and the look centre
 * (terrain/lookCentre.ts), as before.
 */

/** `?chunks=old` on the address: every chunk as it was before this file, for this visit. */
export const chunkMode = { old: false }
export function startAhead(search: string = typeof location !== 'undefined' ? location.search : ''): void {
  try { chunkMode.old = new URLSearchParams(search).get('chunks') === 'old' } catch { chunkMode.old = false }
}

/** Chunks, a place or a way (each axis). */
export type V3 = readonly [number, number, number]

/** How much further a chunk counts for lying aside: in a ship one straight to the side counts four and a half times as far, one behind eight. */
export const SHIP_LEAN = 3.5
/** On foot, twice as far, and three times. */
export const FOOT_LEAN = 1
/** How far straight ahead is in full, as a share of the ring's own reach, in a ship and on foot. */
export const SHIP_REACH = 1.84
export const FOOT_REACH = 1.5
/** The way ahead follows a turn of more than this (its cosine: 20 degrees)... */
export const TURN_MIN = Math.cos((20 * Math.PI) / 180)
/** ...once it has lasted this long, ms. */
export const TURN_REST_MS = 350
/** Travelling this fast (blocks a second), where you go counts as much as where you look; at 22, near three times as much. */
export const SPEED_EVEN = 8
/** You are counted as standing where you will be in this long, seconds: at 64 a second a chunk further on. */
export const LEAD_S = 0.4
/** Where you were is measured over this long, ms. */
const SPEED_MS = 250

interface Ahead {
  on: boolean
  /** The way ahead, held (see CALM), a unit vector; none (all zero) before the first look. */
  dir: [number, number, number]
  lean: number
  /** You, in chunks from the field's origin, and how fast you travel, chunks a second. */
  at: [number, number, number]
  vel: [number, number, number]
  /** The ring this device had (terrain/fieldRing.ts). */
  ring: number
  /** Bumped when the shape turns, starts or ends: the field, the meshes and the copies look again. */
  version: number
}

export const ahead: Ahead = { on: false, dir: [0, 0, 0], lean: 0, at: [0, 0, 0], vel: [0, 0, 0], ring: 2, version: 0 }

let turnedAt: number | null = null
/** The way it is turning to, as first seen. */
let turnTo: V3 = [0, 0, 0]
let was: { at: [number, number, number]; t: number } | null = null

/**
 * What the scene sees this frame: whether you walk or fly in first person, the way the eye looks (a unit vector, cs
 * axes), you (in chunks from the field's origin), in a ship or not, the device's ring, the time (ms). True when the
 * shape changed.
 */
export function noteAhead(on: boolean, look: V3, at: V3, ship: boolean, ring: number, now: number): boolean {
  const a = ahead
  if (!on) {
    turnedAt = null; was = null
    if (!a.on) return false
    a.on = false; a.dir = [0, 0, 0]; a.vel = [0, 0, 0]; a.version++
    return true
  }
  a.at[0] = at[0]; a.at[1] = at[1]; a.at[2] = at[2]
  if (!was) was = { at: [at[0], at[1], at[2]], t: now }
  else if (now - was.t >= SPEED_MS) {
    const k = 1000 / (now - was.t)
    const v = [0, 1, 2].map((i) => (at[i] - was!.at[i]) * k)
    // A hop or a jump of the field is not travel.
    const far = Math.hypot(v[0], v[1], v[2]) > 16
    for (let i = 0; i < 3; i++) a.vel[i] = far ? 0 : v[i]
    was = { at: [at[0], at[1], at[2]], t: now }
  }
  const speed = Math.hypot(a.vel[0], a.vel[1], a.vel[2])
  const w = speed > 0.03 ? Math.min(4, (speed * 32) / SPEED_EVEN) / speed : 0
  const to = [look[0] + a.vel[0] * w, look[1] + a.vel[1] * w, look[2] + a.vel[2] * w]
  const len = Math.hypot(to[0], to[1], to[2])
  const lean = ship ? SHIP_LEAN : FOOT_LEAN
  const fresh = !a.on || lean !== a.lean || ring !== a.ring
  if (fresh) { a.on = true; a.lean = lean; a.ring = ring }
  let turned = false
  if (len > 1e-3) {
    const d: [number, number, number] = [to[0] / len, to[1] / len, to[2] / len]
    const cos = d[0] * a.dir[0] + d[1] * a.dir[1] + d[2] * a.dir[2]
    if (fresh || (a.dir[0] === 0 && a.dir[1] === 0 && a.dir[2] === 0)) { a.dir = d; turned = true; turnedAt = null }
    else if (cos >= TURN_MIN) turnedAt = null
    else if (turnedAt === null || d[0] * turnTo[0] + d[1] * turnTo[1] + d[2] * turnTo[2] < TURN_MIN) { turnedAt = now; turnTo = d }
    else if (now - turnedAt >= TURN_REST_MS) { a.dir = d; turned = true; turnedAt = null }
  }
  if (fresh || turned) { a.version++; return true }
  return false
}

/** For tests, and when the field goes. */
export function resetAhead(): void {
  noteAhead(false, [0, 0, 0], [0, 0, 0], false, 2, 0)
}

/** A chunk's rank: `off` its offset in the field. Smaller comes first. Its straight distance in chunks when nothing leans (`lean`: another shape's). */
export function chunkRank(off: V3, lean: number = ahead.lean): number {
  const a = ahead
  const x = off[0] + 0.5 - a.at[0] - a.vel[0] * LEAD_S, y = off[1] + 0.5 - a.at[1] - a.vel[1] * LEAD_S, z = off[2] + 0.5 - a.at[2] - a.vel[2] * LEAD_S
  const len = Math.hypot(x, y, z)
  if (len < 1e-6) return 0
  const cos = (x * a.dir[0] + y * a.dir[1] + z * a.dir[2]) / len
  return len * (1 + lean * (1 - cos))
}

/** The rank within which chunks are drawn in full (see ONE SHAPE): straight ahead, the chunks away. */
export function fullRank(ring: number = ahead.ring, lean: number = ahead.lean): number {
  return (ring + 0.5) * (lean === SHIP_LEAN ? SHIP_REACH : FOOT_REACH)
}

/**
 * The finer copies (lib/terrain/fineLod.ts): the chunks past those in full, this many further ahead, in a narrower egg
 * (FINE_LEAN), so that the few there are lie where you are going.
 */
export const FINE_FURTHER = 2.5
export const FINE_LEAN = 2.5
export function fineWanted(off: V3, had: boolean): number | null {
  const rank = chunkRank(off, FINE_LEAN), to = fullRank() + FINE_FURTHER
  return rank <= (had ? to + 0.6 : to) ? rank : null
}

/** A chunk already drawn in full stays so out to this rank. */
export const keepRank = (full: number = fullRank()): number => full * 1.06 + 0.25

/** At most this many chunks are kept made, drawn or hidden: no more than the even ring could hold. */
export const keptMax = (ring: number = ahead.ring): number => (ring <= 2 ? 60 : 140)

/** Whether a chunk is beside yours (or yours): always held and drawn in full. */
export function beside(off: V3): boolean {
  const a = ahead.at
  return Math.max(Math.abs(off[0] - Math.floor(a[0])), Math.abs(off[1] - Math.floor(a[1])), Math.abs(off[2] - Math.floor(a[2]))) <= 1
}

/** Whether a chunk is to be drawn in full now; `shown` whether it is already. */
export function drawnFull(off: V3, shown: boolean): boolean {
  return beside(off) || chunkRank(off) <= (shown ? keepRank() : fullRank())
}

/** Every chunk offset to hold now, the first wanted first: those beside yours, then by rank. */
export function fullOffsets(): Array<[number, number, number]> {
  const a = ahead, full = fullRank(), r = Math.ceil(full + Math.hypot(a.vel[0], a.vel[1], a.vel[2]) * LEAD_S)
  const c = [Math.floor(a.at[0]), Math.floor(a.at[1]), Math.floor(a.at[2])]
  const out: Array<{ off: [number, number, number]; rank: number }> = []
  for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (let x = -r; x <= r; x++) {
    const off: [number, number, number] = [c[0] + x, c[1] + y, c[2] + z]
    const near = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 1
    const rank = chunkRank(off)
    // Your own chunk before any, and those beside it before what is further.
    if (near) out.push({ off, rank: x === 0 && y === 0 && z === 0 ? -100 : rank - 50 })
    else if (rank <= full) out.push({ off, rank })
  }
  return out.sort((p, q) => p.rank - q.rank).map((o) => o.off)
}

/**
 * The chunks along the way a ground vehicle rides (lib/ships/ground/ride.ts ahead), the nearest first: from `at` (in
 * chunks from the field's origin) along `dir` (a unit vector, cs axes) out to `reach` chunks, a point each half chunk,
 * each with the chunk a few blocks further down (`down`, a unit vector), where the ground it rides on may lie, and those
 * either side of the way, so a turn finds them there too. Never more than `most`.
 */
export function pathOffsets(at: V3, dir: V3, down: V3, reach: number, most = 96): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  const seen = new Set<string>()
  const add = (p: readonly number[]): void => {
    const o: [number, number, number] = [Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])]
    const k = o.join(',')
    if (seen.has(k) || out.length >= most) return
    seen.add(k)
    out.push(o)
  }
  // Square to the way and to down: either side.
  const side = [dir[1] * down[2] - dir[2] * down[1], dir[2] * down[0] - dir[0] * down[2], dir[0] * down[1] - dir[1] * down[0]]
  const sl = Math.hypot(side[0], side[1], side[2]) || 1
  const r = Math.max(0, Number.isFinite(reach) ? reach : 0)
  for (let t = 0; t <= r + 1e-9; t += 0.5) {
    const p = [at[0] + dir[0] * t, at[1] + dir[1] * t, at[2] + dir[2] * t]
    const under = [p[0] + down[0] * 0.25, p[1] + down[1] * 0.25, p[2] + down[2] * 0.25]
    add(p); add(under)
    // Wider the further on: a turn at speed sweeps further aside there.
    const w = Math.min(1, 0.35 + t * 0.1)
    for (const s of [-1, 1]) {
      add([under[0] + (side[0] / sl) * w * s, under[1] + (side[1] / sl) * w * s, under[2] + (side[2] / sl) * w * s])
    }
  }
  return out
}

/** How far from you, in blocks, a chunk drawn in full can end: past this the band where blocks drop by distance begins. */
export function fullEnd(): number {
  return 32 * (Math.ceil(keepRank() + 2) + 1)
}
