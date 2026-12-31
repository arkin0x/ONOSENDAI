/**
 * rungs.ts - THE milestone ladder's rungs, one table (owner, 2026-12-19: "We should be driving the user to get the core
 * game items: compiler, quarry charge, aurora, gravity well, swarm pod, missiles").
 *
 * The ladder walks a player through the game's core items in their natural order: the first survey and dig, the Quarry
 * Charge, the Compiler (a Glowcore), the Aurora (an Auroric), the Beacon Flare, the gravity well (Singularity cores),
 * then the Swarm Pod and its Missiles (a Chronite). The order is the owner's (2026-12-19: "Let's move singularity and
 * gravity well before chronite/swarm pod/missiles/first launch", and "After the auroric/new sky questline, I think we
 * should have a flare questline where you create and activate the flare. THEN we can move on to gravity well, then
 * swarm pod"). Every rung is a milestone the client already sees on the device: a block held, an
 * item crafted, an item placed or fired. The proposal, with each rung's typical time, is
 * agents/claude/onosendai/badges/RUNGS-CORE-ITEMS-2026-12-19.md, for the owner to rule on.
 *
 * TO CHANGE THE LADDER, change LADDER_RUNGS only: its order is the order the NEXT chip walks, and a rung's `id` is what
 * is kept on the device once it is earned, so an id never changes meaning (a new milestone gets a new id). A trigger is
 * data, read by lib/ladder/ladder.ts `meets` over the facts store/useLadder.ts gathers.
 *
 * REWARDS. A rung's reward is either nothing (the badge itself) or one of the game's own blueprints, put into
 * BLUEPRINTS > HELD exactly as the game's gifts are (lib/blueprint/gameBlueprint.ts grantGiftReward), and only where
 * the gift would not otherwise be held by then: a reward never changes a gift's own rule, and never grants a block, so
 * the rarity curve stays as it was. Where the ladder and the gifts overlap:
 *
 * | Rung | Gift | Overlap |
 * |---|---|---|
 * | FIRST DIG | Quarry Charge (any Umberslate, Rustband, Cinderrock or Ferrovein) | a first dig of Gridstone alone holds none of those: the reward makes sure the next rung can be met |
 * | GLOWCORE | Compiler (any Ferrovein, Rustband or Glowcore) | the gift always arrives first (a Glowcore is in its rule): no reward |
 * | AURORIC | Aurora (any Driftsilt, Rimeglass, Prismite, Glowcore or Auroric) | the same: no reward |
 * | FLARE | Beacon Flare (any Cobaltine, Lumenwood, Glowcore or Canopy glass) | a Glowcore is among them, held since GLOWCORE: no reward |
 * | CHRONITE | Swarm Pod (a Chronite) | the same rule: no reward |
 * | SWARM POD | Missile (any Cinderrock, Basaltine, Frostshale or Prismite) | most hold one long before; the reward covers a player who never has |
 * | SINGULARITY, GRAVITY WELL | none | no new well can be made until its blueprint exists (owner, 2026-12-30: cores place as blocks) |
 *
 * THE MISSILE BATTERY (#1354) comes after FIRST LAUNCH, and the builder's five after it (CREATE A SHARD, PLACE A SHARD,
 * FORGE AN ITEM, SEAL A ROOM, BUILD IN A ROOM; owner, 2026-12-19), none with a reward. The battery is its own craft,
 * marked as its prize is taken (store/craftMarks.ts `missile_battery`), since its 400 missiles count as missiles like any
 * other compile's. No reward: its blueprint is granted once the Missile's is held (gameBlueprint.ts BATTERY_GIFT).
 * | MISSILE BATTERY | Missile Battery (once the Missile blueprint is held) | the gift comes first: no reward |
 */

import type { ComponentType } from 'react'
import { CHRONITE, GLOWCORE } from '../blueprint/recipes'
import { AURORIC } from '../aurora/auroraRecipe'
import { MISSILE_CARD_ID, QUARRY_CARD_ID } from '../blueprint/gameCard'
import { badgeArt } from './badgeArt'

/** The Singularity core's block id (lib/gravityWell/wellRules.ts CORE_BLOCK; the same by test), kept here so the table imports nothing heavy. */
export const SINGULARITY_CORE = 196

/**
 * What earns a rung: a predicate over what the client already holds, as data.
 *
 * | kind | met when |
 * |---|---|
 * | `stat` | MINING's total of `stat` (lib/miningRecord.ts COUNTERS: surveys, mined, charges, missiles, ...) is at least `min`; `collected` is every block ever collected, on any device |
 * | `held` | a block of kind `block` was ever held (TERRAIN, on any device: store/inventorySync.ts collectedFor) |
 * | `crafted` | the item was ever made from its recipe: a tool's date in the inventory record (compiler, swarm_pod), an item ever added (charge, missile, aurora; `flare` for a flare of any colour, `flare_<block>`), or a craft mark (store/craftMarks.ts: missile_battery). A preview's grant never counts. `shard`: a workshop shard grown into a real shape (lib/ladder/worldFacts.ts SHAPE_MIN_POINTS distinct points), or one of your placed shards with one |
 * | `placed` | one of yours was placed in the world: an Aurora (store/auroraOwn.ts), a gravity well (store/wellOwn.ts, a preview's test wells never), or a Beacon Flare lit, its work done and gone off (store/useFlares.ts: burning now, or last lit and published) |
 * | `placed` (the builder's) | from your deployments, the bag rows encrypted to their places (lib/ladder/worldFacts.ts): `shard` one of your shards, `item` an item you forged, `room` a door locked to an item you forged, `in-room` one of your shards in a room behind one of your doors |
 * | `card` | a blueprint is held in BLUEPRINTS, by its card id |
 * | `any` | any one of `of` |
 */
/** What of yours can stand in the world for a `placed` trigger. */
export type LadderPlaced = 'aurora' | 'well' | 'flare' | 'shard' | 'item' | 'room' | 'in-room'

export type LadderTrigger =
  | { kind: 'stat'; stat: string; min: number }
  | { kind: 'held'; block: number }
  | { kind: 'crafted'; item: string }
  | { kind: 'placed'; what: LadderPlaced }
  | { kind: 'card'; card: string }
  | { kind: 'any'; of: readonly LadderTrigger[] }

/** A badge's picture: an SVG as a React component, drawn `size` px square in `currentColor`. */
export type BadgeArt = ComponentType<{ size: number; className?: string }>

export interface LadderRung {
  /** Kept on the device once earned: never renamed, never reused. */
  id: string
  /** The badge's name, the NEXT chip's only words while it is the goal. Upper case, short. */
  title: string
  /** The badge's directions, one line: what counts. In the NEXT card and on every BADGES row, earned or not; never on the HUD itself. */
  goal: string
  /**
   * The badge's picture (hud/BadgeMedal.tsx draws it in the medal's frame, at the size asked, in the medal's colour as
   * `currentColor`). Optional: without one the medal shows the lucide Award (gold once earned). The pictograms are
   * drafted apart and plug in here, one per rung.
   */
  art?: BadgeArt
  trigger: LadderTrigger
  /** A game blueprint granted into BLUEPRINTS > HELD when earned, by its card id (lib/blueprint/gameCard.ts), if not held yet. */
  reward?: { card: string }
}

/** The ladder, in the order the NEXT chip walks it; each rung's picture is its pictogram (lib/ladder/badgeArt.ts), by id. */
export const LADDER_RUNGS: readonly LadderRung[] = withArt([
  {
    id: 'first-survey', title: 'FIRST SURVEY', goal: 'Survey a chunk.',
    // A block collected counts too: the tutorial's survey is not in MINING's totals, and nothing is mined unsurveyed.
    trigger: { kind: 'any', of: [{ kind: 'stat', stat: 'surveys', min: 1 }, { kind: 'stat', stat: 'collected', min: 1 }] },
  },
  {
    id: 'first-dig', title: 'FIRST DIG', goal: 'Mine a block.',
    // The tutorial's digs are not in MINING's totals (ruled 2026-11-14: tutorial moves count), but their blocks are collected.
    trigger: { kind: 'any', of: [{ kind: 'stat', stat: 'mined', min: 1 }, { kind: 'stat', stat: 'collected', min: 1 }] },
    reward: { card: QUARRY_CARD_ID },
  },
  { id: 'quarry-charge', title: 'QUARRY CHARGE', goal: 'Compile the Quarry Charge blueprint by building its block pattern and smashing it.', trigger: { kind: 'crafted', item: 'charge' } },
  { id: 'charge-placed', title: 'FIRST BLAST', goal: 'Place a Quarry Charge.', trigger: { kind: 'stat', stat: 'charges', min: 1 } },
  { id: 'glowcore', title: 'GLOWCORE', goal: 'Find a Glowcore.', trigger: { kind: 'held', block: GLOWCORE } },
  { id: 'compiler', title: 'COMPILER', goal: 'Compile the Compiler blueprint by building its block pattern and smashing it.', trigger: { kind: 'crafted', item: 'compiler' } },
  { id: 'auroric', title: 'AURORIC', goal: 'Find an Auroric.', trigger: { kind: 'held', block: AURORIC } },
  { id: 'aurora', title: 'AURORA', goal: 'Compile the Aurora blueprint by building its block pattern and smashing it.', trigger: { kind: 'crafted', item: 'aurora' } },
  { id: 'aurora-placed', title: 'NEW SKY', goal: 'Place an Aurora.', trigger: { kind: 'placed', what: 'aurora' } },
  // The flare questline (owner, 2026-12-19): make a Beacon Flare, then light it.
  { id: 'flare', title: 'FLARE', goal: 'Compile the Beacon Flare blueprint by building its block pattern and smashing it.', trigger: { kind: 'crafted', item: 'flare' } },
  { id: 'flare-lit', title: 'FLARE LIT', goal: 'Place a Beacon Flare and let it go off.', trigger: { kind: 'placed', what: 'flare' } },
  { id: 'singularity', title: 'SINGULARITY', goal: 'Find a Singularity core.', trigger: { kind: 'held', block: SINGULARITY_CORE } },
  { id: 'gravity-well', title: 'GRAVITY WELL', goal: 'Place a gravity well.', trigger: { kind: 'placed', what: 'well' } },
  { id: 'chronite', title: 'CHRONITE', goal: 'Find a Chronite.', trigger: { kind: 'held', block: CHRONITE } },
  {
    id: 'swarm-pod', title: 'SWARM POD', goal: 'Compile the Swarm Pod blueprint by building its block pattern and smashing it.',
    trigger: { kind: 'crafted', item: 'swarm_pod' },
    reward: { card: MISSILE_CARD_ID },
  },
  { id: 'missiles', title: 'MISSILES', goal: 'Compile the Missile blueprint by building its block pattern and smashing it.', trigger: { kind: 'crafted', item: 'missile' } },
  { id: 'first-launch', title: 'FIRST LAUNCH', goal: 'Fire a missile from the Swarm Pod.', trigger: { kind: 'stat', stat: 'missiles', min: 1 } },
  // The battery's own craft, not its 400 missiles (store/craftMarks.ts): no reward (its blueprint comes with the Missile's).
  { id: 'missile-battery', title: 'MISSILE BATTERY', goal: 'Compile the Missile Battery blueprint by building its block pattern and smashing it.', trigger: { kind: 'crafted', item: 'missile_battery' } },
  // The builder's goals (owner, 2026-12-19: "new goals: create a shard in the workshop (something with at least a few
  // verts; place a shard in cyberspace; forge an item and put it somewhere; seal a room to that item; build something in
  // that room"). No rewards. Read from the workshop's mark and your deployments (lib/ladder/worldFacts.ts).
  { id: 'create-shard', title: 'CREATE A SHARD', goal: 'Make a shard in the workshop with at least 8 points.', trigger: { kind: 'crafted', item: 'shard' } },
  { id: 'place-shard', title: 'PLACE A SHARD', goal: 'Place one of your shards in cyberspace.', trigger: { kind: 'placed', what: 'shard' } },
  { id: 'forge-item', title: 'FORGE AN ITEM', goal: 'Forge an item in MAKE and put it somewhere.', trigger: { kind: 'placed', what: 'item' } },
  { id: 'seal-room', title: 'SEAL A ROOM', goal: 'Seal a room with a door locked to an item you forged.', trigger: { kind: 'placed', what: 'room' } },
  { id: 'build-in-room', title: 'BUILD IN A ROOM', goal: 'Place a shard inside your sealed room.', trigger: { kind: 'placed', what: 'in-room' } },
])

/** Each rung with its pictogram as its `art`, where there is one and it has none of its own. */
function withArt(rungs: LadderRung[]): LadderRung[] {
  return rungs.map((r) => {
    const art = r.art ?? badgeArt(r.id)
    return art ? { ...r, art } : r
  })
}
