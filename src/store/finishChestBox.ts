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

/**
 * The box round points as the camera sees them (`ndc`: x and y from -1 to 1, null for one behind the camera), in a view of
 * `w` by `h` at `left`, `top`. The whole view where some are behind and some before: the camera is at the chest or in it.
 */
export function screenBox(ndc: ReadonlyArray<readonly [number, number] | null>, view: { left: number; top: number; w: number; h: number }): LineBox | null {
  const before = ndc.filter((p): p is readonly [number, number] => p !== null)
  if (before.length === 0) return null
  const all = { left: view.left, top: view.top, right: view.left + view.w, bottom: view.top + view.h }
  if (before.length < ndc.length) return all
  const xs = before.map((p) => view.left + ((p[0] + 1) / 2) * view.w), ys = before.map((p) => view.top + ((1 - p[1]) / 2) * view.h)
  const out = { left: Math.max(all.left, Math.min(...xs)), top: Math.max(all.top, Math.min(...ys)), right: Math.min(all.right, Math.max(...xs)), bottom: Math.min(all.bottom, Math.max(...ys)) }
  return out.right > out.left && out.bottom > out.top ? out : null
}
