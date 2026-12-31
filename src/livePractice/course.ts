/**
 * course.ts - what the practice person really does: one minute, over and
 * over, a pure function of time. On foot, then in a ship, then on foot.
 *
 * Nobody drawn from this is real, and it never leaves the page. It is worked
 * out once, STEP_MS at a time, by simple bodies that speed up, turn and fall
 * at the app's own rates, so the way they move is the way people move.
 *
 * Places are gibsons from STAGE. Everything in src/livePractice can be
 * deleted once live state is live.
 */

import { FLUID_ACCEL, FLUID_DECEL, FLUID_RUN_SPEED, FLUID_WALK_SPEED } from '../lib/fluidWalk'
import { ABOARD, IN_AIR, ON_FOOT, type ShipState } from '../lib/live/message'
import { clamp, type Vec3 } from '../lib/live/turn'
import { SKIFF } from '../lib/ships/shipDef'
import type { Position } from '../lib/space'
import { JUMP_SPEED, WALK_GRAVITY } from '../store/walkGravity'

export const LOOP_MS = 60_000
const STEP_MS = 5

/** Where the stage's corner is in Cyberspace: a wall between two rooms runs across it, 24 gibsons in. */
export const STAGE: Position = { x: (1n << 40n) + 2_048n, y: (1n << 40n) + 64n, z: (1n << 40n) + 4_096n - 24n }

export interface Box { min: readonly [number, number, number]; max: readonly [number, number, number] }

/** The wall they go round and the ledge they run off, gibsons from STAGE. */
export const WALL: Box = { min: [-9, 0, 11], max: [-1.5, 2.5, 12] }
export const LEDGE: Box = { min: [3, 0, 5], max: [8, 3, 17] }
export const BOXES: readonly Box[] = [WALL, LEDGE]

/** What is going on, for the page to say. */
export type Doing = 'standing' | 'walking' | 'changing tools' | 'running' | 'in the air' | 'getting in' | 'flying' | 'afterburner' | 'getting out' | 'connection paused' | 'respawn'

export interface CoursePlace {
  x: number
  y: number
  z: number
  mode: number
  look: Vec3
  item: string
  ship: ShipState | null
  doing: Doing
}

/** When live stops and comes back: a phone that loses its connection while its owner walks on. */
export const PAUSE_FROM_MS = 45_500
export const PAUSE_TO_MS = 49_500
/** When messages come less often, as they do with more people near. */
export const CROWD_FROM_MS = 33_000
export const CROWD_TO_MS = 38_000
export const RESPAWN_MS = 55_000

const START: Vec3 = [-5, 0, 2]
const TOOL = 'tool:compiler', DART = 'tool:missile'

interface Row { x: Float32Array; y: Float32Array; z: Float32Array; lx: Float32Array; ly: Float32Array; lz: Float32Array; mode: Uint8Array; item: Uint8Array; step: Uint8Array; burn: Uint8Array; doing: Uint8Array }
const ITEMS = [TOOL, DART] as const
const DOINGS: readonly Doing[] = ['standing', 'walking', 'changing tools', 'running', 'in the air', 'getting in', 'flying', 'afterburner', 'getting out', 'connection paused', 'respawn']

function build(): Row {
  const n = LOOP_MS / STEP_MS + 1
  const f = (): Float32Array => new Float32Array(n), b = (): Uint8Array => new Uint8Array(n)
  const r: Row = { x: f(), y: f(), z: f(), lx: f(), ly: f(), lz: f(), mode: b(), item: b(), step: b(), burn: b(), doing: b() }
  const dt = STEP_MS / 1_000
  const p: Vec3 = [...START], v: Vec3 = [0, 0, 0]
  let yaw = 0, pitch = 0, mode = ON_FOOT, item = 0, step = 0, burn = 0, speed = 0
  let i = 0
  const write = (doing: Doing): void => {
    if (i >= n) return
    r.x[i] = p[0]; r.y[i] = p[1]; r.z[i] = p[2]
    r.lx[i] = Math.sin(yaw) * Math.cos(pitch); r.ly[i] = Math.sin(pitch); r.lz[i] = Math.cos(yaw) * Math.cos(pitch)
    r.mode[i] = mode; r.item[i] = item; r.step[i] = step; r.burn[i] = Math.round(burn * 100); r.doing[i] = DOINGS.indexOf(doing)
    i++
  }
  const until = (ms: number, doing: Doing, each?: (t: number) => void): void => { while (i * STEP_MS < ms && i < n) { each?.(i * STEP_MS); write(doing) } }
  const turnToward = (to: number, rate: number): void => {
    let d = (to - yaw) % (2 * Math.PI)
    if (d > Math.PI) d -= 2 * Math.PI
    if (d < -Math.PI) d += 2 * Math.PI
    yaw += clamp(d, -rate * dt, rate * dt)
  }
  /** The ground under a place: the ledge's top on it, else the floor. */
  const ground = (): number => (p[0] >= LEDGE.min[0] && p[0] <= LEDGE.max[0] && p[2] >= LEDGE.min[2] && p[2] <= LEDGE.max[2] && p[1] >= LEDGE.max[1] - 0.01 ? LEDGE.max[1] : 0)
  /** On foot through `points`, coming to rest exactly on the last. `jumpAt` leaps once past that z, going down it. */
  const walk = (points: ReadonlyArray<readonly [number, number]>, top: number, jumpAt: number | null = null): void => {
    let k = 0, leap = jumpAt
    while (i < n) {
      const [tx, tz] = points[k]
      const dx = tx - p[0], dz = tz - p[2], far = Math.hypot(dx, dz), last = k === points.length - 1
      if (!last && far < 0.9) { k++; continue }
      const going = Math.hypot(v[0], v[2])
      if (last && mode === ON_FOOT && far < 0.05) { p[0] = tx; p[2] = tz; v[0] = v[2] = 0; write('standing'); return }
      const want = last ? Math.min(top, Math.sqrt(2 * FLUID_DECEL * 0.8 * far)) : top
      const wx = far > 0 ? (dx / far) * want : 0, wz = far > 0 ? (dz / far) * want : 0
      const ax = wx - v[0], az = wz - v[2], a = Math.hypot(ax, az)
      const most = (want < going ? FLUID_DECEL : FLUID_ACCEL) * dt
      const share = a > most ? most / a : 1
      v[0] += ax * share; v[2] += az * share
      if (mode === ON_FOOT && leap !== null && p[2] <= leap) { mode = IN_AIR; v[1] = JUMP_SPEED; leap = null }
      p[0] += v[0] * dt; p[2] += v[2] * dt
      const floor = ground()
      if (mode === ON_FOOT && p[1] > floor + 0.01) { mode = IN_AIR; v[1] = 0 }
      if (mode === IN_AIR) {
        p[1] += v[1] * dt - 0.5 * WALK_GRAVITY * dt * dt
        v[1] -= WALK_GRAVITY * dt
        if (v[1] < 0 && p[1] <= floor) { p[1] = floor; v[1] = 0; mode = ON_FOOT }
      }
      if (going > 1) turnToward(Math.atan2(v[0], v[2]), 12)
      write(mode === IN_AIR ? 'in the air' : top > FLUID_WALK_SPEED ? 'running' : 'walking')
    }
  }
  /** In the ship, toward each point in turn; `at(ms)` sets the throttle. */
  const fly = (points: ReadonlyArray<readonly [number, number, number]>, throttle: (t: number) => number | 'burn'): void => {
    for (const [tx, ty, tz] of points) {
      for (let guard = 0; guard < 4_000 && i < n; guard++) {
        const dx = tx - p[0], dy = ty - p[1], dz = tz - p[2], far = Math.hypot(dx, dy, dz)
        if (far < Math.max(3, speed * 0.3)) break
        const set = throttle(i * STEP_MS), burning = set === 'burn'
        step = burning ? 3 : set
        const asked = burning ? SKIFF.burn : SKIFF.steps[step]
        speed += clamp(asked - speed, -SKIFF.decel * dt, SKIFF.accel * dt)
        burn = clamp(burn + (burning ? dt : -dt) / SKIFF.burnEase, 0, 1)
        turnToward(Math.atan2(dx, dz), 3)
        pitch += clamp(clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.6, 0.6) - pitch, -1.2 * dt, 1.2 * dt)
        p[0] += Math.sin(yaw) * Math.cos(pitch) * speed * dt; p[1] = Math.max(0, p[1] + Math.sin(pitch) * speed * dt); p[2] += Math.cos(yaw) * Math.cos(pitch) * speed * dt
        write(burning ? 'afterburner' : 'flying')
      }
    }
  }

  // Standing, looking about, and once all the way round.
  until(700, 'standing')
  const y0 = yaw
  until(2_300, 'standing', (t) => { const u = (t - 700) / 1_600; yaw = y0 + 2 * Math.PI * (u * u * (3 - 2 * u)) })
  until(2_800, 'standing')
  // Off, a sharp right, and round the end of the wall.
  walk([[-5, 8], [1, 8], [1, 15], [-6, 15], [-6, 23], [5.5, 31]], FLUID_WALK_SPEED)
  const swap = i * STEP_MS
  until(swap + 1_800, 'changing tools', (t) => { item = t < swap + 500 ? 0 : t < swap + 1_250 ? 1 : 0 })
  // A run at the ledge, a leap onto it, and off its far end.
  walk([[5.5, 20], [5.5, 3], [5.5, -3], [-4, -3], [-6, 3], [-1, 5]], FLUID_RUN_SPEED, 24)
  until(16_500, 'standing')
  // Into the ship, and up.
  mode = ABOARD
  until(18_200, 'getting in', () => { turnToward(0, 2) })
  const up = p[1]
  until(19_400, 'flying', (t) => { const u = (t - 18_200) / 1_200; p[1] = up + 4 * (u * u * (3 - 2 * u)) })
  const lit = 28_600
  fly([[-3, 8, 26], [8, 10, 44], [-10, 11, 66], [12, 13, 92], [0, 14, 116], [-14, 15, 140], [-4, 14, 158], [10, 12, 140]], (t) => (t < 21_500 ? 1 : t < 24_500 ? 2 : 3))
  const burnFrom = Math.max(lit, i * STEP_MS)
  fly([[7, 9, 30], [7, 9, -34]], (t) => (t < burnFrom ? 3 : 'burn'))
  fly([[-16, 14, -48], [-22, 13, -26], [-13, 9, 0], [0, 8, 24], [11, 9, 46], [0, 10, 62], [-11, 9, 46], [-8, 6, 30]], () => 2)
  // Down, level, where the wall and the ledge leave room.
  const from: Vec3 = [...p], yawDown = yaw, pitchDown = pitch, sets = i * STEP_MS, down = Math.max(sets + 1_600, 40_000), pace = speed
  step = 0
  const along = Math.min(((down - sets) / 1_000) * pace * 0.45, 9)
  const to: Vec3 = [from[0] + Math.sin(yawDown) * along, 0, from[2] + Math.cos(yawDown) * along]
  until(down, 'flying', (t) => {
    const u = clamp((t - sets) / (down - sets), 0, 1), e = 1 - (1 - u) * (1 - u), s = u * u * (3 - 2 * u)
    p[0] = from[0] + (to[0] - from[0]) * e; p[1] = from[1] * (1 - s); p[2] = from[2] + (to[2] - from[2]) * e
    pitch = pitchDown * (1 - s); burn = Math.max(0, burn - dt / SKIFF.burnEase)
  })
  p[1] = 0; pitch = 0; speed = 0
  until(down + 800, 'getting out')
  mode = ON_FOOT
  until(down + 1_600, 'getting out')
  // A walk on which the connection drops, and comes back.
  walk([[p[0] + 1, 28], [1, 34], [1, 24], [-7, 22], [-7, 31], [1, 34], [1, 26], [-7, 27], [-4, 21], [0, 25], [-4, 21]], 7)
  until(RESPAWN_MS, 'standing')
  // A respawn, where the loop begins.
  p[0] = START[0]; p[1] = START[1]; p[2] = START[2]; yaw = 0
  until(LOOP_MS + STEP_MS, 'respawn')
  for (let k = 0; k < n; k++) if (k * STEP_MS >= PAUSE_FROM_MS && k * STEP_MS < PAUSE_TO_MS) r.doing[k] = DOINGS.indexOf('connection paused')
  return r
}

let rows: Row | null = null

/** What the practice person is doing `ms` into the practice. The loop goes round; it never ends. */
export function courseAt(ms: number): CoursePlace {
  rows ??= build()
  const r = rows
  const t = ((ms % LOOP_MS) + LOOP_MS) % LOOP_MS
  const at = t / STEP_MS, a = Math.min(Math.floor(at), r.x.length - 2), u = at - a
  // Nothing is between the two sides of a respawn.
  const cut = a * STEP_MS < RESPAWN_MS && (a + 1) * STEP_MS >= RESPAWN_MS
  const mix = (v: Float32Array): number => (cut ? v[a] : v[a] + (v[a + 1] - v[a]) * u)
  const item = r.item[a], mode = r.mode[a]
  return {
    x: mix(r.x), y: mix(r.y), z: mix(r.z), mode,
    look: [mix(r.lx), mix(r.ly), mix(r.lz)],
    item: mode === ABOARD ? '' : ITEMS[item],
    ship: mode === ABOARD ? [SKIFF.id, r.step[a], r.burn[a]] : null,
    doing: DOINGS[r.doing[a]],
  }
}

/** Whether a straight line between two places of the stage, gibsons from it, goes through none of `boxes`. A line along a face is clear. */
export function clearOf(boxes: readonly Box[], ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  for (const b of boxes) {
    let lo = 0, hi = 1, hit = true
    for (let k = 0; k < 3 && hit; k++) {
      const from = k === 0 ? ax : k === 1 ? ay : az, to = k === 0 ? bx : k === 1 ? by : bz, d = to - from
      // A hundredth in from each face: feet on a floor do not touch it.
      const min = b.min[k] + 0.01, max = b.max[k] - 0.01
      if (d === 0) { if (from < min || from > max) hit = false; continue }
      const t0 = (min - from) / d, t1 = (max - from) / d
      lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1))
      if (lo >= hi) hit = false
    }
    if (hit) return false
  }
  return true
}

/** The stage's walls as the live modules ask about walls. */
export function stageClear(origin: Position, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const ox = Number(origin.x - STAGE.x), oy = Number(origin.y - STAGE.y), oz = Number(origin.z - STAGE.z)
  return clearOf(BOXES, ax + ox, ay + oy, az + oz, bx + ox, by + oy, bz + oz)
}
