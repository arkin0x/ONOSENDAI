/**
 * shipBodies.ts - how each kind of ship looks from outside, by its id
 * (lib/ships/shipDef.ts). The one place a new hull goes: nothing that draws
 * other people's ships knows more of one than this.
 */

import type { Object3D } from 'three'
import { SKIFF } from '../../lib/ships/shipDef'
import { buildSkiffOutside } from '../../lib/ships/skiff/skiffOutside'

/** What a ship built with its own materials is told each frame, and hands back. */
export interface ShipFlightNow { on: boolean; power: number; burn: number }
export interface BuiltShip {
  /** The ship in its own units, the nose toward -Z. */
  object: Object3D
  /** How much of it is there to see, 0 to 1. */
  fade: (opacity: number) => void
  dispose: () => void
}

export interface ShipBodyLook {
  /** Triangles in render axes, the nose toward -Z, each corner coloured (sRGB 0..1), about the middle of the hull. */
  geometry: () => { positions: Float32Array; colors: Float32Array; index: number[] }
  /** How wide it is drawn, gibsons. */
  width: number
  /** Where its engine's fire leaves it, as shares of its width from its middle, and how wide the fire is. */
  engine: { at: readonly [number, number, number]; radius: number }
  /**
   * A ship that brings its own materials and fire (the Skiff's black metal), in place of `geometry` and the plain
   * fire: built for each ship drawn, its shapes shared among them. It is measured where it is drawn, so that it is
   * `width` wide and stands on its lowest point. `steps` are its throttle's speeds, for how hard its fire burns.
   */
  build?: (flight: () => ShipFlightNow) => BuiltShip
  steps?: readonly number[]
}

/**
 * A hull for a ship kind this version does not know: plain, neutral, crafted. A long pointed dart with swept wings and a
 * low fin, in dark metal with a pale edge. Never nothing, and never somebody else's ship.
 */
export function plainHullGeometry(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  // Corners: the nose, the tail's four, the wing tips, the wing roots, the fin's tip.
  const P: Array<[number, number, number]> = [
    [0, 0, -1.6],                                             // 0 nose
    [0, 0.16, 0.2], [0, -0.1, 0.3], [-0.22, 0.02, 0.5], [0.22, 0.02, 0.5], // 1 spine, 2 keel, 3 and 4 the tail's corners
    [-1.0, -0.02, 0.62], [1.0, -0.02, 0.62],                  // 5, 6 wing tips
    [0, 0.05, 0.72],                                          // 7 tail point
    [0, 0.42, 0.66],                                          // 8 fin tip
  ]
  const F: Array<[number, number, number, number]> = [
    // (three corners and a shade)
    [0, 3, 1, 0.3], [0, 1, 4, 0.36], [0, 2, 3, 0.16], [0, 4, 2, 0.2],
    [1, 3, 7, 0.24], [1, 7, 4, 0.28], [2, 7, 3, 0.12], [2, 4, 7, 0.14],
    [0, 5, 3, 0.22], [3, 5, 7, 0.17], [0, 4, 6, 0.26], [4, 7, 6, 0.19],
    [1, 8, 7, 0.4], [1, 7, 8, 0.32],
  ]
  const positions: number[] = [], colors: number[] = [], index: number[] = []
  F.forEach(([a, b, c, shade], i) => {
    for (const v of [a, b, c]) { positions.push(...P[v]); colors.push(shade * 0.92, shade * 0.96, shade * 1.08) }
    index.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  return { positions: new Float32Array(positions), colors: new Float32Array(colors), index }
}
const PLAIN_BODY: ShipBodyLook = { geometry: plainHullGeometry, width: 3, engine: { at: [0, 0.01, 0.25], radius: 0.05 } }

/**
 * The Skiff: the light build of the ship you fly (lib/ships/skiff/skiffOutside.ts `lite`), in the metal without textures,
 * which is also the look for a weak phone, so other people's ships cost every device the same little: 2 draws and about
 * 1,850 triangles each with the fire.
 */
const SKIFF_BODY: ShipBodyLook = {
  geometry: plainHullGeometry, width: 3, engine: { at: [0, 0, 0.45], radius: 0.055 },
  build: (flight) => buildSkiffOutside({ lite: true, flight }),
  steps: SKIFF.steps,
}

/** By kind, in a Map: a name out of a message is never looked up on an object, where `constructor` or `__proto__` is something. */
const BODIES: ReadonlyMap<string, ShipBodyLook> = new Map([[SKIFF.id, SKIFF_BODY]])

/** The name a body is kept under: the kind if this version knows it, and one name, '', for every other. Never the message's own words. */
export const shipBodyKey = (kind: unknown): string => (typeof kind === 'string' && BODIES.has(kind) ? kind : '')

/** The body of a ship kind; one this client does not know is drawn as a plain hull. */
export const shipBodyOf = (kind: unknown): ShipBodyLook => BODIES.get(shipBodyKey(kind)) ?? PLAIN_BODY

/** A number out of a message as a share, 0 to 1: anything that is not a number is 0. */
export const shareOf = (x: unknown): number => (typeof x === 'number' && x > 0 ? Math.min(1, x) : 0)
