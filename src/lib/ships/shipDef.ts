/**
 * shipDef.ts - what a kind of ship is (owner, 2026-12-21: "crafting a tiny
 * spaceship as a new tool item ... the ship model decides what throttle
 * speeds it has preset/available. Then, pushing the throttle all the way
 * forward (run threshold) puts on the afterburners and you reach your max
 * speed for that ship while you hold it down").
 *
 * A kind owns everything that makes it that ship: its blueprint (the block
 * arrangement that compiles into it), its throttle steps, its afterburner's
 * top speed, how hard it pushes and brakes, and its thrusters. A second ship
 * is one more entry in SHIP_KINDS and a cockpit (LOOK's, by the same id).
 * Nothing else in the app names a ship.
 *
 * Every speed is gibsons a second. WALK walks 9.5 and runs 12.5
 * (lib/fluidWalk.ts), so the slowest step beats a run (owner, 2026-12-21:
 * "my 5/10/25 was a total guess. Please use numbers that are appropriate").
 * The reasoning for the Skiff's numbers is onosendai/ships/DESIGN.md.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import { previewHost } from '../blueprint/devGrant'
import type { Arrangement } from '../blueprint/format'
import type { ShipPower } from './fuel'

export interface ShipKind {
  /** Its id: in the prize (`{ type: 'tool', tool: 'ship', ship: id }`), the inventory, the synced record (`ship_<id>`), the cockpit. Lowercase letters only. */
  id: string
  /** What it is called. */
  name: string
  /** Its place on the hotbar: never a block id, never another tool's (lib/terrain/terrainDb.ts). */
  itemId: number
  /** Its blueprint's card id in BLUEPRINTS. */
  cardId: string
  /**
   * The arrangement that compiles into it, with its key and lookup (PBKDF2-SHA256, checked by test against the real
   * derivation). Left out for a ship whose recipe this code does not hold: a hidden one is known here by its lookup
   * alone (lib/blueprint/hiddenRecipes.ts), and it is nobody's blueprint until it is found.
   */
  recipe?: Arrangement
  keyHex?: string
  lookup?: string
  /** The block types that show its blueprint: the first time you hold one. */
  unlock: readonly number[]
  /** The throttle's steps, gibsons a second, the first always 0 (stationary). A step holds its speed with nothing held. */
  steps: readonly number[]
  /** The afterburner's top speed, gibsons a second: only while it is held. */
  burn: number
  /** How fast the speed picks up and drops, gibsons a second per second. */
  accel: number
  decel: number
  /** The side, vertical and back thrusters' speed, gibsons a second. */
  thrust: number
  /** How long the afterburner takes to come on and go off, seconds (what the cockpit and the sound follow). */
  burnEase: number
  /** What it runs on (lib/ships/fuel.ts): a Singularity core never runs out, which is also what saying nothing means; a Glowcore is a tank that does. */
  power?: ShipPower
}

const UMBERSLATE = 2
const RUSTBAND = 5
const FROSTSHALE = 6
const RIMEGLASS = 10
const MAGMAFLOW = 12
const CANOPY_GLASS = 14
const COBALTINE = 41
/** The Singularity core (lib/terrain/blocks.ts id 196). */
export const SINGULARITY_CORE = 196

/**
 * The Skiff (owner's layers of 2026-12-21, onosendai/ships/owner-first-ship-2026-12-21: Y4, Y5 and Y6 of his 16 by 16
 * grid are the whole ship), in world axes, +Y up and +Z the nose: 9 wide (X) by 3 tall (Y) by 8 deep (Z), 46 blocks,
 * the same across X. Every block was read from his pictures against the tiles the code draws (lib/terrain/tiles.ts),
 * never by eye.
 *
 * - Bottom: two Rustband rails the whole length, the nose forked open between them; three Frostshale between the
 *   rails amidships, an Umberslate and a Cobaltine behind them (the tail); a swept wing of five Canopy glass each side.
 * - Middle: the Singularity core at the centre with an empty cell in front of it and a Rimeglass ahead of that; a
 *   Frostshale either side of the core and of the empty cell; behind the core two Magmaflow in line (the drive),
 *   an Umberslate then a Cobaltine either side of them.
 * - Top: a spine of five over the centre line, nose to tail Rimeglass, Rimeglass, Frostshale, Umberslate, Cobaltine.
 *
 * Rustband 14, Canopy glass 10, Frostshale 8, Umberslate 4, Cobaltine 4, Rimeglass 3, Magmaflow 2, Singularity core 1.
 *
 * The rows below are his layers bottom to top, each listed nose (+Z) first, x left to right.
 */
const SKIFF_KEY: Record<string, number> = { R: RUSTBAND, F: FROSTSHALE, G: CANOPY_GLASS, U: UMBERSLATE, C: COBALTINE, I: RIMEGLASS, M: MAGMAFLOW, S: SINGULARITY_CORE }
const SKIFF_LAYERS: readonly (readonly string[])[] = [
  ['...R.R...', '...R.R...', '...R.R...', '...RFR...', '...RFR...', '.GGRFRGG.', 'GGGRURGGG', '....C....'],
  ['.........', '.........', '.........', '....I....', '...F.F...', '...FSF...', '...UMU...', '...CMC...'],
  ['.........', '.........', '.........', '....I....', '....I....', '....F....', '....U....', '....C....'],
]
export const SKIFF_RECIPE: Arrangement = arrangementFrom(SKIFF_LAYERS.flatMap((rows, y) => rows.flatMap((row, i) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, rows.length - 1 - i] as [number, number, number], id: SKIFF_KEY[ch] }])))))!

export const SKIFF: ShipKind = {
  id: 'skiff',
  name: 'The Skiff',
  itemId: 1100,
  cardId: 'game:ship-skiff',
  recipe: SKIFF_RECIPE,
  keyHex: 'a12f7de039182030dca6ecdf4c77e7d47a5493dfa7d9e87227f29aa0e10b4371',
  lookup: '2021a1babeda9bd0aadad51fb0a1823801c7291fc7b6c9efe8017dfb0e1231ef',
  // Shown once you hold a Singularity core, its one crown block (as the Swarm Pod's is shown by its Chronite): Rustband
  // and Frostshale are everywhere, so "any of its blocks" would show it to everyone at once.
  unlock: [SINGULARITY_CORE],
  steps: [0, 16, 24, 32],
  burn: 64,
  accel: 48,
  decel: 64,
  thrust: 12,
  burnEase: 0.35,
}

/**
 * The Sailfin, the starter ship (owner, 2026-12-22): light and lively on a cyan Glowcore, two round engines and a blade
 * of a fin. Slower than the Skiff everywhere (cruising 14, 18 and 22, the afterburner 36: its fastest step is under
 * the Skiff's second), but quicker to turn its speed up and down, and its afterburner comes on more softly. Its side
 * thrusters are a little weaker. It is the one ship that runs out: a Glowcore is its tank (lib/ships/fuel.ts).
 *
 * Its recipe is not here yet: until its blueprint is given (shown by crafting any of the materials it uses), it is
 * held only where ships are granted for trying (lib/ships/shipGrant.ts).
 */
export const SAILFIN: ShipKind = {
  id: 'sailfin',
  name: 'The Sailfin',
  itemId: 1101,
  cardId: 'game:ship-sailfin',
  unlock: [],
  steps: [0, 14, 18, 22],
  burn: 36,
  accel: 60,
  decel: 72,
  thrust: 10,
  burnEase: 0.5,
  power: 'glowcore',
}

/** Every kind of ship, in the order their blueprints are listed: the starter first. */
export const SHIP_KINDS: readonly ShipKind[] = [SAILFIN, SKIFF]

/** A kind whose recipe this code holds: one with a blueprint to show and to build. */
export type BlueprintShip = ShipKind & { recipe: Arrangement; keyHex: string; lookup: string }
const hasRecipe = (k: ShipKind): k is BlueprintShip => !!k.recipe && !!k.keyHex && !!k.lookup

/**
 * THE ONE SWITCH for ship blueprints on the live site. Off (owner, 2026-12-22: the Skiff and better ships are hidden in
 * the world; "a ship blueprint exists for a player only once they've found it", and that door is built with the hidden
 * adventure). While it is off, on www nobody is shown, hinted, listed, counted or given a ship's blueprint, whatever
 * they hold: no card on holding a Singularity core, no NEW BLUEPRINT, no COMPILES on its blocks, no smash warning, and
 * the recipe's blocks compile to nothing special. A ship somebody already holds still flies and still draws: that goes
 * by SHIP_KINDS, not by this.
 *
 * Preview builds and local servers keep the blueprint, as they keep `?ship=1` (lib/ships/shipGrant.ts), so it can be
 * built and tested there.
 */
export const SHIP_BLUEPRINTS_LIVE = false

/** Whether ship blueprints exist on this page: the switch, or a preview build or local server. Never the production host while the switch is off. */
export function shipBlueprintsOpen(live: boolean = SHIP_BLUEPRINTS_LIVE): boolean {
  return live || previewHost()
}

/** The kinds whose blueprint can be shown and built here: every one where blueprints are open, none where they are not. */
export const BLUEPRINT_SHIPS: readonly BlueprintShip[] = shipBlueprintsOpen() ? SHIP_KINDS.filter(hasRecipe) : []

/** The lowest hotbar id a ship takes: each kind's `itemId` is at or past it, and under SHIP_ID_END. */
export const SHIP_ID_BASE = 1100
export const SHIP_ID_END = 1200

/** The kind with this id, or null. */
export const shipKind = (id: string | null | undefined): ShipKind | null => SHIP_KINDS.find((k) => k.id === id) ?? null
/** The kind on the hotbar as `itemId`, or null. */
export const shipByItem = (itemId: number): ShipKind | null => SHIP_KINDS.find((k) => k.itemId === itemId) ?? null
/** The kind whose blueprint is `cardId`, or null. */
export const shipByCard = (cardId: string | undefined): ShipKind | null => SHIP_KINDS.find((k) => k.cardId === cardId) ?? null
/** Whether a hotbar entry is a ship. */
export const isShipItem = (itemId: number): boolean => itemId >= SHIP_ID_BASE && itemId < SHIP_ID_END && shipByItem(itemId) !== null
/** The fastest any ship cruises on a throttle step, gibsons a second: what other players' screens glide (lib/avatarLerp.ts). */
export const SHIP_CRUISE_MAX = Math.max(...SHIP_KINDS.map((k) => Math.max(...k.steps)))

/** A ship as a prize: only ever a game recipe's (lib/blueprint/format.ts Prize). */
export const isShipPrize = (p: { type: string; tool?: string; ship?: unknown }): p is { type: 'tool'; tool: 'ship'; ship: string } => p.type === 'tool' && p.tool === 'ship' && typeof p.ship === 'string'
/** The kind a prize is, or null. */
export const shipOfPrize = (p: { type: string; tool?: string; ship?: unknown }): ShipKind | null => (isShipPrize(p) ? shipKind(p.ship) : null)
/** The ship's name in the synced inventory's tools (lib/inventoryRecord.ts): `ship_<id>`. */
export const shipToolName = (k: ShipKind): string => `ship_${k.id}`
