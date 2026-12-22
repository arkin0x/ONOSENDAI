/**
 * finishChestBox.ts: where the tutorial's finish chest is on the screen, for what must stand clear of it (hud/cardPlace.ts).
 *
 * Written from the scene, a frame at a time (scene/FinishChestBox.tsx), so it is a module record and no store: only who
 * listens hears a change, and only one of a pixel or more.
 */
import type { LineBox } from '../terrain/HudLine'

let box: LineBox | null = null
const listeners = new Set<() => void>()

const same = (a: LineBox | null, b: LineBox | null): boolean => a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom)

/** The chest's box, CSS pixels in the window, its loot with it; null while none of it is on the screen. */
export function setFinishChestBox(next: LineBox | null): void {
  const to = next && { left: Math.floor(next.left), top: Math.floor(next.top), right: Math.ceil(next.right), bottom: Math.ceil(next.bottom) }
  if (same(box, to)) return
  box = to
  for (const l of listeners) l()
}

export function finishChestBox(): LineBox | null {
  return box
}

export function onFinishChestBox(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** A corner as the camera sees it, before the division: x and y against w, which is how far in front of it. */
export type Seen = readonly [x: number, y: number, w: number]
/** Nearer than this is behind the camera, in its own units. */
const NEAR = 1e-3
/** Inside the view: in front, and between its left and right, its bottom and top. */
const SIDES: ReadonlyArray<(p: Seen) => number> = [(p) => p[2] - NEAR, (p) => p[2] - p[0], (p) => p[2] + p[0], (p) => p[2] - p[1], (p) => p[2] + p[1]]
/** The six faces of a box whose corners are numbered by bits: x 1, y 2, z 4. */
const FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]

/**
 * What of a box is in sight, as the box round it on a view of `w` by `h` at `left`, `top`; null for none. Its faces are cut
 * at the view's edges and at the camera, so a chest beside you or behind you is nowhere on the screen.
 */
export function screenBox(corners: readonly Seen[], view: { left: number; top: number; w: number; h: number }): LineBox | null {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity
  for (const face of FACES) {
    let poly = face.map((c) => corners[c]!)
    for (const side of SIDES) {
      const cut: Seen[] = []
      for (const [i, p] of poly.entries()) {
        const q = poly[(i + 1) % poly.length]!, a = side(p), z = side(q)
        if (a >= 0) cut.push(p)
        if (a >= 0 !== z >= 0) { const k = a / (a - z); cut.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]) }
      }
      poly = cut
    }
    for (const p of poly) {
      const x = view.left + ((p[0] / p[2] + 1) / 2) * view.w, y = view.top + ((1 - p[1] / p[2]) / 2) * view.h
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y)
    }
  }
  return r > l && b > t ? { left: l, top: t, right: r, bottom: b } : null
}
