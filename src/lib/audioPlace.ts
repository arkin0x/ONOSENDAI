/**
 * audioPlace.ts: where the ears and the world's sources are, told to the
 * audio graph only when it changes, as plain values.
 *
 * three's AudioListener and PositionalAudio, moved every frame, schedule a
 * linear ramp on every one of their parameters each frame: nine on the
 * listener, six on each source. A parameter with a ramp on its timeline is
 * worked out sample by sample, so a panner (HRTF most of all) does its
 * whole sum for every sample, not once a block: an audio item playing made
 * the page slower (arkinox, 2026-12-02, Android: "perf seems bad when audio
 * is playing"). Here a value is set only when it has moved more than
 * PLACE_EPSILON, and directly (AudioParam value), with no ramp: standing
 * still, nothing is sent at all; turning, only the parameters that change.
 * The panner already blends between directions itself.
 */

/** Smaller moves than this, in scene units (or of a unit direction), are not sent. */
export const PLACE_EPSILON = 1e-4

/** A parameter as this sets it: its value, nothing scheduled. */
interface Param { value: number }

/** The parts of a Web Audio listener this uses; the old browsers' setters where the parameters are missing. */
export interface ListenerLike {
  positionX?: Param; positionY?: Param; positionZ?: Param
  forwardX?: Param; forwardY?: Param; forwardZ?: Param
  upX?: Param; upY?: Param; upZ?: Param
  setPosition?: (x: number, y: number, z: number) => void
  setOrientation?: (x: number, y: number, z: number, ux: number, uy: number, uz: number) => void
}

/** The parts of a panner this uses. */
export interface PannerLike {
  positionX?: Param; positionY?: Param; positionZ?: Param
  setPosition?: (x: number, y: number, z: number) => void
}

/** What was last sent, so the same is never sent twice; NaN until the first. */
export type Sent = Float64Array

/** A fresh record for sendListener (9 values) or sendSource (3). */
export function sentRecord(n: 9 | 3): Sent {
  return new Float64Array(n).fill(NaN)
}

const moved = (a: number, b: number): boolean => !(Math.abs(a - b) <= PLACE_EPSILON)

/**
 * Tell the listener where it is (`pos`) and where it faces (`fwd`, `up`),
 * only what moved since `last`. How many values were set, for tests.
 */
export function sendListener(l: ListenerLike, last: Sent, pos: readonly number[], fwd: readonly number[], up: readonly number[]): number {
  const v = [pos[0], pos[1], pos[2], fwd[0], fwd[1], fwd[2], up[0], up[1], up[2]]
  if (l.positionX && l.forwardX && l.upX) {
    const params = [l.positionX, l.positionY, l.positionZ, l.forwardX, l.forwardY, l.forwardZ, l.upX, l.upY, l.upZ]
    let n = 0
    for (let i = 0; i < 9; i++) {
      if (!moved(v[i], last[i])) continue
      const p = params[i]
      if (p) p.value = v[i]
      last[i] = v[i]
      n++
    }
    return n
  }
  let n = 0
  if (v.slice(0, 3).some((x, i) => moved(x, last[i]))) { l.setPosition?.(v[0], v[1], v[2]); for (let i = 0; i < 3; i++) last[i] = v[i]; n += 3 }
  if (v.slice(3).some((x, i) => moved(x, last[i + 3]))) { l.setOrientation?.(v[3], v[4], v[5], v[6], v[7], v[8]); for (let i = 3; i < 9; i++) last[i] = v[i]; n += 6 }
  return n
}

/** Tell a source where it is, only what moved since `last`. How many values were set. */
export function sendSource(p: PannerLike, last: Sent, at: readonly number[]): number {
  if (p.positionX && p.positionY && p.positionZ) {
    const params = [p.positionX, p.positionY, p.positionZ]
    let n = 0
    for (let i = 0; i < 3; i++) {
      if (!moved(at[i], last[i])) continue
      params[i].value = at[i]
      last[i] = at[i]
      n++
    }
    return n
  }
  if (!at.some((x, i) => moved(x, last[i]))) return 0
  p.setPosition?.(at[0], at[1], at[2])
  for (let i = 0; i < 3; i++) last[i] = at[i]
  return 3
}
