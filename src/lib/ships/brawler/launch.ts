/**
 * launch.ts - where the Brawler's missiles leave from: the mouths of the seven hex tubes in each of its two launchers
 * (brawler-final-pivots.json tubeMuzzles), one tube after another, the sides taking turns as the swarm pod's barrage
 * does (store/useSwarm.ts). From the seat the launchers are drawn where the seat places them (model.ts SEAT_UPRIGHT on
 * an upright phone), so a missile starts on the same line of sight as the mouth it is drawn leaving: the mouth in the
 * eye's own space, carried into the world at the ship's own size (BRAWLER_SCALE gibsons a unit). It leaves along the
 * way its tube points (brawlerLaunch), before it turns for its target.

 * What the launchers show of your pod is the seat's (lib/ships/seatWeapon.ts seatPod).
 */

import { Matrix4, type Object3D, Vector3 } from 'three'
import { BRAWLER_EYE, BRAWLER_SCALE, launcherMatrix, type LauncherPlace } from './model'
import { shipDrive } from '../drive'
import { DART_NOSE } from '../../swarm/dartShape'
import { claimTube } from './tubeRack'
import { splayAt } from './splay'
import { drawnFresh, fieldFresh, swarmDrawn } from '../../swarm/swarmDrawn'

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
 * Where the launchers were last drawn: `eye`, the camera's world matrix as the seat's cockpit drew round it
 * (brawlerCockpit.ts, with brawlerSeat.rig the cockpit's own matrix), and when; `ship`, your ship's model seen from
 * behind (brawlerOutside.ts: its ship units into the scene), or null.
 */
export const brawlerDrawn: { eye: Matrix4; eyeAt: number; ship: Object3D | null } = { eye: new Matrix4(), eyeAt: -Infinity, ship: null }

const toPaths = new Matrix4(), at = new Matrix4(), place = new Matrix4(), grow = new Matrix4()
/**
 * The mouth of tube `tube` of the `side` launcher (1 the right one as drawn, -1 the left), flipped by `splay`, where it
 * is drawn now, in the swarm's paths (lib/swarm/swarmDrawn.ts): from the seat through the cockpit's own matrices (the
 * camera, the cockpit's matrix, the launcher's), from behind through the ship's model. Its way (unit) into `dir`. False
 * when it was not drawn in the field's last two frames (the caller falls back to brawlerMuzzle's sums).
 */
export function drawnMouth(side: 1 | -1, tube: number, splay: number, out: number[], dir: number[]): boolean {
  if (!fieldFresh()) return false
  toPaths.copy(swarmDrawn.field).invert()
  if (shipDrive.outsideAim) {
    const ship = brawlerDrawn.ship
    if (!ship) return false
    at.multiplyMatrices(toPaths, ship.matrixWorld).multiply(launcherMatrix(null, side, place, splay))
  } else {
    if (!brawlerSeat.rig || !drawnFresh(brawlerDrawn.eyeAt)) return false
    // The cockpit is drawn in the eye's space in ship units; the world round the eye is BRAWLER_SCALE x the field's
    // own scale bigger (scene/SwarmFx.tsx uNearScale).
    const k = BRAWLER_SCALE * swarmDrawn.field.getMaxScaleOnAxis()
    at.multiplyMatrices(toPaths, brawlerDrawn.eye).multiply(grow.makeScale(k, k, k)).multiply(brawlerSeat.rig).multiply(launcherMatrix(brawlerSeat.place, side, place, splay))
  }
  const t = TUBES_LOCAL[tubeOf(tube)]
  v.set(t[0], t[1], t[2]).applyMatrix4(at)
  d.set(0, 0, -1).transformDirection(at)
  if (![v.x, v.y, v.z, d.x, d.y, d.z].every(Number.isFinite)) return false
  out[0] = v.x; out[1] = v.y; out[2] = v.z
  dir[0] = d.x; dir[1] = d.y; dir[2] = d.z
  return true
}

/** Where the last launch's mouth came from: the drawn launcher ('drawn') or brawlerMuzzle's sums ('sums'). For tests and probes. */
export let lastLaunchFrom: 'drawn' | 'sums' = 'sums'
/** How many launches started from each, since the page loaded. For probes (scripts/brawler-r9-shots.mjs). */
export const launchTally = { drawn: 0, sums: 0 }

/**
 * Where a launch from the `side` launcher at `now` (ms) leaves and which way (owner, 2026-12-28: "the missiles still
 * dont look like they are coming out of the tubes"; 2026-12-29, round 9, the third time: "every missile must start in a
 * swarm pod tube"): the next tube in the order takes it (tubeRack.ts claimTube) and its missile goes; the flying missile
 * starts along that tube as it is drawn this moment (drawnMouth: the very matrices the launcher was drawn with, so it
 * cannot start anywhere else), its Prismite nose at the mouth where the tube's missile sat (lib/swarm/dartShape.ts
 * DART_NOSE back from it), so it slides out. `out` its middle, `dir` the tube's way. Nothing drawn lately (a test, a
 * frame not yet up): brawlerMuzzle's sums, from the eye.
 */
export function brawlerLaunch(eye: readonly number[], f: { F: readonly number[]; R: readonly number[]; V: readonly number[] }, side: 1 | -1, now: number, out: number[], dir: number[]): number[] {
  // The tube as it points now, flipped up while LAUNCH is held (splay.ts): the missile leaves along it.
  const splay = splayAt(now)
  const tube = claimTube(side, now)
  lastLaunchFrom = drawnMouth(side, tube, splay, out, dir) ? 'drawn' : 'sums'
  launchTally[lastLaunchFrom]++
  if (lastLaunchFrom === 'sums') brawlerMuzzle(eye, f, side, tube, out, dir, splay)
  for (let a = 0; a < 3; a++) out[a] -= DART_NOSE * dir[a]
  return out
}
