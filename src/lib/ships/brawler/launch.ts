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
import { DART_NOSE } from '../../swarm/dartShape'
import { claimTube } from './tubeRack'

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

/** Where the seat draws the launchers now (the cockpit's layout sets it; null for their true place), and how far the eye looks down. */
export const brawlerSeat: { place: LauncherPlace | null; dip: number } = { place: null, dip: 0.03 }

const m = new Matrix4(), v = new Vector3(), d = new Vector3()

/** Which of the seven tubes a launch takes: they take turns, the sides one after another (wraps). */
export const tubeOf = (tube: number): number => { const n = TUBES_LOCAL.length; return (((Math.floor(Number.isFinite(tube) ? tube : 0)) % n) + n) % n }

/**
 * The mouth a missile leaves from, in the world: from the eye `eye` (the drawn frame) looking along the frame's F, with
 * its right R and its up V. `side` 1 the right launcher, -1 the left; `tube` which of the seven (it wraps). From the
 * seat the launchers are where the seat draws them; seen from outside (shipDrive.outsideAim: VIEW behind you, the eye the
 * pilot's and F the ship's nose) where the model has them, with no seat dip.
 */
export function brawlerMuzzle(eye: readonly number[], f: { F: readonly number[]; R: readonly number[]; V: readonly number[] }, side: 1 | -1, tube: number, out: number[], dir?: number[]): number[] {
  const t = TUBES_LOCAL[tubeOf(tube)]
  const outside = shipDrive.outsideAim
  launcherMatrix(outside ? null : brawlerSeat.place, side, m)
  v.set(t[0], t[1], t[2]).applyMatrix4(m)
  // Into the eye's space as the cockpit draws it: from the eye, looking down by the seat's dip.
  v.x -= BRAWLER_EYE[0]; v.y -= BRAWLER_EYE[1]; v.z -= BRAWLER_EYE[2]
  const dip = outside ? 0 : brawlerSeat.dip
  const c = Math.cos(dip), s = Math.sin(dip)
  const y = v.y * c - v.z * s, z = v.y * s + v.z * c
  const k = BRAWLER_SCALE
  for (let a = 0; a < 3; a++) out[a] = eye[a] + k * (v.x * f.R[a] + y * f.V[a] - z * f.F[a])
  if (dir) {
    // The way the tube points as it is drawn (the launcher's -Z), the same way into the world.
    d.set(0, 0, -1).transformDirection(m)
    const dy = d.y * c - d.z * s, dz = d.y * s + d.z * c
    for (let a = 0; a < 3; a++) dir[a] = d.x * f.R[a] + dy * f.V[a] - dz * f.F[a]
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
  brawlerMuzzle(eye, f, side, claimTube(side, now), out, dir)
  for (let a = 0; a < 3; a++) out[a] -= DART_NOSE * dir[a]
  return out
}
