/**
 * ownBody.ts - your own body this frame, as others should see it: where the
 * scene draws your feet, which way you face, what you hold and what you sit
 * in (lib/live/writer.ts LiveFrame). Read from what is already drawn, so what
 * they see is what you did, stairs, lifts, falls and glides with it.
 *
 * Always you, at your own head: never the avatar you watch, the place you
 * look at, or where your camera is.
 */

import { Vector3 } from 'three'
import type { ShipState } from '../../lib/live/message'
import { ABOARD, FLYING, IN_AIR, ON_FOOT } from '../../lib/live/message'
import type { LiveFrame } from '../../lib/live/writer'
import { shipFlight } from '../../lib/ships/flight'
import { committedAnchor, committedScale } from '../../lib/renderFrame'
import { CONTINUOUS_SCALE_MIN, renderDirection, type Position, type ViewAxes } from '../../lib/space'
import { walkBody, walkEye, walkFacing } from '../../lib/walkEye'
import { alignedOrigin, ownStand, useCyberspace } from '../../store/useCyberspace'
import { fluidFeetFalling } from '../../store/walkFluid'
import { useShip } from '../../store/useShip'
import { compilerInHand, podInHand, useTerrain } from '../../store/useTerrain'
import { isTool } from '../../lib/terrain/hotbarSlots'
import { fallState, useWalk } from '../../store/useWalk'
import { restDrop } from '../../store/walkWalls'
import { wellView } from '../../store/wellHold'
import { shipAtt } from '../../store/shipAttitude'

type V3 = [number, number, number]

/** Moves nobody walks: seen as a real jump (lib/live/viewer.ts). */
const JUMPS: ReadonlySet<string> = new Set(['spawn', 'hyperjump', 'enter-hyperspace'])
/** Farther than this in one frame, or faster than this over a longer one, is not a step: gibsons, and gibsons a second (a fall is fast). */
const LEAP = 6, LEAP_SPEED = 600
/** How far up or down a look is told of, so it is never quite along your up, where a facing has no side. */
const STEEP = Math.sin((80 * Math.PI) / 180)

const v = new Vector3()

/** A render vector's part along each Cyberspace axis. */
export function toCyberVector(r: { x: number; y: number; z: number }, axes: ViewAxes, out: V3): V3 {
  const part = (axis: 'x' | 'y' | 'z'): number => { const d = renderDirection(axes, axis); return r.x * d[0] + r.y * d[1] + r.z * d[2] }
  out[0] = part('x'); out[1] = part('y'); out[2] = part('z')
  return out
}

const last = { origin: null as Position | null, x: 0, y: 0, z: 0, t: 0, plane: -1 as number, walking: false, head: '' }
let originKey: { anchor: Position; scaleExp: number; origin: Position } | null = null
let rest: { at: Position; plane: number; y: number; until: number } | null = null
const look: V3 = [0, 0, 1], up: V3 = [0, 1, 0]
let faced = false
/** `look` and `up` are a flying ship's attitude: kept while it stands parked out of WALK. */
let shipFaced = false

/** What the hand holds, by its name on the wire: a tool or a block, in TERRAIN only. A key, a shard or anything else carried is never told of. */
export function heldName(): string {
  const t = useTerrain.getState()
  if (!t.active || useShip.getState().seated) return ''
  if (compilerInHand()) return 'tool:compiler'
  if (podInHand()) return 'tool:missile'
  const id = t.inventory.hotbar[t.inventory.slot] ?? 0
  return id > 0 && id < 1_000 && !isTool(id) ? `block:${id}` : ''
}

/** This frame of you, or null where there is nothing to tell of: not in the world, or zoomed out past gibsons. */
export function ownBody(tMs: number, nowMs: number): LiveFrame | null {
  const s = useCyberspace.getState()
  if (s.genesisId === null) { last.origin = null; return null }
  const axes = s.axes()
  const plane = s.headPlane as 0 | 1
  let origin: Position, x: number, y: number, z: number, mode = ON_FOOT
  if (s.walking) {
    const scaleExp = committedScale() ?? s.scaleExp
    if (scaleExp >= CONTINUOUS_SCALE_MIN) return null
    const anchor = committedAnchor() ?? s.anchor
    if (!originKey || originKey.anchor !== anchor || originKey.scaleExp !== scaleExp) originKey = { anchor, scaleExp, origin: alignedOrigin(anchor, scaleExp) }
    origin = originKey.origin
    const step = 2 ** scaleExp
    const at = toCyberVector(walkEye, axes, [0, 0, 0])
    x = (at[0] + 0.5) * step; y = (at[1] + 0.5) * step; z = (at[2] + 0.5) * step
    if (useShip.getState().seated) mode = ABOARD
    else if (fallState() !== null || fluidFeetFalling()) mode = IN_AIR
    else if (!useWalk.getState().gravity && !wellView.turned) mode = FLYING
    face(axes)
  } else {
    // Where your own screen stands you: at the end of what you walked or flew, landed on the chain yet or not.
    origin = ownStand(s)
    if (!rest || rest.at !== origin || rest.plane !== plane || nowMs > rest.until) rest = { at: origin, plane, y: 0.5 - restDrop(origin, plane).drop, until: nowMs + 2_000 }
    x = 0.5; y = rest.y; z = 0.5
    // Out of WALK you keep the way you faced; before any, the way your last move went.
    if (!faced) faceMoves()
    // The camera has let go of you in your ship: it stands parked, its nose and its top where they were (store/useShip.ts).
    if (useShip.getState().seated) mode = ABOARD
    else { up[0] = 0; up[1] = 1; up[2] = 0; shipFaced = false }
  }
  if (![x, y, z].every(Number.isFinite)) return null

  // A step, or a leap: a hop out of WALK, a portal, a respawn, another plane.
  const chain = s.spectate ? null : s.focusChain()
  const newest = chain?.[chain.length - 1]
  let jump: 0 | 1 | 2 = 0
  if (last.origin) {
    const o = last.origin
    const far = Math.hypot(x + Number(origin.x - o.x) - last.x, y + Number(origin.y - o.y) - last.y, z + Number(origin.z - o.z) - last.z)
    const dt = Math.max(0, tMs - last.t) / 1_000
    const leapt = far > Math.max(LEAP, LEAP_SPEED * dt) || (far > 0.05 && !s.walking) || (far > 0.2 && s.walking !== last.walking)
    const moved = newest !== undefined && newest.id !== last.head
    if (plane !== last.plane || (far > LEAP && moved && JUMPS.has(newest!.type))) jump = 2
    else if (leapt) jump = 1
  }
  last.origin = origin; last.x = x; last.y = y; last.z = z; last.t = tMs; last.plane = plane; last.walking = s.walking
  if (newest) last.head = newest.id

  // Dry, it only drifts (lib/ships/fuel.ts), whatever step its throttle is left on: no fire is told of.
  const seated = useShip.getState().seated
  const ship: ShipState | null = mode === ABOARD && seated ? [seated.id, shipFlight.fuelEmpty ? 0 : shipFlight.step, Math.round(Math.min(1, Math.max(0, shipFlight.fuelEmpty ? 0 : shipFlight.burn)) * 100)] : null
  return { t: tMs, origin, x, y, z, mode, plane, look: [...look], up: [...up], attitude: mode === ABOARD && shipFaced, item: heldName(), ship, jump }
}

/**
 * In WALK: your body's heading, raised or lowered by where you look. In a ship that flies, its whole attitude as it is
 * (store/shipAttitude.ts): the nose and the top, looping, rolled or upside down, never laid level or held off straight up.
 */
function face(axes: ViewAxes): void {
  if (shipAtt.on) {
    const n = shipAtt.nose, u = shipAtt.up
    look[0] = n[0]; look[1] = n[1]; look[2] = n[2]
    up[0] = u[0]; up[1] = u[1]; up[2] = u[2]
    faced = shipFaced = true
    return
  }
  shipFaced = false
  toCyberVector(v.set(0, 1, 0), axes, up)
  if (wellView.turned) { up[0] = wellView.up[0]; up[1] = wellView.up[1]; up[2] = wellView.up[2] }
  if (!walkFacing.valid) return
  const f = walkFacing.forward
  const rise = Math.min(STEEP, Math.max(-STEEP, f.x * up[0] + f.y * up[1] + f.z * up[2]))
  if (wellView.turned) { look[0] = f.x; look[1] = f.y; look[2] = f.z; faced = true; return }
  const h = toCyberVector(v.set(0, 0, -1).applyQuaternion(walkBody), axes, [0, 0, 0])
  const level = Math.sqrt(1 - rise * rise)
  for (let i = 0; i < 3; i++) look[i] = h[i] * level + up[i] * rise
  faced = true
}

function faceMoves(): void {
  const s = useCyberspace.getState()
  if (s.spectate) return
  const chain = s.focusChain()
  for (let i = chain.length - 1; i > 0 && i > chain.length - 50; i--) {
    if (chain[i].type === 'spawn') return
    const a = chain[i - 1].position, b = chain[i].position
    const dx = Number(b.x - a.x), dz = Number(b.z - a.z), n = Math.hypot(dx, dz)
    if (n > 0) { look[0] = dx / n; look[1] = 0; look[2] = dz / n; return }
  }
}

/** For tests, and another identity: forget the last frame. */
export function forgetOwnBody(): void {
  last.origin = null; last.head = ''; rest = null; faced = false; shipFaced = false; originKey = null
  look[0] = 0; look[1] = 0; look[2] = 1
}
