/**
 * portalRegistry.ts - the portal windows drawn now (scene/PortalWindow.tsx),
 * and the budget for their live views (scene/PortalMirrors.tsx).
 *
 * A live view is a second picture of the world, so it is rationed for the
 * owner's phone (DECK-0003 §1.20, the view through the window):
 *
 * | Rule | Value |
 * |---|---|
 * | live views at once | 1 on a touch screen, 2 otherwise (MIRROR.maxLive) |
 * | picture size | 160 pixels square on a touch screen, 256 otherwise |
 * | how often each is drawn | every 3rd frame |
 * | which | the nearest on screen, within 48 cells of the camera |
 * | only when | the far end is in the scene now: in the plane on show and within the reach shards are drawn at (192 cells) |
 * | otherwise | the shimmer |
 *
 * The far end's shapes are what the scene already holds: nothing is fetched
 * or opened for a view, and a far end not yet found shows the shimmer.
 */

import type { Mesh, Object3D, ShaderMaterial } from 'three'

export interface WindowEntry {
  /** The hidden item the window was drawn for, or null (not in the world). */
  item: string | null
  mesh: Mesh
  material: ShaderMaterial
}

const windows = new Set<WindowEntry>()
let nearOnScreen = 0

/** Add a window; the return takes it away. */
export function registerWindow(w: WindowEntry): () => void {
  windows.add(w)
  // Until the first look, assume it is near, so its first frames are drawn.
  nearOnScreen = Math.max(nearOnScreen, 1)
  return () => { windows.delete(w) }
}

/** Every window drawn now. */
export function windowsNow(): ReadonlySet<WindowEntry> {
  return windows
}

/**
 * What is drawn for you alone and never into a window's live view: SELECT's
 * arrow, the arrival ring. Hidden while a view is drawn, put back after.
 */
export const ownOnly: Object3D[] = []

/** Keep an object out of every live view while it is drawn; the return lets it in again. */
export function keepOutOfViews(o: Object3D): () => void {
  ownOnly.push(o)
  return () => { const i = ownOnly.indexOf(o); if (i >= 0) ownOnly.splice(i, 1) }
}

/** Whether an object is drawn at all: it and every group above it visible (farCull and WorldShards hide groups). */
export function shownInScene(o: Object3D): boolean {
  for (let n: Object3D | null = o; n; n = n.parent) if (!n.visible) return false
  return true
}

/** How many windows were on screen at the last look, near or far (PortalMirrors): each one's shimmer moves every frame. */
export function setNearOnScreen(n: number): void {
  nearOnScreen = n
}

/** Whether a window on screen needs every frame (its shimmer moves on continuous time, never in steps): scene/frameDriver.tsx viewBusy. */
export function portalsAnimating(): boolean {
  return windows.size > 0 && nearOnScreen > 0
}

/** The live views' budget (see the table above). */
export const MIRROR = {
  maxLive: 2,
  maxLiveTouch: 1,
  size: 256,
  sizeTouch: 160,
  every: 3,
  nearCells: 48,
  destReachCells: 192,
} as const

/** One window as the budget weighs it. */
export interface MirrorCandidate {
  id: number
  /** From the camera, in cells. */
  distance: number
  onScreen: boolean
  /** Its portal leads somewhere, in the plane on show, within destReachCells of the render origin. */
  farEndInScene: boolean
}

/**
 * Which windows get a live view this frame: the nearest that qualify, at most
 * `max`, nearest first, written into `out` (its length set to the count, which
 * is returned). The first `n` of `cands` are read. Allocates nothing: it runs
 * every frame (scene/PortalMirrors.tsx).
 */
export function pickLive(cands: readonly MirrorCandidate[], n: number, max: number, out: number[]): number {
  out.length = 0
  for (let k = 0; k < max; k++) {
    let best = -1
    for (let i = 0; i < n; i++) {
      const c = cands[i]
      if (!c.onScreen || !c.farEndInScene || c.distance > MIRROR.nearCells || out.indexOf(c.id) >= 0) continue
      if (best < 0 || c.distance < cands[best].distance) best = i
    }
    if (best < 0) break
    out.push(cands[best].id)
  }
  return out.length
}

/** pickLive into a fresh list: for tests and anything not run every frame. */
export function chooseLive(cands: readonly MirrorCandidate[], max: number): number[] {
  const out: number[] = []
  pickLive(cands, cands.length, max, out)
  return out
}

/** Whether this frame draws the live views (every MIRROR.every frames). */
export function mirrorFrame(frame: number): boolean {
  return frame % MIRROR.every === 0
}
