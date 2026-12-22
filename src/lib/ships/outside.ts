/**
 * outside.ts - a ship seen from outside (scene/ships/ShipOutside.tsx: VIEW behind you, store/followView.ts), one entry a
 * kind. To change how a ship looks from outside, change its entry here and nothing else: `build` makes any three.js
 * object in the ship's own axes (the nose toward -Z, up +Y, a unit a cell), about the pilot's eye.
 *
 * The Skiff's is its own model in black metal (skiff/skiffOutside.ts).
 */

import type { Object3D } from 'three'
import { SKIFF } from './shipDef'
import { SKIFF_REACH } from './skiff/model'
import { buildSkiffOutside } from './skiff/skiffOutside'
import './looks'

export interface ShipOutsideLook {
  build: () => { object: Object3D; dispose: () => void }
  /** How big it is drawn: 1 is a block a gibson. You are one gibson wide to the walls, whatever it is drawn at. */
  scale: number
  /** How far it reaches from the pilot's eye at scale 1, in cells: how far back the camera stands. */
  reach: number
  /** Where the engine glows, from the pilot's eye, in the ship's axes at scale 1, and how big. */
  engine: { at: readonly [number, number, number]; size: number }
}

const LOOKS: Record<string, ShipOutsideLook> = {
  // The black-metal Skiff (skiff/skiffOutside.ts). It carries its own fire, which answers the throttle, so the plain
  // glow is given no size. Drawn about as big as the block ship was: its rails reach two cells ahead of the eye.
  [SKIFF.id]: {
    scale: 0.34,
    reach: SKIFF_REACH,
    engine: { at: [0, 0, 3.5], size: 0 },
    build: () => buildSkiffOutside(),
  },
}

export function shipOutside(id: string): ShipOutsideLook | null {
  return LOOKS[id] ?? null
}

/** How far the ship `id` is drawn from your eye, in cells: 0 for one with no outside. */
export function shipReach(id: string): number {
  const l = LOOKS[id]
  return l ? l.reach * l.scale : 0
}
