/**
 * viewWalk.ts - a walk among walls, under ceilings and over open ground with VIEW behind you, the same every time: what
 * viewClearOfSolid.test.ts holds the camera to. viewWalk.v2.json is what v2 at 629f5dfcd drew on it, before the camera
 * knew the ground from a wall: `[frame, position, turn, near plane]` of every fifth frame.
 */
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { openLength } from '../../lib/terrain/raycast'
import type { FollowFrame } from '../followCam'

export type Solid = (i: number, j: number, k: number) => boolean
type Free = FollowFrame['free']

/** Room as the field's blocks give it (followRoom.ts), for a world told by `solid`, cells whole numbers from 0. */
export const roomIn = (solid: Solid): Free => (from, dir, length, right, up) => {
  let best = length
  for (let n = 0; n < 5; n++) {
    const e = dir.clone().multiplyScalar(length)
    if (n > 0) e.addScaledVector(right, n & 1 ? 0.22 : -0.22).addScaledVector(up, n & 2 ? 0.22 : -0.22)
    best = Math.min(best, openLength(from.x - 0.5, from.y - 0.5, from.z - 0.5, e.x, e.y, e.z, best, solid))
  }
  return best
}

/** Blocks here and there, one to three high, and a ceiling three up over half of it. */
const share = (i: number, k: number): number => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5; return x - Math.floor(x) }
export const walled: Solid = (i, j, k) =>
  j < 0 || (j === 3 && Math.floor(i / 6) % 2 !== 0) || ((i !== 0 || k !== 0) && j < 3 && share(i, k) > 0.74 && j <= share(k, i) * 3)

interface Cam {
  near: number
  restore(c: PerspectiveCamera): void
  apply(c: PerspectiveCamera, f: FollowFrame): void
}

/** The walk with `make()`'s camera, 12 legs of 150 frames; `extra` is given it with every frame; `look` is how far up it looks at most, degrees. */
export function viewWalk(make: () => Cam, look: number, extra: Partial<FollowFrame>, seen: (frame: number, cam: PerspectiveCamera, near: number, eye: Vector3) => void): void {
  let seed = 7
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const free = roomIn(walled), up = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0)
  for (let leg = 0; leg < 12; leg++) {
    const f = make(), cam = new PerspectiveCamera(55, 390 / 844, 0.05, 6000), eye = new Vector3(0.5, 0.875, 0.5)
    let yaw = rnd() * 6, pitch = -20, turn = 0, tip = 0, height = 0, rise = 0
    for (let i = 0; i < 150; i++) {
      if (i % 30 === 0) { turn = (rnd() - 0.5) * 5; tip = (rnd() - 0.5) * 120; if (rnd() < 0.3) rise = 5 }
      const dt = 1 / (25 + rnd() * 50)
      yaw += turn * dt; pitch = Math.max(-80, Math.min(look, pitch + tip * dt))
      const go = eye.clone().add(new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(3 * dt))
      rise -= 14 * dt; height = Math.max(0, Math.min(1.1, height + rise * dt)); if (height === 0) rise = 0
      go.y = 0.875 + height
      const wall = [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([x, z]) => [0, 1].some((j) => walled(Math.floor(go.x + x), j, Math.floor(go.z + z))))
      if (wall) eye.y = go.y; else eye.copy(go)
      f.restore(cam)
      cam.position.copy(eye)
      cam.quaternion.setFromAxisAngle(up, yaw).multiply(new Quaternion().setFromAxisAngle(X, (pitch * Math.PI) / 180))
      f.apply(cam, { on: true, dt, shift: [0, 0, 0], up, body: 0.5, zoom: [0.5, 1, 2.6][leg % 3], slidesIn: false, free, falling: height > 0, ...extra })
      seen(leg * 150 + i, cam, f.near, eye)
    }
  }
}
