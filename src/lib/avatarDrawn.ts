/**
 * avatarDrawn.ts - where your own avatar is drawn this frame, in world space (scene/Avatar.tsx writes it each frame):
 * what the sprites react to (lib/sprites/reactions.ts). A module-level mutable vector for the same reason travelOffset
 * and walkEye are: it changes every frame, and nothing should re-render because of it.
 */

import { Vector3 } from 'three'

export const avatarDrawn = {
  /** World space, render units. */
  at: new Vector3(),
  /** performance.now() of the frame that wrote it; 0 before any. */
  stamp: 0,
}
