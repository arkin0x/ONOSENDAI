/**
 * cameraSnap.ts - RECALL is instant (owner, 2026-12-07, item 20: "Recall is instant, with no lerp. It currently lerps
 * from the cursor to the avatar, which is slow when far away").
 *
 * VIEW's RECALL (store/padMode.ts viewToAvatar, and a placing session's, store/useBuilder.ts toAvatar) asks for one
 * snap; the scene's next frame (scene/Scene.tsx) takes it and cuts the camera onto the avatar, the orbit's angle and
 * distance kept, as it cuts for a jump too far to glide. Nothing else asks, so every other ease stays as it is: the
 * avatar's glide on a hop, a cursor step's follow, a fly, a recentre.
 *
 * An ask not taken within SNAP_MS (no frame drawn: a hidden tab) goes stale, so it never cuts a later move.
 */

const SNAP_MS = 1000
let askedAt: number | null = null

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** RECALL: the next frame puts the camera on the avatar at once. */
export function askCameraSnap(): void {
  askedAt = now()
}

/** The scene's frame: whether to cut this frame (once per ask). */
export function takeCameraSnap(): boolean {
  if (askedAt === null) return false
  const fresh = now() - askedAt <= SNAP_MS
  askedAt = null
  return fresh
}
