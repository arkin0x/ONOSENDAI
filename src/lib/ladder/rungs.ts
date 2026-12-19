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
 * | SINGULARITY, GRAVITY WELL | none | the well has no blueprint: it is placed straight from held cores |
 *
 * THE MISSILE BATTERY (#1354) is the last rung, after FIRST LAUNCH: its own craft, marked as its prize is taken
 * (store/craftMarks.ts `missile_battery`), since its 400 missiles count as missiles like any other compile's. No reward:
 * its blueprint is granted once the Missile's is held (gameBlueprint.ts BATTERY_GIFT).
 * | MISSILE BATTERY | Missile Battery (once the Missile blueprint is held) | the gift comes first: no reward |
 */

import { CHRONITE, GLOWCORE } from '../blueprint/recipes'
import { AURORIC } from '../aurora/auroraRecipe'
import { MISSILE_CARD_ID, QUARRY_CARD_ID } from '../blueprint/gameCard'

/** The Singularity core's block id (lib/gravityWell/wellRules.ts CORE_BLOCK; the same by test), kept here so the table imports nothing heavy. */
export const SINGULARITY_CORE = 196

/**
 * What earns a rung: a predicate over what the client already holds, as data.
 *
 * | kind | met when |
 * |---|---|
 * | `stat` | MINING's total of `stat` (lib/miningRecord.ts COUNTERS: surveys, mined, charges, missiles, ...) is at least `min`; `collected` is every block ever collected, on any device |
 * | `held` | a block of kind `block` was ever held (TERRAIN, on any device: store/inventorySync.ts collectedFor) |
 * | `crafted` | the item was ever made from its recipe: a tool's date in the inventory record (compiler, swarm_pod), an item ever added (charge, missile, aurora; `flare` for a flare of any colour, `flare_<block>`), or a craft mark (store/craftMarks.ts: missile_battery). A preview's grant never counts |
 * | `placed` | one of yours was placed in the world: an Aurora (store/auroraOwn.ts), a gravity well (store/wellOwn.ts, a preview's test wells never), or a Beacon Flare lit, its work done and gone off (store/useFlares.ts: burning now, or last lit and published) |
 * | `card` | a blueprint is held in BLUEPRINTS, by its card id |
 * | `any` | any one of `of` |
 */
export type LadderTrigger =
  | { kind: 'stat'; stat: string; min: number }
  | { kind: 'held'; block: number }
  | { kind: 'crafted'; item: string }
  | { kind: 'placed'; what: 'aurora' | 'well' | 'flare' }
  | { kind: 'card'; card: string }
  | { kind: 'any'; of: readonly LadderTrigger[] }

export interface LadderRung {
  /** Kept on the device once earned: never renamed, never reused. */
  id: string
  /** The badge's name, the NEXT chip's only words while it is the goal. Upper case, short. */
  title: string
  /** One line in the BADGES panel: what counts. Never shown on the HUD. */
  goal: string
  trigger: LadderTrigger
  /** A game blueprint granted into BLUEPRINTS > HELD when earned, by its card id (lib/blueprint/gameCard.ts), if not held yet. */
  reward?: { card: string }
}

/** The ladder, in the order the NEXT chip walks it. */
export const LADDER_RUNGS: readonly LadderRung[] = [
  {
    id: 'first-survey', title: 'FIRST SURVEY', goal: 'Survey a chunk in TERRAIN.',
    // A block collected counts too: the tutorial's survey is not in MINING's totals, and nothing is mined unsurveyed.
    trigger: { kind: 'any', of: [{ kind: 'stat', stat: 'surveys', min: 1 }, { kind: 'stat', stat: 'collected', min: 1 }] },
  },
  {
    id: 'first-dig', title: 'FIRST DIG', goal: 'Mine a block.',
    // The tutorial's digs are not in MINING's totals (ruled 2026-11-14: tutorial moves count), but their blocks are collected.
    trigger: { kind: 'any', of: [{ kind: 'stat', stat: 'mined', min: 1 }, { kind: 'stat', stat: 'collected', min: 1 }] },
    reward: { card: QUARRY_CARD_ID },
  },
  { id: 'quarry-charge', title: 'QUARRY CHARGE', goal: 'Compile the Quarry Charge blueprint.', trigger: { kind: 'crafted', item: 'charge' } },
  { id: 'charge-placed', title: 'FIRST BLAST', goal: 'Place a Quarry Charge.', trigger: { kind: 'stat', stat: 'charges', min: 1 } },
  { id: 'glowcore', title: 'GLOWCORE', goal: 'Find a Glowcore.', trigger: { kind: 'held', block: GLOWCORE } },
  { id: 'compiler', title: 'COMPILER', goal: 'Compile the Compiler blueprint.', trigger: { kind: 'crafted', item: 'compiler' } },
  { id: 'auroric', title: 'AURORIC', goal: 'Find an Auroric.', trigger: { kind: 'held', block: AURORIC } },
  { id: 'aurora', title: 'AURORA', goal: 'Compile the Aurora blueprint.', trigger: { kind: 'crafted', item: 'aurora' } },
  { id: 'aurora-placed', title: 'NEW SKY', goal: 'Place an Aurora.', trigger: { kind: 'placed', what: 'aurora' } },
  // The flare questline (owner, 2026-12-19): make a Beacon Flare, then light it.
  { id: 'flare', title: 'FLARE', goal: 'Compile the Beacon Flare blueprint.', trigger: { kind: 'crafted', item: 'flare' } },
  { id: 'flare-lit', title: 'FLARE LIT', goal: 'Place a Beacon Flare and let it go off.', trigger: { kind: 'placed', what: 'flare' } },
  { id: 'singularity', title: 'SINGULARITY', goal: 'Find a Singularity core.', trigger: { kind: 'held', block: SINGULARITY_CORE } },
  { id: 'gravity-well', title: 'GRAVITY WELL', goal: 'Place a gravity well.', trigger: { kind: 'placed', what: 'well' } },
  { id: 'chronite', title: 'CHRONITE', goal: 'Find a Chronite.', trigger: { kind: 'held', block: CHRONITE } },
  {
    id: 'swarm-pod', title: 'SWARM POD', goal: 'Compile the Swarm Pod blueprint.',
    trigger: { kind: 'crafted', item: 'swarm_pod' },
    reward: { card: MISSILE_CARD_ID },
  },
  { id: 'missiles', title: 'MISSILES', goal: 'Compile the Missile blueprint.', trigger: { kind: 'crafted', item: 'missile' } },
  { id: 'first-launch', title: 'FIRST LAUNCH', goal: 'Fire a missile from the Swarm Pod.', trigger: { kind: 'stat', stat: 'missiles', min: 1 } },
  // The battery's own craft, not its 400 missiles (store/craftMarks.ts): no reward (its blueprint comes with the Missile's).
  { id: 'missile-battery', title: 'MISSILE BATTERY', goal: 'Compile the Missile Battery blueprint.', trigger: { kind: 'crafted', item: 'missile_battery' } },
]
