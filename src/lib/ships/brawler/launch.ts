/**
 * launch.ts - where the Brawler's missiles leave from: the mouths of the seven hex tubes in each of its two launchers
 * (brawler-final-pivots.json tubeMuzzles), one tube after another, the sides taking turns as the swarm pod's barrage
 * does (store/useSwarm.ts). From the seat the launchers are drawn where the seat places them (model.ts SEAT_UPRIGHT on
 * an upright phone), so a missile starts on the same line of sight as the mouth it is drawn leaving: the mouth in the
 * eye's own space, carried into the world at the ship's own size (BRAWLER_SCALE gibsons a unit). It leaves along the
 * flight line, straight ahead, before it turns for its target.
 *
 * And what the seat shows of the launchers (brawlerPod): a pod docked, the missiles you have, its Salvage, and how many
 * have left each side, written by the store (store/useSwarm.ts, store/useBrawler.ts) and read by the cockpit, its
 * display and the ship from outside. A few numbers, nothing kept.
 */

import { Matrix4, Vector3 } from 'three'
import { BRAWLER_EYE, BRAWLER_SCALE, launcherMatrix, type LauncherPlace } from './model'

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

/** What the seat shows of the launchers. */
export const brawlerPod = { docked: false, missiles: 0, salvage: 0, left: 0, right: 0 }
/** Where the seat draws the launchers now (the cockpit's layout sets it; null for their true place), and how far the eye looks down. */
export const brawlerSeat: { place: LauncherPlace | null; dip: number } = { place: null, dip: 0.03 }

/** A missile left the `side` launcher: counted for its lamps, its rings and the display. */
export function noteBrawlerLaunch(side: 1 | -1): void {
  if (side > 0) brawlerPod.right++; else brawlerPod.left++
}

const m = new Matrix4(), v = new Vector3()

/**
 * The mouth a missile leaves from, in the world: from the eye `eye` (the drawn frame) looking along the frame's F, with
 * its right R and its up V. `side` 1 the right launcher, -1 the left; `tube` which of the seven (it wraps).
 */
export function brawlerMuzzle(eye: readonly number[], f: { F: readonly number[]; R: readonly number[]; V: readonly number[] }, side: 1 | -1, tube: number, out: number[]): number[] {
  const n = TUBES_LOCAL.length
  const t = TUBES_LOCAL[(((Math.floor(Number.isFinite(tube) ? tube : 0)) % n) + n) % n]
  launcherMatrix(brawlerSeat.place, side, m)
  v.set(t[0], t[1], t[2]).applyMatrix4(m)
  // Into the eye's space as the cockpit draws it: from the eye, looking down by the seat's dip.
  v.x -= BRAWLER_EYE[0]; v.y -= BRAWLER_EYE[1]; v.z -= BRAWLER_EYE[2]
  const c = Math.cos(brawlerSeat.dip), s = Math.sin(brawlerSeat.dip)
  const y = v.y * c - v.z * s, z = v.y * s + v.z * c
  const k = BRAWLER_SCALE
  for (let a = 0; a < 3; a++) out[a] = eye[a] + k * (v.x * f.R[a] + y * f.V[a] - z * f.F[a])
  return out
}
