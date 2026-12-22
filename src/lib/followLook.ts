/**
 * followLook.ts - looking round yourself from behind you in VIEW while you cannot be let go of yet (store/viewToggle.ts
 * letGo): a drag in the middle of a ride or a jump turns the camera about you, and the ride or the jump goes on. Once you
 * have landed the camera lets go from there. Plain numbers, written by the drag (scene/Scene.tsx) and read by the
 * camera (scene/followCam.ts); it loads nothing, so anything may ask.
 */

export const followLook = {
  /** Letting go was asked for, and waits for you to land. */
  asked: false,
  /** How far the camera has been turned about you, in radians: right, and up. */
  yaw: 0,
  pitch: 0,
  /** What the gesture goes on to do once the camera is free (an arrow's step), or null. */
  then: null as (() => void) | null,
}

/** Nothing waits, and the camera swings back behind you (or has let go). */
export function clearFollowLook(): void {
  followLook.asked = false
  followLook.yaw = 0
  followLook.pitch = 0
  followLook.then = null
}
