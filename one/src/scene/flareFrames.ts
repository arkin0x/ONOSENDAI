/**
 * flareFrames.ts - when a beacon flare's plume asks for every frame (review
 * of #1250, B1: a plume anywhere in the sector must not keep a phone
 * rendering for its ten minutes).
 *
 * Only a plume near enough to read (within PLUME_NEAR of where the view is,
 * lib/flare/flareView.ts) and on screen moves on its own: the frame driver
 * keeps frames coming for it (scene/frameDriver.tsx viewBusy, as for a
 * window's shimmer: portalRegistry portalsAnimating). Any other plume is
 * drawn as it was at the last frame drawn for something else, so it holds
 * still, and costs nothing while nothing else moves. Under reduced motion
 * none asks.
 *
 * Each plume says where it stands every frame it is drawn (scene/Flares.tsx
 * Plume) and goes from the set when it is no longer drawn.
 */

import { Box3, Frustum, Matrix4, Vector3, type Camera } from 'three'
import { reducedMotionNow } from '../lib/reducedMotion'

/** The plumes that move on their own now, by key. */
const moving = new Set<string>()

/** Note whether the plume `key` moves on its own this frame: near enough to read, and on screen. */
export function notePlume(key: string, near: boolean, onScreen: boolean): void {
  if (near && onScreen) moving.add(key)
  else moving.delete(key)
}

/** The plume `key` is no longer drawn. */
export function dropPlume(key: string): void {
  moving.delete(key)
}

/** Whether a plume moves on its own: the frame driver keeps frames coming (never under reduced motion). */
export function flaresAnimating(): boolean {
  return moving.size > 0 && !reducedMotionNow()
}

/** For tests: none moving. */
export function resetPlumeFramesForTest(): void {
  moving.clear()
}

/**
 * The space a plume can fill in its own frame (gibsons, from the foot of its
 * cell): its hundred-gibson column, the fan's spread and the fog at its foot,
 * generously.
 */
export const PLUME_BOX = new Box3(new Vector3(-60, -8, -60), new Vector3(61, 132, 61))

const frustum = new Frustum()
const projection = new Matrix4()
const box = new Box3()

/** Whether a plume drawn with `matrixWorld` is in `camera`'s view at all. */
export function plumeOnScreen(matrixWorld: Matrix4, camera: Camera): boolean {
  camera.updateMatrixWorld()
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  frustum.setFromProjectionMatrix(projection)
  box.copy(PLUME_BOX).applyMatrix4(matrixWorld)
  return frustum.intersectsBox(box)
}
