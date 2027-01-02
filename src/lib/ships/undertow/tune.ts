/**
 * tune.ts - UNDERTOW's knobs, every one in this one place, to tune after the owner's first ride (owner, 2026-12-31: our
 * own racing knobs, nothing borrowed, no shields, no stat bars). First guesses from hovercraft-2026-12-31/IDEATION.md.
 * Speeds in gibsons a second, rates in gibsons a second per second, angles in degrees, times in seconds.
 */

import { HANDLING, withHandling } from '../hover/handling'

/** UNDERTOW's first tune, its steering and airbrake at full strength (hover/handling.ts scales them: UNDERTOW_TUNE). */
const UNDERTOW_BASE = {
  /** Top speed (class ruled 2026-12-31: 256) and the throttle's four stages under it. */
  top: 256,
  steps: [0, 64, 128, 192, 256] as const,
  /** CLIMB: ACCEL held, the speed climbs from `from` to `to` a second over `rampS` (rest to 256 in about 6 s). */
  climb: { from: 24, to: 64, rampS: 3 },
  /** The throttle's own pick-up toward a higher stage. */
  stageAccel: 40,
  /** COAST: letting off (or the throttle lower), how slowly it sheds speed. ACCEL let go eases the stage down at `ease`. */
  coast: { decel: 22, ease: 20 },
  /**
   * ARC LAG: steering turns the nose at once, the path follows this many seconds behind (the tail swings wide). Halved
   * after the first ride (0.2 was): on top of a thumb's own reaction it made the turns late at 256.
   */
  arcLag: 0.1,
  /** How far ahead of the path the nose is drawn at the most while the path catches up, degrees. */
  noseLeadDeg: 9,
  /**
   * STEERING CAP: a full push, degrees a second at rest; at speed it keeps `floor` of that (about 66 deg/s at 256). Raised
   * after the first ride with the airbrakes' bite halved, so the sweepers at 256 are the steering's alone and the
   * canyon's corner is steering and the airbrake (0.42 was: about 44 deg/s at 256, short of a sweeper's 45).
   */
  steer: { degS: 90, halfAt: 96, floor: 0.7 },
  /**
   * A and D held on a keyboard (lib/ships/ground/keySteer.ts): full lock in `rise` seconds, eased in, so a held key is a
   * full stick and opens that side's airbrake past `airbrakeFrom` as a thumb does (owner, 2027-01-01: "if I hold A or D
   * the air brakes do not come out"). 0.28 was the rise.
   */
  keys: { rise: 0.25, fall: 0.17, reverse: 0.12, gamma: 1.4 },
  /**
   * AIRBRAKE BITE: one airbrake fully out adds this turn that side, degrees a second. Halved after the first ride (owner,
   * 2026-12-31: "when they kick in they're too powerful and I can't ever make a turn properly"): 60 was.
   */
  airbrakeBiteDeg: 30,
  /** AIRBRAKE COST: one airbrake fully out takes this share of the speed a second. */
  airbrakeCost: 0.08,
  /** How quickly an airbrake panel opens and closes, seconds. */
  airbrakeTau: 0.09,
  /**
   * Past this share of the steering's travel (a thumb's slide, or A or D held, the same on a phone and a keyboard) the
   * airbrake on that side opens, easing in (a smooth step, never a snap) to fully out at the end of the travel. Raised after the first ride (owner: "increase the tolerance so that
   * the air breaks kick in later when you make a hard turn"): 0.6 was.
   */
  airbrakeFrom: 0.9,
  /**
   * AUTO AIRBRAKE (owner, 2027-01-02, the rule: "the airbrake must NOT deploy until the normal turn has reached its
   * maximum strength AND the player is still holding the turn past that"; "it wasn't so touchy before": A or D held
   * reached full lock in a quarter of a second and opened it at once). With AUTO AIRBRAKE on (store/autoAirbrake.ts),
   * that side's airbrake stays shut until the steering is at full lock (`satAt` of its travel) and the grip turn has
   * reached `turnAt` of what full lock turns, and full lock has been held `holdS` seconds; then it eases in (a smooth
   * step) over `easeS`,
   * and a thumb pushed on past full lock (`overPx` px past it on STEER) brings it in by how far, at once. Let go of full
   * lock and it folds. Q and E open it by hand, either way.
   */
  autoAirbrake: { satAt: 0.995, turnAt: 0.8, holdS: 0.25, easeS: 0.45, overPx: 28 },
  /** FULL BRAKE: both airbrakes out, gibsons a second per second. */
  fullBrake: 150,
  /**
   * JUMP: off for a hovercraft (2027-01-01, owner: "I'm not sure we should have a jump button at all"): its air comes
   * only from kickers, ramps and crests. True brings the button, Space and the ride's jump back together.
   */
  jump: false,
  /**
   * AIR: airborne the craft has no thrust and no grip, and the air's drag takes `drag` of the level speed a second and
   * `decel` g/s more (owner, 2027-01-01: "punish air time"). lib/track/follow.ts airStep.
   */
  air: { drag: 0.06, decel: 12 },
  /**
   * LANDING IMPACT: `perS` of the speed for each second in the air, `perDeg` more for each degree the flight came down
   * into the surface past `freeDeg`, `most` at the most (owner: "landing from airtime should punish you too, because you
   * hit the course"). A cost of `hardAt` is a full hit: the sparks, the flash, the squash, the thud and the camera's
   * jolt (`joltG` gibsons down) all scale by the cost over it. lib/track/follow.ts landingCost.
   */
  land: { perS: 0.08, freeDeg: 4, perDeg: 0.012, most: 0.45, hardAt: 0.25, joltG: 0.22 },
  /**
   * EDGE SCRAPE (owner, 2027-01-01: "I only want punishment for touching the edge of the track piece, not going off the
   * main course. Riding on walls is a very effective strategy, and it should be encouraged in an antigravity context"):
   * banks, curled walls and half-pipes ride free; the hull within `touch` gibsons of a piece's edge (a wall's rim, a
   * slab's side, a declared lip: the hull's half width, 9 across at size 0.6) costs `base` of the speed a second and
   * `decel` g/s, `angle` more heading straight into it, with the sparks and the sound. lib/track/follow.ts hoverEdge.
   */
  scrape: { touch: 2.7, base: 0.3, decel: 20, angle: 1.2 },
  /**
   * BANK: the most the craft tilts into a turn, degrees, eased in and out; the camera's share of it (0: the camera never
   * rolls, in the seat or behind). Cut after the first ride (owner, 2026-12-31: "it shouldn't roll so much because it's
   * supposed to be floating off the ground"; "a very slight roll would be a nice touch ... it's got to be really
   * slight"): 35 was. The turn's cue is the antigrav waves pushing out on the outside of the turn (model.ts).
   */
  bank: { maxDeg: 3.5, camShare: 0, tau: 0.3 },
  /** FLOAT: the hull's float over the surface at rest (gibsons at scale 1), the squat at the top speed, the landing dip, the bob. */
  float: { height: 0.9, squat: 0.3, landDip: 0.35, landS: 0.33, bob: 0.05, bobHz: 0.35 },
  /**
   * WALL RIDE. The owner's rule (2026-12-31): "operate exactly like the cyber bike except they can't wrap around a sharp
   * edge", so by default the walls ride as the Hornet's do (no pull down them, the guard rail near the top) and both
   * extras are off. `gravity`: a share of the walk's gravity pulling the craft down a curled wall (0 off; 1 a corner's
   * speed climbs it and the straight after lets it down). `lipBand`: gibsons short of a wall's top where the cushion
   * skims the lip and is set back inside, costing `lipCost` of the speed a second (0 off: past the top it flies off).
   */
  wallRide: { gravity: 0, lipBand: 0, lipCost: 0.9 },
  /**
   * NOT USED YET, the next step after the first ride (owner, 2026-12-31): the pilot sets the float in flight; low grips
   * and bottoms out on dips (sparks, speed lost), high rides bumps but lifts off crests. One value now: the float.
   */
  floatControl: { min: 0.4, max: 1.6, start: 0.9 },
  /** WELL FLING: a gravity well's slingshot past top speed (not on the course yet; the Hornet's rules when it comes). */
  wellFling: 1,
  /** WELL CORE SIZE: its heart (RECIPE.md proposal, not ruled). */
  wellCore: 4,
  /** SIZE: drawn at this share of the design's units (the design is 13 long, 9 across the pads). */
  size: 0.6,
  /**
   * THE PADS (a touch screen): the left thumb steers, the right thumb's pad is the throttle and the brake (owner,
   * 2026-12-31). `steerPx`: the thumb's slide, CSS px, for a full turn. `drivePx`: the slide up for full drive (the
   * speed asked is that share of the top, climbing at CLIMB's rates) and down for the full brake. `dead`: a thumb's
   * first px that ask nothing. THE TOP DETENT (pad.ts hoverLock): `lockPx` px on past full up locks the drive at full,
   * as W (or Shift) held at full for `lockS` seconds does; a slide down or S lets it go to a coast.
   */
  pads: { steerPx: 56, drivePx: 70, dead: 3, lockPx: 16, lockS: 0.6 },
  /**
   * SEAT VIEW: the horizon this far down the screen; the eye moved back and down from the model's (craft units). Back
   * 0.33 (owner, 2027-01-01: the Cyber Hornet's seat as the model): the eye sits inside the cab, behind its front hoop,
   * so the hoop's arch frames the view's top corners and the dash's brow comes into a wide screen's foot (0 was: the eye
   * in the front hoop's own plane, with nothing of the cab round it).
   */
  seat: { horizon: 1 / 3, crown: 0.62, back: 0.33, down: 0 },
} as const

/** UNDERTOW's knobs as ridden: its handling line applied (hover/handling.ts). */
export const UNDERTOW_TUNE = withHandling(UNDERTOW_BASE, HANDLING.undertow)

export type UndertowTune = typeof UNDERTOW_TUNE
