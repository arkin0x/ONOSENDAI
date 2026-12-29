/**
 * launch.ts - where the Brawler's missiles leave from: the mouths of the seven hex tubes in each of its two launchers
 * (brawler-final-pivots.json tubeMuzzles), one tube after another, the sides taking turns as the swarm pod's barrage
 * does (store/useSwarm.ts). From the seat the launchers are drawn where the seat places them (model.ts SEAT_UPRIGHT on
 * an upright phone), so a missile starts on the same line of sight as the mouth it is drawn leaving: the mouth in the
 * eye's own space, carried into the world at the ship's own size (BRAWLER_SCALE gibsons a unit). It leaves along the
 * way its tube points (brawlerLaunch), before it turns for its target.

 * What the launchers show of your pod is the seat's (lib/ships/seatWeapon.ts seatPod).
 */

import { Matrix4, Vector3 } from 'three'
import { BRAWLER_EYE, BRAWLER_SCALE, launcherMatrix, type LauncherPlace } from './model'
import { shipDrive } from '../drive'
import { DART_NOSE, DART_NOSE_BASE, DART_NOSE_R } from '../../swarm/dartShape'
import { claimTube } from './tubeRack'
import { splayAt } from './splay'

/** The right launcher's seven tube mouths, the middle first, in the ship's units (the model's own pivots). */
const TUBES_SHIP: ReadonlyArray<readonly [number, number, number]> = [
  [1.6249, 2.0321, -1.6896], [1.8891, 1.9866, -2.2642], [1.7091, 2.2982, -2.2483], [1.4449, 2.3437, -1.6737],
  [1.3606, 2.0776, -1.115], [1.5406, 1.766, -1.1308], [1.8048, 1.7205, -1.7054],
]
/** The same mouths in the launcher's own frame, so they ride it wherever it is placed. */
export const TUBES_LOCAL: ReadonlyArray<readonly [number, number, number]> = (() => {
  const inv = launcherMatrix(null, 1).invert()
  return TUBES_SHIP.map((p) => { const v = new Vector3(...p).applyMatrix4(inv); return [v.x, v.y, v.z] as const })
})()

/**
 * Where the seat draws the launchers now (the cockpit's layout sets it; null for their true place), how far the eye
 * looks down, and the cockpit's own matrix (its motion, the dip and the eye: look/cockpitSway.ts), the very one it
 * draws with, shared so a leaving missile is drawn through it too (null with no Brawler cockpit), and the place in the
 * cockpit's own drawing order a leaving missile takes: after the launchers and the missiles in their tubes, before
 * their rings, flashes and display (the cockpit is drawn with the see-through things, after everything solid).
 */
export const brawlerSeat: { place: LauncherPlace | null; dip: number; rig: Matrix4 | null; order: number | null; hand: 1 | -1 } = { place: null, dip: 0.03, rig: null, order: null, hand: 1 }

/*
 * `hand`: -1 when the field is drawn mirrored (its cells to the scene's units turn left-handed: the game's own axes
 * draw cell Z outward, game/GameView.tsx AXES), set as the swarm's drawing places the field (scene/SwarmFx.tsx). Then
 * the launch frame's R (lib/swarm/swarmFlight.ts frameOf, the look crossed with up in cells) points to the screen's
 * LEFT, and a right launcher's mouth carried into the world along it landed on the left (owner, 2026-12-29: "some of
 * the missiles seem to jump after they exit the launcher, and they jump very far to the right or left in the center of
 * the frame": from the seat each missile was drawn leaving its own tube, then handed over to a flight that began at
 * the other launcher, so it slid across the middle of the screen). The screen's right in cells is hand x R.
 */

/**
 * A missile leaving a seat's tube (owner, 2026-12-28, the third time: "missiles are still behind the swarm pod tubes
 * during launch from cockpit view"), in ship units of its travel along the tube: it is drawn in the cockpit's own
 * space, through the launcher it leaves (scene/SwarmFx.tsx, the seat's pass), first as the very missile in the tube
 * (its point, its size, its turn: tubeMissiles.ts tubeMissileShape), growing to a dart's size by `grow`; between
 * `from` and `to` it passes over to its place in the world, where it flies on.
 */
export const SEAT_LEAVE = { grow: 1.6, from: 1.6, to: 3.2 } as const

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** How much a leaving missile `travel` ship units out is drawn at its place in the world (0 in the tube, 1 handed over). */
export const seatHandOver = (travel: number): number => smooth(SEAT_LEAVE.from, SEAT_LEAVE.to, travel)

/**
 * The dart's point `d` (its own frame, cells, +Z ahead: lib/swarm/dartShape.ts) as it leaves tube `tube` from the seat,
 * `travel` ship units out along the tube and turned `spin` more round it, in the launcher's own frame (the right one's;
 * the left is its mirror through launcherMatrix). At travel 0 its Prismite nose is the tube's missile: the same point,
 * the same length, the same base cut at the same rake. The seat's pass (scene/SwarmFx.tsx NEAR_PASS) does the same sums.
 */
export function seatLeavePoint(sh: { tips: readonly number[]; radius: number; length: number; rake: readonly [number, number] }, tube: number, travel: number, spin: number, d: readonly number[], out: number[]): number[] {
  const i = 4 * tubeOf(tube)
  const g = smooth(0, SEAT_LEAVE.grow, travel), k = 1 / BRAWLER_SCALE
  const sxy = (1 - g) * (sh.radius / DART_NOSE_R) + g * k, sz = (1 - g) * (sh.length / (DART_NOSE - DART_NOSE_BASE)) + g * k
  const r = sh.tips[i + 3] + spin, c = Math.cos(r), s = Math.sin(r)
  const x = sxy * (c * d[0] - s * d[1]), y = -sxy * (s * d[0] + c * d[1]), z = -sz * (d[2] - DART_NOSE) + (1 - g) * (sh.rake[0] * x + sh.rake[1] * y)
  out[0] = sh.tips[i] + x
  out[1] = sh.tips[i + 1] + y
  out[2] = sh.tips[i + 2] + z - travel
  return out
}

const m = new Matrix4(), v = new Vector3(), d = new Vector3()

/** Which of the seven tubes a launch takes: they take turns, the sides one after another (wraps). */
export const tubeOf = (tube: number): number => { const n = TUBES_LOCAL.length; return (((Math.floor(Number.isFinite(tube) ? tube : 0)) % n) + n) % n }

/**
 * The mouth a missile leaves from, in the world: from the eye `eye` (the drawn frame) looking along the frame's F, with
 * its right R and its up V. `side` 1 the right launcher, -1 the left; `tube` which of the seven (it wraps). From the
 * seat the launchers are where the seat draws them; seen from outside (shipDrive.outsideAim: VIEW behind you, the eye the
 * pilot's and F the ship's nose) where the model has them, with no seat dip. `splay`: how far LAUNCH has swung the launchers out (splay.ts).
 */
export function brawlerMuzzle(eye: readonly number[], f: { F: readonly number[]; R: readonly number[]; V: readonly number[] }, side: 1 | -1, tube: number, out: number[], dir?: number[], splay = 0): number[] {
  const t = TUBES_LOCAL[tubeOf(tube)]
  const outside = shipDrive.outsideAim
  launcherMatrix(outside ? null : brawlerSeat.place, side, m, splay)
  v.set(t[0], t[1], t[2]).applyMatrix4(m)
  // Into the eye's space as the cockpit draws it: from the eye, looking down by the seat's dip.
  v.x -= BRAWLER_EYE[0]; v.y -= BRAWLER_EYE[1]; v.z -= BRAWLER_EYE[2]
  const dip = outside ? 0 : brawlerSeat.dip
  const c = Math.cos(dip), s = Math.sin(dip)
  const y = v.y * c - v.z * s, z = v.y * s + v.z * c
  const k = BRAWLER_SCALE
  const h = brawlerSeat.hand < 0 ? -1 : 1
  for (let a = 0; a < 3; a++) out[a] = eye[a] + k * (h * v.x * f.R[a] + y * f.V[a] - z * f.F[a])
  if (dir) {
    // The way the tube points as it is drawn (the launcher's -Z), the same way into the world.
    d.set(0, 0, -1).transformDirection(m)
    const dy = d.y * c - d.z * s, dz = d.y * s + d.z * c
    for (let a = 0; a < 3; a++) dir[a] = h * d.x * f.R[a] + dy * f.V[a] - dz * f.F[a]
    const l = Math.hypot(dir[0], dir[1], dir[2])
    if (l > 1e-9) for (let a = 0; a < 3; a++) dir[a] /= l
    else for (let a = 0; a < 3; a++) dir[a] = f.F[a]
  }
  return out
}

/**
 * Where a launch from the `side` launcher at `now` (ms) leaves and which way (owner, 2026-12-28: "the missiles still
 * dont look like they are coming out of the tubes"): the next tube in the order takes it (tubeRack.ts claimTube) and
 * its missile goes; the flying missile starts along that tube, its Prismite nose at the mouth where the tube's missile
 * sat (lib/swarm/dartShape.ts DART_NOSE back from it), so it slides out. `out` its middle, `dir` the tube's way.
 */
export function brawlerLaunch(eye: readonly number[], f: { F: readonly number[]; R: readonly number[]; V: readonly number[] }, side: 1 | -1, now: number, out: number[], dir: number[]): number[] {
  // The tube as it points now, swung out while LAUNCH is held (splay.ts): the missile leaves along it.
  lastSplay = splayAt(now)
  brawlerMuzzle(eye, f, side, claimTube(side, now), out, dir, lastSplay)
  for (let a = 0; a < 3; a++) out[a] -= DART_NOSE * dir[a]
  return out
}

let lastSplay = 0
/** How far the launchers were swung out at the last launch (splay.ts): its leaving is drawn through them as they were. */
export const lastLaunchSplay = (): number => lastSplay
