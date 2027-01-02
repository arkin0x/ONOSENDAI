/**
 * outside.ts - a ship seen from outside (scene/ships/ShipOutside.tsx: VIEW behind you, store/followView.ts), one entry a
 * kind. To change how a ship looks from outside, change its entry here and nothing else: `build` makes any three.js
 * object in the ship's own axes (the nose toward -Z, up +Y, a unit a cell), about the pilot's eye.
 *
 * The Skiff's is its own model in black metal (skiff/skiffOutside.ts).
 */

import type { Object3D } from 'three'
import { FOLLOW_DISTANCE, FOLLOW_DISTANCE_PER_CELL } from '../followSettings'
import { shipFlight } from './flight'
import { BRAWLER, HORNET_KINDS, SAILFIN, SKIFF } from './shipDef'
import { hornetColourOf } from './hornet/colour'
import { BRAWLER_ENGINE, BRAWLER_GLOWS, BRAWLER_REACH, BRAWLER_SCALE, BRAWLER_SPAN, BRAWLER_TIPS } from './brawler/model'
import type { GlowLight } from './shipGlow'
import { buildBrawlerOutside } from './brawler/brawlerOutside'
import { buildHornetOutside } from './hornet/hornetOutside'
import { HORNET_REACH, HORNET_SCALE, HORNET_SPAN, HORNET_TIPS, hornetGlows } from './hornet/look'
import { SAILFIN_ENGINE, SAILFIN_REACH, SAILFIN_SPAN, SAILFIN_TIPS } from './sailfin/model'
import { buildSailfinOutside } from './sailfin/sailfinOutside'
import { SKIFF_REACH } from './skiff/model'
import { buildSkiffOutside } from './skiff/skiffOutside'
import './looks'
import { TRIARCH_ON } from './triarch/flag'
import { TRIARCH } from './shipDef'
import { buildTriarchOutside } from './triarch/triarchOutside'
import { TRIARCH_EXHAUSTS, TRIARCH_GLOWS, TRIARCH_PIVOT, TRIARCH_REACH, TRIARCH_SCALE, TRIARCH_SPAN, TRIARCH_TILT, TRIARCH_TIPS } from './triarch/look'

export interface ShipOutsideLook {
  /** `lite`: the light ship, as other people's are drawn, for a gravity well's reflection, where it is some ten pixels: made in tens of milliseconds, not hundreds. */
  build: (lite?: boolean) => { object: Object3D; dispose: () => void }
  /** How big it is drawn: 1 is a block a gibson. You are one gibson wide to the walls, whatever it is drawn at. */
  scale: number
  /** How far it reaches from the pilot's eye at scale 1, in cells: how far back the camera stands. */
  reach: number
  /** Where the engine glows, from the pilot's eye, in the ship's axes at scale 1, and how big. */
  engine: { at: readonly [number, number, number]; size: number }
  /** Wing tip to wing tip at scale 1, and how far behind the eye the tips are: what the camera frames on a narrow screen (shipViewShare). */
  span?: number
  tips?: number
  /**
   * The rear view in front of it (rearView.ts), as a share of the distance it stands behind: 1, the same, when left
   * out. The one thing of the rear view a ship may have its own of.
   */
  rearShare?: number
  /**
   * Its lights glowing onto the blocks round it (lib/ships/shipGlow.ts; owner, 2026-12-29, round 10), at most
   * SHIP_GLOWS: each its place from the pilot's eye in these axes at scale 1, its colour, strength and reach. Empty: none.
   */
  glowLights: readonly GlowLight[]
  /**
   * A ground vehicle's (lib/ships/ground/ride.ts): built about the pilot's eye as every ship is, its wheels on the
   * surface under you, it is turned with its nose laid along that surface (no pitch) and leaned into a turn by the
   * flight's own lean (shipFlight.lean). Left out: a ship, turned with the look, pitch and all.
   */
  rides?: boolean
  /**
   * How far down the camera behind it looks on top of where you look, degrees, in place of VIEW's own
   * (lib/followSettings.ts FOLLOW_TILT_DEG): a tall ship's, seen from higher, so what is on its back stands under the
   * way ahead and not in it (TRIARCH's top engine pod). Left out, VIEW's own.
   */
  tilt?: number
}

const LOOKS: Record<string, ShipOutsideLook> = {
  // The black-metal Skiff (skiff/skiffOutside.ts). It carries its own fire, which answers the throttle, so the plain
  // glow is given no size. Drawn about as big as the block ship was: its rails reach two cells ahead of the eye.
  [SKIFF.id]: {
    scale: 0.34,
    reach: SKIFF_REACH,
    engine: { at: [0, 0, 3.5], size: 0 },
    span: 9.5,
    tips: 2.8,
    build: (lite) => buildSkiffOutside({ lite }),
    glowLights: [],
  },
  // The Sailfin (sailfin/sailfinOutside.ts): its own fire, lights and leaning blade, which read the flight themselves.
  [SAILFIN.id]: {
    scale: 0.34,
    reach: SAILFIN_REACH,
    engine: { at: [0, SAILFIN_ENGINE[1], SAILFIN_ENGINE[2]], size: 0 },
    span: SAILFIN_SPAN,
    tips: SAILFIN_TIPS,
    build: (lite) => buildSailfinOutside({ cruise: Math.max(...SAILFIN.steps), lite }),
    glowLights: [],
  },
  // The Brawler (brawler/brawlerOutside.ts): twice the Sailfin's size, its three violet exhausts its own fire.
  [BRAWLER.id]: {
    scale: BRAWLER_SCALE,
    reach: BRAWLER_REACH,
    engine: { at: [0, BRAWLER_ENGINE[1], BRAWLER_ENGINE[2]], size: 0 },
    span: BRAWLER_SPAN,
    tips: BRAWLER_TIPS,
    build: (lite) => buildBrawlerOutside({ cruise: Math.max(...BRAWLER.steps), lite }),
    // Red each side, violet ahead, yellow above, green below and violet behind (brawler/model.ts BRAWLER_GLOWS).
    glowLights: BRAWLER_GLOWS,
  },
  // The Cyber Hornet (hornet/hornetOutside.ts): a bike on the ground under you, its rider's eye where a walker's is, its
  // fans opening with the speed and its light trail behind it; its hoops light the ground in its colour.
  // Each colorway (shipDef.ts HORNET_KINDS) in its own color.
  ...Object.fromEntries(HORNET_KINDS.map((k) => [k.id, {
    scale: HORNET_SCALE,
    reach: HORNET_REACH,
    engine: { at: [0, -1.2, 2.4], size: 0 },
    span: HORNET_SPAN,
    tips: HORNET_TIPS,
    build: (lite?: boolean) => buildHornetOutside({ lite, colour: hornetColourOf(k.paint) }),
    glowLights: hornetGlows(hornetColourOf(k.paint)),
    rides: true,
  } satisfies ShipOutsideLook])),
  // TRIARCH (triarch/triarchOutside.ts), only where its preview switch is on: 42 gibsons long at a gibson a unit, built
  // about the pilot's place on its long axis. It carries its own exhausts and plumes, so the plain glow has no size.
  ...(TRIARCH_ON ? {
    [TRIARCH.id]: {
      scale: TRIARCH_SCALE,
      reach: TRIARCH_REACH,
      engine: { at: [0, TRIARCH_EXHAUSTS[3].at[1] - TRIARCH_PIVOT[1], TRIARCH_EXHAUSTS[3].at[2] - TRIARCH_PIVOT[2]], size: 0 },
      span: TRIARCH_SPAN,
      tips: TRIARCH_TIPS,
      build: (lite?: boolean) => buildTriarchOutside({ lite }),
      glowLights: TRIARCH_GLOWS,
      tilt: TRIARCH_TILT,
    } satisfies ShipOutsideLook,
  } : {}),
}

export function shipOutside(id: string): ShipOutsideLook | null {
  return LOOKS[id] ?? null
}

/** How far down the camera behind the ship `id` looks, degrees, when the ship has its own (ShipOutsideLook tilt). */
export function shipTilt(id: string): number | undefined {
  return LOOKS[id]?.tilt
}

/** How far the ship `id` is drawn from your eye, in cells: 0 for one with no outside. */
export function shipReach(id: string): number {
  const l = LOOKS[id]
  return l ? l.reach * l.scale : 0
}

/** The share of the distance behind the ship `id` the camera stands at with the rear view swung `swing` (0 to 1) of the way round. */
export function rearShare(id: string, swing: number): number {
  const k = LOOKS[id]?.rearShare ?? 1
  return 1 + (k - 1) * Math.min(1, Math.max(0, swing))
}

/** How much of the screen's width the ship fills from behind on a phone held upright, at rest. */
export const SHIP_FILL_UPRIGHT = 0.64
/** How much farther back the camera stands on the afterburner, as a share. */
export const SHIP_BURN_BACK = 0.16

/**
 * The share of VIEW's usual distance the camera stands at behind the ship `id` (scene/Scene.tsx multiplies the wheel's
 * share by it, only while you are seated). 1 on a wide screen. On a screen taller than wide the usual distance leaves
 * the ship small (a third of the width: the lens is wide there), and it is the hero of that view, so the camera comes in
 * until the wings fill SHIP_FILL_UPRIGHT of the width, and eases back a little on the afterburner (`burn`, 0 to 1).
 * `tanHalfFov` is the tangent of half the camera's upright angle; `burn` the afterburner, the flight's own when left out.
 */
export function shipViewShare(id: string, aspect: number, tanHalfFov: number, burn: number = shipFlight.burn): number {
  const l = LOOKS[id]
  if (!l || !(aspect > 0) || aspect >= 1 || !(tanHalfFov > 0)) return 1
  // Where VIEW would stand by itself (scene/followCam.ts), for a body this ship's reach.
  const usual = FOLLOW_DISTANCE + FOLLOW_DISTANCE_PER_CELL * Math.max(0, l.reach * l.scale - 0.5)
  // Half the wing span, and how far behind the eye the wing tips are, in cells.
  const half = (l.span ?? l.reach) * l.scale * 0.5, tips = (l.tips ?? 0) * l.scale
  const want = half / (SHIP_FILL_UPRIGHT * tanHalfFov * aspect) + tips
  const b = Math.min(1, Math.max(0, burn))
  return Math.min(1, Math.max(0.4, want / usual)) * (1 + SHIP_BURN_BACK * b)
}
