/**
 * shipBodies.ts - how each kind of ship looks from outside, by its id
 * (lib/ships/shipDef.ts). The one place a new hull goes: nothing that draws
 * other people's ships knows more of one than this.
 */

import { firstShipGeometry } from '../../lib/ships/look/shipItem'
import type { Object3D } from 'three'
import { BRAWLER, HORNET_KINDS, SAILFIN, SKIFF, type ShipKind } from '../../lib/ships/shipDef'
import { SAILFIN_SPAN } from '../../lib/ships/sailfin/model'
import { buildSailfinOutside } from '../../lib/ships/sailfin/sailfinOutside'
import { BRAWLER_SCALE, BRAWLER_SPAN } from '../../lib/ships/brawler/model'
import { buildBrawlerOutside } from '../../lib/ships/brawler/brawlerOutside'
import { HORNET_SCALE, HORNET_SPAN } from '../../lib/ships/hornet/look'
import { buildHornetOutside } from '../../lib/ships/hornet/hornetOutside'
import { hornetColourOf } from '../../lib/ships/hornet/colour'
import { buildSkiffOutside } from '../../lib/ships/skiff/skiffOutside'
import { buildPlainHull } from '../../lib/ships/skiff/plainHull'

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
  /**
   * Drawn at this scale, as your own is (lib/ships/outside.ts), rather than measured to `width`: for a body whose light
   * build is narrower than its full span (the Hornet's has no fans).
   */
  scale?: number
  /**
   * A ground vehicle (lib/ships/ground/ride.ts, the Cyber Hornet): its nose is laid along the surface under it, never
   * pitched with its rider's look, as your own is drawn (scene/ships/ShipOutside.tsx laidFlat).
   */
  rides?: boolean
}

/**
 * The Skiff: the light build of the ship you fly (lib/ships/skiff/skiffOutside.ts `lite`), in the metal without textures,
 * which is also the look for a weak phone, so other people's ships cost every device the same little: 2 draws and about
 * 1,850 triangles each with the fire. 3 gibsons wide: at its full 9 it would go through walls its pilot fits past.
 * (`geometry`, its blocks, is what the plain drawing would use; with `build` it is not asked for.)
 */
const SKIFF_BODY: ShipBodyLook = {
  geometry: firstShipGeometry, width: 3, engine: { at: [0, 0, 0.45], radius: 0.055 },
  build: (flight) => buildSkiffOutside({ lite: true, flight }), steps: SKIFF.steps,
}

/**
 * The Sailfin, the same way: its light build (sailfin/sailfinOutside.ts `lite`), its Glowcore and its blade's line lit,
 * its two engines' fire answering its throttle. As wide as you see your own from behind (lib/ships/outside.ts).
 */
const SAILFIN_BODY: ShipBodyLook = {
  geometry: firstShipGeometry, width: SAILFIN_SPAN * 0.34, engine: { at: [0, 0, 0.45], radius: 0.055 },
  build: (flight) => buildSailfinOutside({ lite: true, flight }), steps: SAILFIN.steps,
}

/**
 * The Brawler: its whole build from outside in the simple metal (brawler/brawlerOutside.ts, `quality` simple), not its
 * light one, which is a single mesh with no lights at all (for a well's reflection): its red shoulder stones, its green
 * gather lights, its gills and its three violet exhausts lit and answering its throttle, as your own are. No swarm pod
 * is sent, so its tubes are dark, as your own are without one. About 5,400 triangles, as its light build. Its model
 * comes in a chunk of its own (brawler/data.ts), asked for once somebody is seen in one (LiveScene.tsx). As wide as you
 * see your own from behind (lib/ships/outside.ts).
 */
const BRAWLER_BODY: ShipBodyLook = {
  geometry: firstShipGeometry, width: BRAWLER_SPAN * BRAWLER_SCALE, engine: { at: [0, 0, 0.45], radius: 0.055 },
  build: (flight) => buildBrawlerOutside({ quality: 'simple', flight, cruise: Math.max(...BRAWLER.steps) }), steps: BRAWLER.steps,
}

/**
 * Each Cyber Hornet colorway (shipDef.ts HORNET_KINDS: the kind's own id says its color, so nothing more is sent): the
 * light bike (hornet/hornetOutside.ts `lite`: no fans, no trail) in that color, laid along the surface under it. Its
 * model comes in a chunk of its own (hornet/data.ts). As wide as you see your own from behind.
 */
const hornetBody = (k: ShipKind): ShipBodyLook => ({
  geometry: firstShipGeometry, width: HORNET_SPAN * HORNET_SCALE, engine: { at: [0, 0, 0.45], radius: 0.055 },
  build: () => buildHornetOutside({ lite: true, colour: hornetColourOf(k.paint) }), steps: k.steps, rides: true, scale: HORNET_SCALE,
})

/**
 * A ship kind this version does not know: "a ship I don't know yet" (lib/ships/skiff/plainHull.ts). A dark, slim dart of
 * the Skiff's family, and plainly not a Skiff: no rails, no ring, no fire. One draw. A little narrower than a Skiff.
 */
const PLAIN_BODY: ShipBodyLook = { geometry: firstShipGeometry, width: 2.4, engine: { at: [0, 0, 0.4], radius: 0.05 }, build: () => buildPlainHull() }

/** The kind every ship this client does not know is drawn as. No ship may have it for its id. */
export const PLAIN = 'plain'

/**
 * By kind. A Map and not an object: the name comes out of a stranger's
 * message, and an object has a `constructor` and a `toString` of its own.
 */
const BODIES: ReadonlyMap<string, ShipBodyLook> = new Map([
  [SKIFF.id, SKIFF_BODY], [SAILFIN.id, SAILFIN_BODY], [BRAWLER.id, BRAWLER_BODY],
  ...HORNET_KINDS.map((k): [string, ShipBodyLook] => [k.id, hornetBody(k)]),
  [PLAIN, PLAIN_BODY],
])

/** The kind drawn for a name out of a message: itself when there is a body for it, else PLAIN. Asked before the name is the key of anything, so a stranger's words never are. */
export const bodyKind = (name: unknown): string => (typeof name === 'string' && BODIES.has(name) ? name : PLAIN)

/** The body of a ship kind. */
export const shipBodyOf = (kind: unknown): ShipBodyLook => BODIES.get(bodyKind(kind))!

/** A number out of a message as a share, 0 to 1: anything that is not a number is 0. */
export const shareOf = (x: unknown): number => (typeof x === 'number' && x > 0 ? Math.min(1, x) : 0)
