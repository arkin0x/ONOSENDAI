/**
 * followLook.ts - looking round yourself from behind you in VIEW while you cannot be let go of yet (store/viewToggle.ts
 * letGo): a drag in the middle of a ride or a jump turns the camera about you, and the ride or the jump goes on. Land with
 * the finger still down and the camera lets go from there; lift it first and it is forgotten, the camera easing back
 * behind you (review of #1396: nobody loses the controls minutes after a touch). Plain numbers, written by the drag (scene/Scene.tsx) and read by the
 * camera (scene/followCam.ts); it loads nothing, so anything may ask.
 */

export const followLook = {
  /** A drag asked to let go of you, is still held, and waits for you to land. */
  asked: false,
  /** How far the camera has been turned about you, in radians: right, and up. */
  yaw: 0,
  pitch: 0,
}

/** Nothing waits, and the camera swings back behind you (or has let go). */
export function clearFollowLook(): void {
  followLook.asked = false
  followLook.yaw = 0
  followLook.pitch = 0
}
