/**
 * ahead.ts - which chunks are drawn in full, and in what order everything for a chunk is made, while you walk or fly in
 * first person (owner, 2026-12-22: "can we make the chunks draw sooner? we could prioritize chunks in your line of
 * sight").
 *
 * DISTANCE ALONE DECIDES (owner, 2026-12-30: "if a chunk is in my screen at all in my frustum, it should be rendered at
 * full detail, ideally, unless it's really far away"; "they should stay detailed if they are on the screen at all. the
 * draw distance should be in charge of when they get coarse"). A chunk is drawn in full when it is within fullRank()
 * chunks of you, whichever way you look: on the screen, at its edge or behind you. Where you look never makes a chunk
 * coarse. Until 2.66.1 an egg leaning the way you looked decided it: in a ship with a mouse 6.4 chunks ahead, 1.4 to
 * the side and 0.8 behind, so anything off the middle of the screen went coarse, and a turn showed the coarse copies
 * until the egg turned after it (TURN_REST_MS) and the blocks came in again.
 *
 * THE SETTING DRIVES IT. The radius grows with Far terrain (terrain/farTerrain.ts farReach): FULL_RADIUS_* below. When
 * the frames are slow the device's own default falls back (farFallBack), and the radius with it.
 *
 * A BUDGET, AND THE RADIUS SHRINKS TO FIT IT (2.66.3). At most fullMax() chunks are made at once (blocks, light and
 * mesh; drawn or hidden behind you): a phone keeps 2.66.1's 60, a mouse 140 rising to 220 at the largest setting. Where
 * more chunks with blocks than that lie within the radius, the field takes the nearest, every way round, and the radius
 * drawn in full shrinks to just short of the first one left out (setFullFit). So a chunk is coarse only for its
 * distance, never for where it is on the screen, and a turn finds every chunk inside the radius already made: in 2.66.2
 * the budget went by where you looked, and a phone at the largest reach showed near chunks coarse after turning round
 * while they were built. chunkRank, by the screen, is only the order they are built in.
 *
 * KEPT, NOT REBUILT. A chunk once made stays made and drawn while it is within keepRank() (a chunk past the radius)
 * and the budget allows: a turn changes nothing that is drawn, and the graphics card skips what is off the screen
 * (frustum culling), so turning back finds the same blocks there.
 *
 * Away from first-person walking (VIEW, HOP, zoomed out) none of this holds: the even ring, and the look centre
 * (terrain/lookCentre.ts), as before.
 */

import { farReach, farTouch, onFarReach } from './farTerrain'

/** `?chunks=old` on the address: every chunk as it was before this file, for this visit. */
export const chunkMode = { old: false }
export function startAhead(search: string = typeof location !== 'undefined' ? location.search : ''): void {
  try { chunkMode.old = new URLSearchParams(search).get('chunks') === 'old' } catch { chunkMode.old = false }
}

/** Chunks, a place or a way (each axis). */
export type V3 = readonly [number, number, number]

/**
 * How far round you chunks are drawn in full, in chunks from you to the chunk's middle, by the Far terrain reach
 * (farReach, chunks): with a mouse 4 plus a quarter of it (6 at 8, 8 at 16, the default, 10 at 24, the most Settings
 * offers); on a touch screen 3.5 plus an eighth (4.5 at 8, its default, 6.5 at 24). A phone's budget stays where it was
 * (FULL_MAX_TOUCH), so a larger radius there only lets it choose from further.
 */
export function fullRadius(reach: number = farReach(), finger: boolean = farTouch()): number {
  const r = Math.max(0, reach)
  return finger ? 3.5 + r / 8 : 4 + r / 4
}
/** The most chunks made at once on a touch screen: what 2.66.1 kept (its keptMax). */
export const FULL_MAX_TOUCH = 60
/** With a mouse: 2.66.1's 140 up to the default reach, then 10 more for each chunk of reach past it (220 at 24). */
export const FULL_MAX_MOUSE = 140
export const FULL_MAX_MOUSE_TOP = 300
export function fullMax(reach: number = farReach(), finger: boolean = farTouch()): number {
  if (finger) return FULL_MAX_TOUCH
  return Math.min(FULL_MAX_MOUSE_TOP, FULL_MAX_MOUSE + 10 * Math.max(0, reach - 16))
}
/** A chunk drawn in full stays so this many chunks past the radius: nothing flickers on the line as you move. */
export const KEEP_MARGIN = 1
/** A chunk seen on the screen keeps its place in the budget this long after it left it, ms. */
export const SEEN_HOLD_MS = 30_000
/** How much wider the screen is taken to be on every side than it is, radians (about 6 degrees). */
export const VIEW_MARGIN = 0.1
/** How much further a chunk off the screen counts, in chunks, when there is not room for all (chunkRank). */
export const OFF_SCREEN_EXTRA = 1.5
/** A chunk's own radius, in chunks: half its diagonal. */
const CHUNK_BALL = Math.sqrt(3) / 2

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
  /** The way ahead, held (calm: a glance changes nothing), a unit vector; none (all zero) before the first look. Only when the field looks again at what it holds follows it, never what is drawn. */
  dir: [number, number, number]
  /** In a ship or not. */
  ship: boolean
  /** You, in chunks from the field's origin, and how fast you travel, chunks a second. */
  at: [number, number, number]
  vel: [number, number, number]
  /** The ring this device had (terrain/fieldRing.ts). */
  ring: number
  /** The radius drawn in full when last looked at: a new one (Settings, a fall-back) is a change of shape. */
  radius: number
  /** Bumped when the shape turns, starts or ends: the field, the meshes and the copies look again. */
  version: number
}

export const ahead: Ahead = { on: false, dir: [0, 0, 0], ship: false, at: [0, 0, 0], vel: [0, 0, 0], ring: 2, radius: 0, version: 0 }

/**
 * The screen as the camera sees it now, in the field's chunks: the eye, the way it looks, its right and up, and the
 * tangents of half the view across and up (with VIEW_MARGIN). Set each frame (scene/TerrainLayer.tsx noteView); `set`
 * false until then, when every chunk counts as on the screen.
 */
export const view = { set: false, eye: [0, 0, 0] as [number, number, number], f: [0, 0, 1] as [number, number, number], r: [1, 0, 0] as [number, number, number], u: [0, 1, 0] as [number, number, number], tx: 1, ty: 1, now: 0 }

/** The camera this frame: `eye` in chunks, `f`, `r`, `u` unit vectors, `tanX` and `tanY` of half the view's width and height as the camera has them. */
export function noteView(eye: V3, f: V3, r: V3, u: V3, tanX: number, tanY: number, now: number): void {
  const v = view
  if (![...eye, ...f, ...r, ...u, tanX, tanY].every(Number.isFinite) || tanX <= 0 || tanY <= 0) return
  v.eye[0] = eye[0]; v.eye[1] = eye[1]; v.eye[2] = eye[2]
  v.f[0] = f[0]; v.f[1] = f[1]; v.f[2] = f[2]
  v.r[0] = r[0]; v.r[1] = r[1]; v.r[2] = r[2]
  v.u[0] = u[0]; v.u[1] = u[1]; v.u[2] = u[2]
  // Wider by the margin on every side; never past straight aside.
  v.tx = Math.tan(Math.min(1.5, Math.atan(tanX) + VIEW_MARGIN))
  v.ty = Math.tan(Math.min(1.5, Math.atan(tanY) + VIEW_MARGIN))
  v.now = now
  v.set = true
}

/**
 * Whether any of the chunk at `off` is on the screen: its ball against the four sides of the view, to every corner at
 * the screen's own shape, and not wholly behind the eye. Not whether it is hidden behind other blocks.
 */
export function onScreen(off: V3): boolean {
  const v = view
  if (!v.set) return true
  const px = off[0] + 0.5 - v.eye[0], py = off[1] + 0.5 - v.eye[1], pz = off[2] + 0.5 - v.eye[2]
  const fz = px * v.f[0] + py * v.f[1] + pz * v.f[2]
  if (fz < -CHUNK_BALL) return false
  const x = Math.abs(px * v.r[0] + py * v.r[1] + pz * v.r[2]), y = Math.abs(px * v.u[0] + py * v.u[1] + pz * v.u[2])
  return x - fz * v.tx <= CHUNK_BALL * Math.hypot(1, v.tx) && y - fz * v.ty <= CHUNK_BALL * Math.hypot(1, v.ty)
}

/** When each chunk (by its offset) was last on the screen, ms. */
const seenAt = new Map<string, number>()
/** The chunk at `off` is on the screen now (scene/TerrainLayer.tsx, for the chunks the field holds). */
export function noteSeen(off: V3, now: number): void {
  const k = `${off[0]},${off[1]},${off[2]}`
  seenAt.delete(k); seenAt.set(k, now)
  // The oldest first; a long flight never makes it grow without end.
  while (seenAt.size > 4096) seenAt.delete(seenAt.keys().next().value as string)
}
/** Whether the chunk at `off` is on the screen, or was in the last SEEN_HOLD_MS. */
export function seenLately(off: V3, now: number = view.now): boolean {
  if (onScreen(off)) return true
  const t = seenAt.get(`${off[0]},${off[1]},${off[2]}`)
  return t !== undefined && now - t <= SEEN_HOLD_MS
}

let turnedAt: number | null = null
/** The way it is turning to, as first seen. */
let turnTo: V3 = [0, 0, 0]
let was: { at: [number, number, number]; t: number } | null = null

/**
 * What the scene sees this frame: whether you walk or fly in first person, the way the eye looks (a unit vector, cs
 * axes), you (in chunks from the field's origin), in a ship or not, the device's ring, the time (ms). True when the
 * shape changed: the way ahead turned (and settled), or the radius (Settings, a fall-back).
 */
export function noteAhead(on: boolean, look: V3, at: V3, ship: boolean, ring: number, now: number): boolean {
  const a = ahead
  if (!on) {
    turnedAt = null; was = null
    if (!a.on) return false
    a.on = false; a.dir = [0, 0, 0]; a.vel = [0, 0, 0]; a.version++
    seenAt.clear()
    fit = Infinity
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
  const radius = fullRadius()
  const fresh = !a.on || ship !== a.ship || ring !== a.ring || radius !== a.radius
  if (fresh) { a.on = true; a.ship = ship; a.ring = ring; a.radius = radius }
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

// A new reach (Settings, a fall-back) is a new shape the next frame (noteAhead's `fresh`).
onFarReach(() => { if (ahead.on) ahead.version++ })

/** For tests, and when the field goes. */
export function resetAhead(): void {
  noteAhead(false, [0, 0, 0], [0, 0, 0], false, 2, 0)
  seenAt.clear()
  view.set = false
  fit = Infinity
}

/** How far a chunk is from you, in chunks, middle to middle, counted from where you will be in LEAD_S. */
export function chunkDist(off: V3): number {
  const a = ahead
  return Math.hypot(off[0] + 0.5 - a.at[0] - a.vel[0] * LEAD_S, off[1] + 0.5 - a.at[1] - a.vel[1] * LEAD_S, off[2] + 0.5 - a.at[2] - a.vel[2] * LEAD_S)
}

/**
 * A chunk's rank: the order everything for it is made in, and who keeps a place when the budget is full. Smaller comes
 * first. On the screen, or seen there lately: its distance. Off it: OFF_SCREEN_EXTRA chunks more. Only an order: what
 * is drawn in full is distance alone (drawnFull).
 */
export function chunkRank(off: V3): number {
  const d = chunkDist(off)
  return seenLately(off) ? d : d + OFF_SCREEN_EXTRA
}

/** The radius the setting asks for now, in chunks, before the budget (fullRadius). */
export function askedRadius(): number {
  return ahead.on ? ahead.radius || fullRadius() : fullRadius()
}

/** How far the budget lets the radius reach, in chunks: Infinity when every chunk within it fits (store/useTerrain.ts). */
let fit = Infinity
export function setFullFit(r: number): void {
  fit = r
}

/** The radius within which chunks are drawn in full now, in chunks (see DISTANCE ALONE DECIDES and A BUDGET). */
export function fullRank(): number {
  return Math.min(askedRadius(), fit)
}

/**
 * The finer copies (lib/terrain/fineLod.ts): for chunks past those in full, out to this many chunks further, the
 * nearest on the screen first (scene/FarCopies.tsx takes as many as its cap allows, in rank order).
 */
export const FINE_FURTHER = 2.5
export function fineWanted(off: V3, had: boolean): number | null {
  const d = chunkDist(off), to = fullRank() + FINE_FURTHER
  return d <= (had ? to + 0.6 : to) ? chunkRank(off) : null
}

/** A chunk already drawn in full stays so out to this distance. */
export const keepRank = (full: number = fullRank()): number => full + KEEP_MARGIN

/** Whether a chunk is beside yours (or yours): always held and drawn in full. */
export function beside(off: V3): boolean {
  const a = ahead.at
  return Math.max(Math.abs(off[0] - Math.floor(a[0])), Math.abs(off[1] - Math.floor(a[1])), Math.abs(off[2] - Math.floor(a[2]))) <= 1
}

/** Whether a chunk the field holds is to be drawn in full now; `shown` whether it is already. Distance alone: never where you look. */
export function drawnFull(off: V3, shown: boolean): boolean {
  return beside(off) || chunkDist(off) <= (shown ? keepRank() : fullRank())
}

/** Whether a chunk the field holds is worth its mesh and its light: drawn in full, or soon. */
export function meshWanted(off: V3): boolean {
  return beside(off) || chunkDist(off) <= keepRank()
}

/**
 * Every chunk offset within the radius the setting asks for, the first wanted first: yours, those beside it, then by
 * rank (the order they are built in). The field takes the nearest ones with blocks, as many as fullMax() allows, and
 * fits the radius to them (store/useTerrain.ts).
 */
export function fullOffsets(): Array<[number, number, number]> {
  const a = ahead, full = askedRadius(), r = Math.ceil(full + Math.hypot(a.vel[0], a.vel[1], a.vel[2]) * LEAD_S) + 1
  const c = [Math.floor(a.at[0]), Math.floor(a.at[1]), Math.floor(a.at[2])]
  const out: Array<{ off: [number, number, number]; rank: number }> = []
  for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (let x = -r; x <= r; x++) {
    const off: [number, number, number] = [c[0] + x, c[1] + y, c[2] + z]
    const near = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 1
    // Your own chunk before any, and those beside it before what is further.
    if (near) out.push({ off, rank: x === 0 && y === 0 && z === 0 ? -100 : chunkDist(off) - 50 })
    else if (chunkDist(off) <= full) out.push({ off, rank: chunkRank(off) })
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
