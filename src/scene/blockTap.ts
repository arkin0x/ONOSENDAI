/**
 * blockTap.ts - a hyperspace block's cube takes a tap near it, not only on it (owner, 2026-12-13: "its hard to tap on
 * a block because the plane-based tapping takes over").
 *
 * A block's cube (StopCubes) is drawn 10 px to 16 px across in a wide view, and turning. Its raycast was its own
 * faces, so a fingertip a few pixels off the cube, or a cube that turned its corner away between the press and the
 * click (R3F calls onClick only for an object the press hit too), met nothing, and the tap went on to VIEW's work
 * plane, which moved the cursor instead (lib/viewTap.ts). Now a cube takes a ray that passes within BLOCK_FINGER_REACH_PX
 * of its middle on screen with a finger (a 48 px target, a fingertip and then some), BLOCK_MOUSE_REACH_PX with a mouse,
 * or its own faces where those are larger. A wider net must not take what was meant for a block next to it: a cube
 * leaves the tap to another block under the same tap that lies nearer the ray on screen (nearerBlockUnder), as the
 * landfall dots already pick the dot nearest the ray (StopField nearestDot). Nor does it reach through Earth: a cube
 * on the planet's far side takes no tap by the wider net.
 *
 * VIEW's own tap (scene/ViewTapLayer.tsx) asks stopUnder too: a finger on a block draws no ghost and no grid, and
 * held still it stays a press on the block, whose click selects it, as a press on a star does.
 */

import { Mesh, Vector3, type Intersection, type Object3D, type PerspectiveCamera, type Raycaster } from 'three'
import { STOP_TAP } from './TapTarget'

/** How far from a block's middle on screen a finger still takes it, CSS pixels: a 48 px target. */
export const BLOCK_FINGER_REACH_PX = 24
/** The same for a mouse, which lands where it is pointed: a 24 px target round a 10 px to 16 px cube. */
export const BLOCK_MOUSE_REACH_PX = 12

/** A globe in render space (Earth's centre and radius, in cells), which a block behind it is hidden by. */
export interface BlockGlobe { centre: readonly [number, number, number]; radius: number }

/** How far from a block's middle a tap still takes it, CSS pixels, by the input that made it. Pure. */
export function blockReachPx(finger: boolean): number {
  return finger ? BLOCK_FINGER_REACH_PX : BLOCK_MOUSE_REACH_PX
}

const centre = new Vector3()
const closest = new Vector3()

/** Whether the line from the eye `o` to `p` passes inside the globe (a hair under its radius, so a block on the near crust stays seen). Pure. */
export function hiddenByGlobe(g: BlockGlobe, o: Vector3, p: Vector3): boolean {
  const [cx, cy, cz] = g.centre
  const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z
  const len2 = dx * dx + dy * dy + dz * dz
  if (!(len2 > 0)) return false
  const t = Math.max(0, Math.min(1, ((cx - o.x) * dx + (cy - o.y) * dy + (cz - o.z) * dz) / len2))
  const qx = o.x + dx * t - cx, qy = o.y + dy * t - cy, qz = o.z + dz * t - cz
  const r = g.radius * 0.99
  return qx * qx + qy * qy + qz * qz < r * r
}

/**
 * A block cube's raycast (see the file's head): its own faces, and where they miss, a hit where the ray passes within
 * `reachPx()` CSS pixels of the cube's middle on a canvas `screenHeight()` CSS pixels tall, at the depth of that
 * middle, its `distanceToRay` the miss in render units (nearerBlockUnder compares it). None behind `globe()`.
 */
export function blockRaycast(
  screenHeight: () => number, reachPx: () => number, globe: () => BlockGlobe | null = () => null,
): (this: Mesh, raycaster: Raycaster, hits: Intersection[]) => void {
  return function raycast(this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
    const before = hits.length
    Mesh.prototype.raycast.call(this, raycaster, hits)
    if (hits.length > before) return
    const cam = raycaster.camera as PerspectiveCamera | undefined
    const height = screenHeight()
    if (!cam || !(cam as { isPerspectiveCamera?: boolean }).isPerspectiveCamera || !(height > 0)) return
    const ray = raycaster.ray
    this.getWorldPosition(centre)
    const t = centre.clone().sub(ray.origin).dot(ray.direction)
    if (!(t > raycaster.near && t < raycaster.far)) return
    ray.at(t, closest)
    const miss = closest.distanceTo(centre)
    const perPx = (2 * Math.tan((cam.fov * Math.PI) / 360)) / height
    if (miss > reachPx() * perPx * t) return
    const g = globe()
    if (g && hiddenByGlobe(g, ray.origin, centre)) return
    hits.push({ distance: t, distanceToRay: miss, point: closest.clone(), object: this })
  }
}

/** How far off the ray a hit lies, as an angle seen from the eye (proportional to pixels on screen); 0 on a face. */
function offRay(i: { distance: number; distanceToRay?: number }): number {
  return (i.distanceToRay ?? 0) / Math.max(i.distance, 1e-9)
}

/**
 * Whether another hyperspace block under the same tap (`intersections`, R3F's) lies nearer the ray on screen than
 * `self`'s own hit (`ownHit`, or its first): then the tap is that block's, and `self` lets the event travel on to it.
 * A dot of the landfall field passes the dot it picked (StopField pick). Pure.
 */
export function nearerBlockUnder(
  intersections: ReadonlyArray<{ object: Object3D; distance: number; distanceToRay?: number }>, self: Object3D,
  ownHit?: { distance: number; distanceToRay?: number },
): boolean {
  const own = ownHit ?? intersections.find((i) => i.object === self)
  if (!own) return false
  const mine = offRay(own)
  return intersections.some((i) => i.object !== self && i.object.userData?.tapPriority === STOP_TAP && offRay(i) < mine)
}

const stopHits: Intersection[] = []

/**
 * The nearest hyperspace block a ray meets among `targets` (R3F's tap targets: a cube, the landfall dots, the nearest
 * port's dot), by each one's own raycast (the wider nets above and StopField's fingerPick), as its click would; null
 * when none. Read by VIEW's tap (ViewTapLayer opensUnder): a finger on a block is a press on it.
 */
export function stopUnder(raycaster: Raycaster, targets: ReadonlyArray<Object3D>): { object: Object3D; distance: number } | null {
  let best: { object: Object3D; distance: number } | null = null
  for (const o of targets) {
    if (o.userData?.tapPriority !== STOP_TAP) continue
    stopHits.length = 0
    o.raycast(raycaster, stopHits)
    for (const h of stopHits) if (!best || h.distance < best.distance) best = { object: o, distance: h.distance }
  }
  stopHits.length = 0
  return best
}
