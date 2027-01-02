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

import type { SeatButtonTheme } from './splitMenu'
import { padKeysFrom, type PadKeyTheme } from './padKeys'
import type { IgnitionDef } from './ignition'
import { hornetColourOf } from './hornet/colour'
import { HORNET_COLOURS, hornetColour, hornetKindId, hornetPaintName } from './hornet/palette'
import { chevronFill } from './hornet/hud'
import type { Arrangement } from '../blueprint/format'
import type { SwarmProfileId } from '../swarm/swarmProfiles'
import { SAILFIN_BUILD } from './sailfinRecipe'
import { BRAWLER_BUILD } from './brawlerRecipe'
import { HORNET_BUILD, HORNET_RECIPES, HORNET_SLOT_BLOCKS } from './hornetRecipe'
import type { ShipPower } from './fuel'
import type { GroundRide } from './ground/ride'
import { previewHost } from '../blueprint/devGrant'
import { undertowOn } from './undertow/flag'
import { UNDERTOW_TUNE as UT } from './undertow/tune'
import { UNDERTOW_EYE_G } from './undertow/look'
import { hoverKind } from './hover/kind'
import { APSIS_TUNE } from './apsis/tune'
import { APSIS_EYE_G } from './apsis/look'
import { NOCTURNE_TUNE } from './nocturne/tune'
import { NOCTURNE_EYE_G } from './nocturne/look'

export interface ShipKind {
  /** Its id: in the prize (`{ type: 'tool', tool: 'ship', ship: id }`), the inventory, the synced record (`ship_<id>`), the cockpit. Lowercase letters only. */
  id: string
  /** What it is called. */
  name: string
  /** Its place on the hotbar: never a block id, never another tool's (lib/terrain/terrainDb.ts). */
  itemId: number
  /** Its blueprint's card id in BLUEPRINTS. */
  cardId: string
  /** What it does, on its prize's card (lib/blueprint/gameCard.ts toolWhat); without one, the card's plain line. */
  about?: string
  /**
   * The arrangement that compiles into it, with its key and lookup (PBKDF2-SHA256, checked by test against the real
   * derivation). Left out for a ship whose recipe this code does not hold: a hidden one is known here by its lookup
   * alone (lib/blueprint/hiddenRecipes.ts), and it is nobody's blueprint until it is found.
   */
  recipe?: Arrangement
  keyHex?: string
  lookup?: string
  /**
   * Where its blueprint has a slot of your choice (the Cyber Hornet's color, owner 2026-12-31): every exact build of it and
   * the kind each makes. `recipe` is then only the guide its card shows, the unknown block (255) in the slot, and is never
   * matched. Left out, `recipe` itself makes this kind.
   */
  builds?: ReadonlyArray<{ arrangement: Arrangement; ship: string }>
  /**
   * A kind that is one colorway of another (the Cyber Hornet's, lib/ships/hornet/palette.ts): the block whose color it
   * wears. Its own item, synced and owned as any kind is; it has no blueprint of its own, its family's makes it.
   */
  paint?: number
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
  /**
   * What its seat adds to the controls (owner, 2026-12-28): WEAPON in SMASH's place, opening to these holds (FIRE the
   * gatling, LAUNCH your swarm pod from the ship's own launchers). Left out, the seat has no WEAPON.
   */
  weapon?: readonly WeaponHold[]
  /** Its seat buttons in its own colours (lib/ships/splitMenu.ts SeatButtonTheme). Left out, the controls' own look. */
  seatButtons?: SeatButtonTheme
  /**
   * The shared round touch keys (JUMP, ACCEL or DOWN) in its own colours while you sit in it (lib/ships/padKeys.ts),
   * asked each time they are drawn, so it may follow the ship's own colourway. Left out, the controls' own look.
   */
  padKeys?: () => PadKeyTheme
  /** Its start on getting on (lib/ships/ignition.ts): the key, the button, the engine. Left out, it runs at once. */
  ignition?: IgnitionDef
  /**
   * The key (a KeyboardEvent code) for each hold under its HARDPOINT and UTILITY (owner, 2026-12-29, round 10: "if I
   * hold F for missiles, the Hardpoint button will act like I clicked it and the LAUNCH button will be highlighted while
   * I'm holding F. when I release F ... the sub-buttons will animate closed"): held, it opens that hold's menu with the
   * hold lit and works it; let go, the menu folds (store/seatKeys.ts). The buttons show them. A hold left out has no key.
   */
  seatKeys?: Readonly<Partial<Record<SeatHold, string>>>
  /**
   * The swarm pod profile its launchers always fire with (lib/swarm/swarmProfiles.ts), whatever the pod item is set to;
   * the item's own setting is left as it is. Left out, the item's profile.
   */
  swarmProfile?: SwarmProfileId
  /**
   * A throttle of its own below the first step (owner, 2026-12-28, the Brawler's): the lever eases smoothly from 0 up to
   * steps[1] and springs back to 0 when let go; steps[1] and up are detents that hold. Left out, every step is a detent,
   * as the Sailfin's and the Skiff's are.
   */
  analog?: AnalogThrottle
  /** The gatling's rounds a new ship of this kind comes with (owner, 2026-12-28: "let's start with 9999 bullets"). */
  rounds?: number
  /**
   * What its seat's UTILITY opens (owner, 2026-12-28, RULED: "sounds perfect"; 2026-12-29 the WORK PAD too): under
   * HARDPOINT, a menu as HARDPOINT's is (lib/ships/splitMenu.ts UTILITY_MENU; store/useSeatUtility.ts). Left out, the
   * seat has no UTILITY.
   */
  utility?: readonly UtilityHold[]
  /** GATHER's tractor beam (lib/ships/gatherBeam.ts): a forward cone `deg` wide and `reach` gibsons long, aimed by the ship. */
  gather?: { deg: number; reach: number }
  /**
   * ULTRASURVEY (lib/ships/ultrasurvey.ts): held `holdMs`, it surveys the `side` x `side` x `side` chunks round the ship.
   * Its report (terrain/UltraReport.tsx; owner, 2026-12-29) opens by itself when one finishes, by a tap on its button,
   * and by `reportKey` (a KeyboardEvent code) in the seat; a tap of its hold key there opens the card of the chunk you
   * are in (store/seatKeys.ts).
   */
  ultrasurvey?: { holdMs: number; side: number; reportKey?: string }
  /**
   * A WORK PAD it sets down (lib/ships/workPad.ts): a hologram floor `side` x `side` blocks, this device's alone, set out
   * behind the ship clear of its hull, which reaches `hull` gibsons level from its gibson's centre whichever way it is
   * turned (its model's level corners, as drawn). Set down once WORK PAD (or its key) is held `holdMs` (owner,
   * 2026-12-29, round 11: "a 2 second warm-up on deploying the build pad so I don't bump it accidentally"); stowed at once.
   */
  pad?: { side: number; hull: number; holdMs?: number }
  /**
   * A vehicle that rides surfaces instead of flying (lib/ships/ground/ride.ts; owner, 2026-12-29, the Cyber Hornet):
   * GRAVITY held on in the seat, every solid block holding it to its face, the sides steering, ACCEL in DOWN's place.
   * Left out, a ship that flies.
   */
  ground?: GroundRide
  /**
   * The key strip beside the hotbar with a mouse (terrain/TerrainView.tsx ShipKeysChip): each control's name and its
   * keys, in order (EVERY SHIP UNIQUE: the Cyber Hornet's are its own). Left out, a ship's: THROTTLE W S, BURN SHIFT,
   * STOP X.
   */
  keys?: ReadonlyArray<{ label: string; keys: readonly string[] }>
  /**
   * Its throttle panel shows with a mouse and keys too, not only under a finger (owner, 2026-12-30, of the Cyber Hornet:
   * "i think we should show the throttle UI on desktop regardless"): terrain/TerrainView.tsx DeskThrottle.
   */
  deskThrottle?: boolean
  /**
   * The racers' shared pads in its seat, on every device (hud/RacerPads.tsx; owner, 2027-01-01: "adopt the undertow
   * steer/throttle controls for all racers and the Cyber Hornet"): STEER on the left, its own throttle lever on the
   * right with LOOK inboard of it, both in its colors (padKeys), JUMP over LOOK, no ACCEL button, no key strip and
   * no desk panel (the pads print their keys with a mouse).
   */
  racerPads?: boolean
}

/** A ship's key strip, where its kind names none. */
export const SHIP_KEYS: ReadonlyArray<{ label: string; keys: readonly string[] }> = [
  { label: 'THROTTLE', keys: ['W', 'S'] },
  { label: 'BURN', keys: ['SHIFT'] },
  { label: 'STOP', keys: ['X'] },
]

/**
 * A hold under a seat's UTILITY (store/useSeatUtility.ts); `workpad` sets the kind's `pad` down (store/workPadStore.ts);
 * `report` is a tap, the kind's ULTRASURVEY report (terrain/UltraReport.tsx).
 */
export type UtilityHold = 'gather' | 'ultrasurvey' | 'workpad' | 'report'

/**
 * A ship's analog band (ShipKind analog): how long W held takes to lock the first step, ms; a tap's nudge up the band,
 * 0 to 1; how long the lever takes to spring back to 0 once let go, ms; the colour its throttle is drawn in.
 */
export interface AnalogThrottle { lockMs: number; tap: number; springMs: number; tone: 'orange' | 'yellow' }

/** A hold under a seat's WEAPON (store/useSeatWeapon.ts). */
export type WeaponHold = 'fire' | 'launch'
/** Any hold of a seat's menus. */
export type SeatHold = WeaponHold | UtilityHold

/** The Singularity core (lib/terrain/blocks.ts id 196). */
export const SINGULARITY_CORE = 196

/**
 * The Skiff. Its recipe is hidden in the world and is not in this code (owner, 2026-12-22: "a ship blueprint exists for
 * a player only once they've found it"): it is known by its lookup alone, in the list of hidden recipes, and is
 * nobody's blueprint until they hold its found card. The old recipe of 46 blocks is gone for good and makes nothing.
 */
export const SKIFF: ShipKind = {
  id: 'skiff',
  name: 'The Skiff',
  itemId: 1100,
  cardId: 'game:ship-skiff',
  // Nothing held shows it: it is found.
  unlock: [],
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
 * Its blueprint is the game's own, shown by crafting any of the materials it asks for (lib/blueprint/unlockRules.ts
 * craftAny), once the Sailfin is out (released.ts). 53 blocks with its wings, built round one Glowcore: the first tank of fuel
 * (sailfinRecipe.ts).
 */
export const SAILFIN: ShipKind = {
  id: 'sailfin',
  name: 'The Sailfin',
  itemId: 1101,
  cardId: 'game:ship-sailfin',
  about: 'A small ship you fly from your hotbar, far faster than you can walk. It burns Glowcore for fuel.',
  recipe: SAILFIN_BUILD,
  keyHex: 'd49c86d2453f8bdda066cd625bde7d81c3936cfa9081e1eac6af14d69546ef57',
  lookup: '596649a195b3b5ff36f9c5b9b235226f305112a83ac26c8f2369405a85ba98cc',
  // Crafted, not held: the rule is craftAny (lib/blueprint/gameBlueprint.ts shipGift).
  unlock: [],
  steps: [0, 14, 18, 22],
  burn: 36,
  accel: 60,
  decel: 72,
  thrust: 10,
  burnEase: 0.5,
  power: 'glowcore',
}

/**
 * The Brawler, the third ship (owner, 2026-12-28; onosendai/ships/ship3-design-2026-12-28/DESIGN.md): a heavy armoured
 * worker with a launcher of hex tubes high on each side, on a Singularity core. Heavy and steady: its steps 7, 8, 12 and
 * 16 are under the Sailfin's slowest, its afterburner 24; it takes about a second to reach its top step and longer to
 * stop, where the Sailfin snaps. Its sides and its back thrust ease on the band's own curve up to the band's top, 7, as
 * forward does (owner, 2026-12-28), and spring back to 0; up and down keep `thrust` (7). Its afterburner is the slowest to come on.
 *
 * Its blueprint is the game's own from day one, as the Sailfin's is (owner, 2026-12-28): shown by crafting any of the
 * materials it asks for. 164 blocks round one Singularity core, 11 wide, 5 high, 12 long (brawlerRecipe.ts; the owner's, 2026-12-29).
 */
export const BRAWLER: ShipKind = {
  id: 'brawler',
  name: 'The Brawler',
  itemId: 1102,
  cardId: 'game:ship-brawler',
  about: 'A heavy mining ship with multiple weapons and utilities, including a chain gun, swarm pods, tractor beam, construction pad, and ultrascan radar.',
  recipe: BRAWLER_BUILD,
  keyHex: '0f234677083096a36a11f08d7aa0eee7874adcba6cb54a2c610409328c88bfde',
  lookup: '25a6c009aa01014d2e6f4682ab0682c3bd76eb24865115cd8f27deed26de00cc',
  unlock: [],
  steps: [0, 7, 8, 12, 16],
  burn: 24,
  accel: 16,
  decel: 14,
  thrust: 7,
  burnEase: 0.9,
  weapon: ['fire', 'launch'],
  // Its seat buttons in its display's yellow, their holds in its throttle's orange, on a dark plate (owner, 2026-12-29;
  // lib/ships/brawler/hud.ts AMBER, styles.css .ship-throttle.is-orange).
  seatButtons: { main: '#ffc259', sub: '#ff8a24', bg: 'rgba(5, 6, 8, 0.88)' },
  // R FIRE, F LAUNCH; Q GATHER, G ULTRASURVEY, E the WORK PAD (the keys these were since round 2 and slice 2).
  seatKeys: { fire: 'KeyR', launch: 'KeyF', gather: 'KeyQ', ultrasurvey: 'KeyG', workpad: 'KeyE' },
  // Its volley always spreads wide (coordinator, 2026-12-28, after the owner's "the volley should aim at a wider area").
  swarmProfile: 'scatter',
  // Its own throttle (owner, 2026-12-28): 0 to 7 eased like a stick and sprung back to 0; 8, 12 and 16 held; W held 2 s locks 7.
  // The sides and the back thrust the same 0 to 7 on the same curve (store/useShip.ts axesFrame); `thrust` is up and down only.
  analog: { lockMs: 2000, tap: 0.3, springMs: 350, tone: 'orange' },
  rounds: 9999,
  // UTILITY (owner, 2026-12-28): GATHER's forward cone (coordinator's numbers, about 30 degrees and 24 gibsons), and
  // ULTRASURVEY, its only survey: 10 s held, the 3 x 3 x 3 chunks round it. And the 16 x 16 WORK PAD, set down anywhere
  // there is room (owner, 2026-12-29: "the work pad button can come out of the utility button").
  // And REPORT above ULTRASURVEY, its report (owner, 2026-12-29, round 11: "Add a REPORT button above ULTRASURVEY with
  // the key hint H").
  utility: ['gather', 'ultrasurvey', 'workpad', 'report'],
  gather: { deg: 30, reach: 24 },
  // H: the report for the 27 chunks round it, from the surveys known (owner, 2026-12-29; out of the seat H is HOP).
  ultrasurvey: { holdMs: 10_000, side: 3, reportKey: 'KeyH' },
  // Its hull reaches 2.82 gibsons to the nose and 2.42 to each side at 0.68 a unit: 3.72 at a corner.
  // Held 2 s to set down, stowed at once (owner, 2026-12-29, round 11).
  pad: { side: 16, hull: 3.75, holdMs: 2000 },
}

/**
 * The Cyber Hornet, the fourth vehicle and the first that is no ship (owner, 2026-12-29: "not a ship but a cyberbike -
 * itll act like a ship but you'll primarily drive it on collision surfaces"; onosendai/cyber-hornet-2026-12-29/BRIEF.md):
 * it rides whatever is under it, only with GRAVITY on, wrapping over edges onto walls and undersides as if every block
 * were Mossweave. Top speed 128 g/s.
 *
 * Its throttle is the Brawler's (owner: "throttle can work exactly like brawler"): eased from 0 up to its first stage
 * and sprung back, then stages that hold, 32, 64, 96 and 128 (the Chevron's four pips). ACCEL, in DOWN's place, climbs
 * faster and faster to 128 while held and eases back to the next lower stage once let go; the throttle pulled to zero
 * brakes. Sliding the throttle left and right steers, softened at speed. On a Singularity core, which never runs out
 * (the standing ruling for every ship but the Sailfin).
 *
 * How it is made is not ruled (owner to rule): no recipe here, and it is not out (released.ts), so only a preview's
 * `?ship=1` holds one.
 */
/**
 * The Cyber Hornet's top speed, gibsons a second: 128, or 256 on a preview build (or localhost) with `&hornetspeed=256`
 * (owner, 2026-12-30: "let's just give 256 gibsons/sec a try on the hornet as an experiment. don't change the decals
 * yet"). Its throttle's steps, ACCEL's rates, braking and the fans scale with it; the trail stays 128 long and the "128"
 * on the bike stays. Read once a page.
 */
export const HORNET_TOP: number = (() => {
  try { if (typeof location !== 'undefined' && previewHost() && new URLSearchParams(location.search).get('hornetspeed') === '256') return 256 } catch { /* 128 */ }
  return 128
})()
const HK = HORNET_TOP / 128

export const HORNET: ShipKind = {
  id: 'hornet',
  name: 'The Cyber Hornet',
  itemId: 1103,
  cardId: 'game:ship-hornet',
  about: 'A cyberbike on a Well Core 2. It rides any surface at up to 128 gibsons a second, over edges and up walls. A rare block in its rear hub sets its color.',
  // Its blueprint (hornetRecipe.ts; owner, 2026-12-31): the guide on its card, and the nine builds, one a colorway, each
  // making its own Hornet (HORNET_KINDS); the hub left empty, this yellow one.
  recipe: HORNET_BUILD,
  keyHex: 'f978c1e74bc44b8450cd50558b097c1a404ac5b3a23448425ee29ba2353bc401',
  lookup: 'cdb5060fa0df33f77a17fba9eb5d428a24f92a41ebfb8055ee5d6ed18bcf0e47',
  builds: [...HORNET_RECIPES].map(([block, arrangement]) => ({ arrangement, ship: hornetKindId(block) })),
  unlock: [],
  steps: [0, 32 * HK, 64 * HK, 96 * HK, 128 * HK],
  burn: HORNET_TOP,
  // The throttle's steps are taken briskly; braking from the top to a stop takes about two seconds.
  accel: 40 * HK,
  decel: 64 * HK,
  // No thrusters: its sides steer and JUMP is the walk's own jump.
  thrust: 0,
  burnEase: 0.6,
  analog: { lockMs: 1500, tap: 0.3, springMs: 350, tone: 'yellow' },
  seatButtons: { main: '#ffc400', sub: '#ffb400', bg: 'rgba(5, 6, 8, 0.88)' },
  // JUMP and ACCEL in the bike's own colour (owner, 2026-12-31: "hornet yellow while in the hornet, not green"): the
  // colourway's, as its Chevron is (coordinator's call, 2026-12-31: a Voidpearl Hornet's keys are violet).
  padKeys: () => padKeysFrom(chevronFill(hornetColourOf(null))),
  // Getting on (owner, 2026-12-31): the key a quarter turn, the button in and lit, the engine roaring to life by 1.2 s.
  ignition: { keyS: 0.3, pressAt: 0.3, pressS: 0.14, runAt: 1.2 },
  ground: {
    // About 3 s from the first stage to the top held: slow to start, faster and faster.
    accel: { from: 10 * HK, to: 64 * HK, rampS: 2.2 },
    ease: 18,
    // A thumb on the throttle (owner, 2026-12-31: "once I've already touched and held, the steering should be very
    // responsive evenly across my finger's sweep"): the drag takes hold at 6 px and steers from there, 1.5 px against
    // jitter, full lock at 45 px, a mild 30% expo (a touch finer near the middle; `&steer=linear` for none, to feel
    // both), the push itself linear (power 1). At speed it keeps most of its turn (floor 0.65: 93% at 32, 83% at 64,
    // 72% at 128; it was 87, 68 and 48%, the cut at 128 too strong).
    steer: { degS: 110, halfAt: 64, floor: 0.65, power: 1, thumb: { take: 6, dead: 1.5, full: 45, power: 1, expo: 0.3 }, keys: { rise: 0.28, fall: 0.17, reverse: 0.12, gamma: 1.4 } },
    lean: { maxDeg: 45, g: 66.7, tau: 0.16 },
    camRoll: 1 / 3,
    // The saddle's eye over the tank, 0.12 over the model's, as the visor's study has it (owner's pick, 2026-12-31): the
    // cowl's crown 5 to 6 degrees under the horizon and the body's decal under the eye; the bike felt under you: the
    // camera takes 70% of the lean, a faint buzz with speed, a nod on landing, tipped back on ACCEL and forward braking.
    // 0.25 forward under the glass (owner, 2026-12-31: "a bit farther forward in the cockpit, but only a bit"): 7.5% of the
    // canopy's 3.35, so less of its rear dome sits over you; the crown kept where it was under the horizon (saddleDrop).
    seat: { back: -0.25, down: -0.12, roll: 0.7, rollTau: 0.08, buzz: { deg: 0.06, hz: 29 }, land: { degPerS: 2.2, most: 1.6, tau: 0.09 }, accelDeg: 0.9, brakeDeg: 0.9, pitchTau: 0.3 },
    fansFrom: 32,
    fansFull: HORNET_TOP,
    grip: 'solid',
    wrapDepth: 2,
    // It reads lanes, at the kit's strength (TRACK-KIT section 6; only the test course has any yet: lib/track/). Where a
    // lane has no strength of its own, a guard rail half a gibson in from each lip (owner, 2026-12-30: "I'd say 0.5g for
    // the lip"): only while you slide toward that lip faster than 1 g/s and do not steer toward it, it holds the slide,
    // nudges you back at up to 28 g/s, turns you at most 5 degrees a second, and costs up to 1.2 of your speed a second
    // met head on (a glance next to nothing). Hugging the inside of a corner is free. Never turns you round.
    lane: { strength: 1, rail: { band: 0.5, push: 28, turnDeg: 5, scrub: 1.2, outMin: 1 } },
    // In the air for more than 0.2 s it rolls toward the track below, at most 180 degrees a second, eased (off the
    // Drop's underside upside down, 1.2 s to come round; every jump kinder).
    airRight: { afterS: 0.2, degS: 180, tauS: 0.25 },
    // The horizon a third of the way down the screen; the cowl's crown no higher than 60% down, the road open between.
    view: { horizon: 1 / 3, crown: 0.6 },
    // The owner's framing (2026-12-30, owner-2026-12-30-chase-target.webp, then "the horizon and oncoming track are dead
    // center and have clearance above the bike"): the camera level, the horizon at the middle, close behind the rear
    // wheel and a little over the seat, the bike wholly under the horizon with 5% of the screen clear over it; higher as
    // the fans open over it (riseOpen); a fifth farther and 13 degrees wider at 128, a little farther while ACCEL gains,
    // all eased (lib/ships/ground/ride.ts chaseStep, scene/__tests__/hornetChase.test.ts).
    // Between the seat and behind a smooth move (owner, 2026-12-31: "the transition between first and third person is
    // not smooth"; the straight glide before it passed the camera back through the bike): 0.45 s eased, lifted 0.6 of a
    // cell over the straight way, up and over the tail; the cockpit fades out over the first 0.8 cells and the bike seen
    // from outside shows from there, clear of its canopy's glass (at 0.4 the camera was still in it, the glass filling
    // the screen: the frame strips, 2026-12-31).
    chase: { rise: 0.22, riseOpen: 0.78, level: 0, near: 0.54, nearest: 2.6, far: 0.2, fov: 13, surge: 0.12, ease: 0.45, glide: { ms: 450, arc: 0.6, cross: 0.8 } },
    // The fans deploy and fold in about half a second, a little past the end and back (lib/ships/ground/ride.ts fansStep).
    fansEase: { hz: 1.4, zeta: 0.7 },
    // Its way asked for 2.5 s ahead (320 gibsons at the top); held to stop 8 short of ground still coming.
    ahead: { seconds: 2.5, margin: 8 },
  },
  // Its throttle panel with a mouse too (owner, 2026-12-30), now the racers' pads on every device (owner, 2027-01-01).
  deskThrottle: true,
  racerPads: true,
  // Its own controls: the throttle's up and down for speed and to brake, its sides to steer, ACCEL in DOWN's place, JUMP.
  keys: [
    { label: 'THROTTLE', keys: ['W', 'S'] },
    { label: 'STEER', keys: ['A', 'D'] },
    { label: 'ACCEL', keys: ['SHIFT'] },
    { label: 'JUMP', keys: ['SPACE'] },
  ],
}

/**
 * The Cyber Hornet's colorways (owner, 2026-12-31: one item per colorway): one kind for each rare block its blueprint's
 * slot takes, the Hornet in every way but its color, its own item (1104 on) and its own name. Built only from the
 * Hornet's blueprint (HORNET builds), with that block in the slot.
 */
export const HORNET_PAINTED: readonly ShipKind[] = HORNET_SLOT_BLOCKS.map((block, i) => ({
  ...HORNET,
  id: hornetKindId(block),
  name: `The ${hornetPaintName(block)} Cyber Hornet`,
  itemId: 1104 + i,
  about: `A cyberbike on a Well Core 2, in ${HORNET_COLOURS[block].name}. It rides any surface at up to 128 gibsons a second, over edges and up walls.`,
  recipe: undefined, keyHex: undefined, lookup: undefined, builds: undefined,
  paint: block,
  padKeys: () => padKeysFrom(chevronFill(hornetColour(block))),
}))
/** Every Cyber Hornet: the yellow one, then a kind for each colorway. */
export const HORNET_KINDS: readonly ShipKind[] = [HORNET, ...HORNET_PAINTED]

/**
 * UNDERTOW (owner, 2026-12-31: SLED 05 named UNDERTOW), the 256 class anti-gravity hovercraft: a PREVIEW, only on a
 * page with `?undertow=1` (undertow/flag.ts), granted by `?ship=1` as every kind is. No recipe here: the proposal
 * (hovercraft-2026-12-31/RECIPE.md, a Well Core 4 at its heart) waits for the owner's ruling. Every number of its ride
 * is a knob in undertow/tune.ts.
 */
export const UNDERTOW: ShipKind = {
  id: 'undertow',
  name: 'UNDERTOW',
  itemId: 1112,
  cardId: 'game:ship-undertow',
  about: 'An anti-gravity racer that hangs on a caged Well Core. It floats over the track at up to 256 gibsons a second, rides the walls and turns on its airbrakes.',
  unlock: [],
  steps: [...UT.steps],
  burn: UT.top,
  accel: UT.stageAccel,
  decel: UT.coast.decel,
  thrust: 0,
  burnEase: 0.6,
  analog: { lockMs: 1500, tap: 0.3, springMs: 350, tone: 'orange' },
  seatButtons: { main: '#b48cff', sub: '#9e4dff', bg: 'rgba(5, 6, 8, 0.88)' },
  padKeys: () => padKeysFrom('#9e4dff'),
  ground: {
    accel: { from: UT.climb.from, to: UT.climb.to, rampS: UT.climb.rampS },
    ease: UT.coast.ease,
    steer: { degS: UT.steer.degS, halfAt: UT.steer.halfAt, floor: UT.steer.floor, power: 1, thumb: { take: 6, dead: 1.5, full: 45, power: 1, expo: 0.3 }, keys: { ...UT.keys } },
    lean: { maxDeg: UT.bank.maxDeg, g: 66.7, tau: UT.bank.tau },
    camRoll: UT.bank.camShare,
    seat: { back: UT.seat.back, down: UT.seat.down, roll: UT.bank.camShare, rollTau: 0.1, buzz: { deg: 0.05, hz: 31 }, land: { degPerS: 2, most: 1.4, tau: 0.1 }, accelDeg: 0.8, brakeDeg: 1.2, pitchTau: 0.3 },
    fansFrom: 64,
    fansFull: UT.top,
    grip: 'solid',
    wrapDepth: 2,
    // The Hornet's guard rail at every lip (a wall's top, the curb), wider and firmer for a craft this fast and heavy:
    // steered over a lip anyway, it flies off (it never wraps an edge) and is set back on the last line it crossed.
    lane: { strength: 1, rail: { band: 3, push: 40, turnDeg: 8, scrub: 1.2, outMin: 1 } },
    airRight: { afterS: 0.2, degS: 150, tauS: 0.3 },
    view: { horizon: UT.seat.horizon, crown: UT.seat.crown },
    // Farther back and higher than the Hornet (a craft twice as long), pulling away with speed.
    chase: { rise: 0.5, riseOpen: 0.6, level: 0, near: 1, nearest: 4, far: 0.2, fov: 18, surge: 0.1, ease: 0.45, glide: { ms: 450, arc: 0.8, cross: 1.2 } },
    fansEase: { hz: 1.2, zeta: 0.75 },
    ahead: { seconds: 2, margin: 8 },
    eye: UNDERTOW_EYE_G,
    hover: true,
  },
  // Its pads stand on a desktop too, moved by the keys and printing them (hud/HoverPads.tsx): no desk lever, no strip.
  deskThrottle: false,
  keys: [
    { label: 'THROTTLE', keys: ['W', 'SHIFT'] },
    { label: 'STEER', keys: ['A', 'D'] },
    { label: 'AIRBRAKE', keys: ['Q', 'E'] },
    { label: 'BRAKE', keys: ['S'] },
    // AUTO AIRBRAKE's switch (store/autoAirbrake.ts AUTO_AIRBRAKE_CODE).
    { label: 'AUTO AIRBRAKE', keys: ['H'] },
  ],
}

/**
 * APSIS (owner, 2027-01-01: PERIGEE picked with THE PASS tail lights, then renamed APSIS), the 256 class's light racer
 * in Gibsonite magenta: UNDERTOW's ride on its own profile (apsis/tune.ts), the same preview page (`?undertow=1`).
 */
export const APSIS: ShipKind = hoverKind(UNDERTOW, {
  id: 'apsis',
  name: 'APSIS',
  itemId: 1113,
  cardId: 'game:ship-apsis',
  about: 'A light anti-gravity racer in Gibsonite magenta. It floats low over the track at up to 256 gibsons a second and turns quickest of its class.',
  tune: APSIS_TUNE,
  eye: APSIS_EYE_G,
  colors: { main: '#f08cff', sub: '#e23bff' },
  padKeys: () => padKeysFrom('#e23bff'),
  chaseScale: 0.95,
  // UNDERTOW's keys, and FLOAT, its height, on Space (up) and C (down); on a phone STEER slid up or down (hud/HoverPads.tsx).
  keys: [...(UNDERTOW.keys ?? []), { label: 'FLOAT', keys: ['SPACE', 'C'] }],
})

/**
 * NOCTURNE (owner, 2027-01-01: picked with THE STAVE tail lights), the 256 class's heavy racer in black and chrome:
 * UNDERTOW's ride on its own profile (nocturne/tune.ts), the same preview page (`?undertow=1`).
 */
export const NOCTURNE: ShipKind = hoverKind(UNDERTOW, {
  id: 'nocturne',
  name: 'NOCTURNE',
  itemId: 1114,
  cardId: 'game:ship-nocturne',
  about: 'A heavy anti-gravity racer in black and chrome on a Well Core 8. It rides high and steady at up to 256 gibsons a second and turns hardest on its airbrakes.',
  tune: NOCTURNE_TUNE,
  eye: NOCTURNE_EYE_G,
  colors: { main: '#e6ebf2', sub: '#a9b1c0' },
  // The pads in THE STAVE's cool chrome (nocturne/model.ts LAMP: its tail lights burn a blue-white).
  padKeys: () => padKeysFrom('#c9d2ea'),
  chaseScale: 1.08,
})

/** The 256 class hovercraft, in their hotbar order: UNDERTOW, APSIS, NOCTURNE (only on the preview page). */
export const HOVER_KINDS: readonly ShipKind[] = [UNDERTOW, APSIS, NOCTURNE]

/** Every kind of ship, in the order their blueprints are listed: the starter first (the hovercraft only on their preview page). */
export const SHIP_KINDS: readonly ShipKind[] = [SAILFIN, SKIFF, BRAWLER, ...HORNET_KINDS, ...(undertowOn() ? HOVER_KINDS : [])]

/** The exact builds of a kind's blueprint and the kind each makes: its `builds`, else its recipe making itself. */
export const shipBuildsOf = (k: BlueprintShip): ReadonlyArray<{ arrangement: Arrangement; ship: string }> => k.builds ?? [{ arrangement: k.recipe, ship: k.id }]

/** A kind whose recipe this code holds: one with a blueprint to show and to build. */
export type BlueprintShip = ShipKind & { recipe: Arrangement; keyHex: string; lookup: string }
const hasRecipe = (k: ShipKind): k is BlueprintShip => !!k.recipe && !!k.keyHex && !!k.lookup

/**
 * The kinds whose blueprint this code can show and build, each once it is out (released.ts): those whose recipe it
 * holds. The Sailfin; the Skiff's is hidden, and the Brawler has none yet.
 */
export const BLUEPRINT_SHIPS: readonly BlueprintShip[] = SHIP_KINDS.filter(hasRecipe)

/**
 * THE VEHICLES (owner, 2026-12-29: "it's time to separate the vehicles from tools"): every kind in this registry is a
 * vehicle, the ships now and the vehicles to come (the Cyber Hornet), each added here. The Bag's VEHICLES sections, in
 * MINING and in BLUEPRINTS, ask these and never a list of names. Items a ship uses (the Ammo Can) are not vehicles.
 */
export const VEHICLE_KINDS: readonly ShipKind[] = SHIP_KINDS
/** Whether a hotbar entry is a vehicle. */
export const isVehicleItem = (itemId: number): boolean => VEHICLE_KINDS.some((k) => k.itemId === itemId)
/** Whether a blueprint's card id is a vehicle's. */
export const isVehicleCard = (cardId: string | undefined): boolean => VEHICLE_KINDS.some((k) => k.cardId === cardId)
/** Whether a prize is a vehicle. */
export const isVehiclePrize = (p: { type: string; tool?: string; ship?: unknown }): boolean => isShipPrize(p) && VEHICLE_KINDS.some((k) => k.id === p.ship)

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
// A ground vehicle (the Cyber Hornet) is left out: others see its rider as their avatar until its own published kind is
// ruled (cyber-hornet BRIEF.md, plan point 4), so how fast others' moves glide stays as the ships set it.
export const SHIP_CRUISE_MAX = Math.max(...SHIP_KINDS.filter((k) => !k.ground).map((k) => Math.max(...k.steps)))

/** A ship as a prize: only ever a game recipe's (lib/blueprint/format.ts Prize). */
export const isShipPrize = (p: { type: string; tool?: string; ship?: unknown }): p is { type: 'tool'; tool: 'ship'; ship: string } => p.type === 'tool' && p.tool === 'ship' && typeof p.ship === 'string'
/** The kind a prize is, or null. */
export const shipOfPrize = (p: { type: string; tool?: string; ship?: unknown }): ShipKind | null => (isShipPrize(p) ? shipKind(p.ship) : null)
/** The ship's name in the synced inventory's tools (lib/inventoryRecord.ts): `ship_<id>`. */
export const shipToolName = (k: ShipKind): string => `ship_${k.id}`
