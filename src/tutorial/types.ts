/**
 * types.ts: the shape of the first-arrival tutorial's script
 * (src/tutorial/script.ts; first-arrival tutorial design, 2026-11-10).
 *
 * The tutorial reuses the /demo tour's machinery (demo/types.ts DemoScene,
 * store/useDemo.ts applyScene, watchAction, aimCursor) and keeps the script
 * as data in the same way, so the wording can change without touching the
 * engine (store/useTutorial.ts) or the coach (hud/TutorialCoach.tsx). What
 * differs from /demo: the player's own moves publish as the publishing
 * switch says (a new identity is LIVE), the step is kept per player pubkey,
 * and the steps wait on things the tutorial itself stages (a region entered,
 * a chest opened, an item taken).
 */

import type { DemoAction, DemoScene, DemoStep } from '../demo/types'

/**
 * Something the player does that a step waits for. A /demo action
 * (demo/types.ts DemoAction) is watched by the /demo engine's own watcher;
 * any other name is a tutorial watcher (store/useTutorial.ts
 * TUTORIAL_WATCHERS), registered by the part of the tutorial that stages it.
 * Not the tour's 'spawn', which is about the tour's own key and counts at
 * once anywhere else.
 */
export type TutorialWait = Exclude<DemoAction, 'spawn'> | TutorialAction

/**
 * The tutorial's own waits, one per staged thing (tutorial/director.ts):
 * the treasure chest found, opened by hand, and something in it taken; the
 * dig chunk reached, and the plot by the course; the hop target over the
 * course's start reached, gravity on in WALK, the finish chest found and
 * something in it taken; the workshop opened and closed again.
 */
export type TutorialAction = 'see-chest' | 'open-chest' | 'take' | 'at-chunk' | 'at-target' | 'gravity' | 'see-finish' | 'take-finish' | 'workshop' | 'at-plot' | 'agent-copy' | 'spectate-friend' | 'placed' | EarthRouteAction | TerrainRouteAction | MainViewAction

/**
 * The waits of the tour on MAIN and VIEW (tutorial/mainView.ts; plan
 * tour-main-view 2.3): in MAIN at your own head, in VIEW (SCAN, VIEW's visor,
 * counts), the dig chunk saved (store/starredChunks.ts), SCAN's visor on.
 * Each counts at once when it is true already as the step comes up.
 */
export type MainViewAction = 'main' | 'view' | 'saved-chunk' | 'scan-on'

/**
 * Where a step stands the player as it comes up (TutorialStep `home`):
 * 'main' is MAIN at your head (a VIEW opened from MAIN goes back to it);
 * 'view' is VIEW at your avatar (from MAIN as its VIEW button opens it, so
 * VIEW again goes back).
 */
export type TutorialHome = 'main' | 'view'

/**
 * The blocks steps' waits (tutorial/terrainRoute.ts): TERRAIN open, the
 * ground surveyed (or found surveyed already), blocks mined, blocks placed.
 */
export type TerrainRouteAction = 'terrain-open' | 'terrain-survey' | 'terrain-mine' | 'terrain-place'

/**
 * The Earth route's waits (tutorial/earthRoute.ts): a stop picked as the
 * ride's destination, boarded, a ride started, and that ride over (arrived,
 * cancelled or failed).
 */
export type EarthRouteAction = 'pick-stop' | 'board' | 'ride' | 'ride-over'

export interface TutorialStep {
  /** Unique across the script; also what a player's saved progress names. */
  id: string
  title: string
  /** One or two short lines (T2): the coach is the one place prose is shown. */
  caption: string
  /** Shown instead of `caption` once the step's `wait` has happened. */
  captionDone?: string
  /**
   * `caption` and `hint` for a screen fingers can reach (terrain/TerrainDock.tsx touchCapable, the rule that puts the
   * thumb buttons on screen): the buttons, and no keys. `caption` and `hint` are the mouse and keyboard's. Left out,
   * both read the same words.
   */
  captionFinger?: string
  hintFinger?: string
  /**
   * A centered card instead of the top panel, with one button (`go`): the
   * welcome. The card has no SKIP of its own beyond SKIP TUTORIAL, so a
   * modal step never has a `wait` or a `gate` (tested on the script).
   */
  modal?: boolean
  /** The modal card's button. */
  go?: string
  /**
   * Top-left chips this step still needs, by name (tutorial feedback
   * 2026-11-11, item 3): the tutorial hides them all while it runs, and a step
   * names the few it teaches with. 'nearby' is the NEARBY chip (opening a
   * chest, the way to the Nearby list); 'chain' is the chain chip (spectating a friend's history).
   */
  keepChips?: Array<'nearby' | 'chain'>
  /**
   * Who says the caption, by pubkey: their profile picture stands to the left
   * of it, from the profile cache (hud/ProfileBadge ProfilePic), with the
   * colour-and-initial face until it loads. Nothing waits on it.
   */
  speaker?: string
  /** A picture under the caption (T2: one or two lines plus a picture), by its path under public/. */
  image?: { src: string; alt: string }
  /** A longer explanation behind an EXPLAIN pill (T2); never shown unasked. */
  explain?: string
  /** What the scene should show as the step comes up; omitted leaves it as it is. */
  scene?: DemoScene
  wait?: TutorialWait
  /**
   * A second wait, after `wait`: the step counts as done when `wait` happens
   * (a route's last step checks its route off then), but goes on by itself
   * only once this one has happened too. The Earth route's RIDE (owner,
   * 2026-11-14): done when the ride starts, and the choices come back only
   * when it arrives at the stop or stops short, never over the ride itself.
   */
  advanceOn?: TutorialWait
  /**
   * Done, but never on by itself: the step stays with its ✓ and FINISH (or
   * NEXT) until the player taps it. The AI step (owner, 2026-11-23: "give
   * you the Finish button once you've pressed the copy button").
   */
  stay?: boolean
  /**
   * Picked up on this step itself after a reload (RESUME, a reload mid-run),
   * not at its route's first step: the blocks steps, where what was done
   * (mined, placed) stays done (tutorial/terrainRoute.ts).
   */
  resumes?: boolean
  /**
   * SKIP on this step, while its wait is still to do, goes to the step with
   * this id, passing the ones between: the hop to the dig chunk, whose blocks
   * cards make no sense anywhere else, and the block tools, which every later
   * blocks card needs (tutorial/script.ts TO_CHUNK, OPEN_TERRAIN).
   */
  skipTo?: string
  /**
   * A blocks card (tutorial/terrainRoute.ts inTerrainRoute): MAIN's block tools are what it teaches, gravity is held
   * off, and DEVELOP is refused. It also let TERRAIN through the retired teaching list (store/modeOrder.ts
   * useTeachingList).
   */
  allows?: Array<'terrain'>
  /**
   * Past the basics (the choices, every route, the last word; owner, 2026-12-08). Read only by the retired teaching
   * list (store/modeOrder.ts terrainTaught), which let MAIN through on these; every step has MAIN now.
   */
  onMain?: true
  /** The one-line instruction shown while waiting. */
  hint?: string
  /** NEXT stays off until the `wait` has happened; otherwise NEXT reads SKIP while waiting. */
  gate?: boolean
  /** As the /demo step's: where to put the cursor on entering the step. */
  aim?: DemoStep['aim']
  /**
   * The step needs WALK: shown while not walking (a reload, which never
   * keeps WALK; leaving WALK mid-run), the tutorial goes back to the
   * step with this id instead. Passed by SKIP on that step, the steps that
   * need WALK are passed over too.
   */
  needsWalk?: string
  /**
   * The step needs MAIN, at your own head (tutorial/mainView.ts inMain): shown
   * anywhere else (a reload, VIEW, a look, leaving MAIN mid-step), the
   * tutorial goes back to the step with this id instead. Passed by SKIP on that
   * step, the steps that need MAIN are passed over too. `needsWalk`'s twin for
   * the tour on MAIN and VIEW.
   */
  needsMain?: string
  /**
   * Where the step stands the player as it comes up, in place of its scene's
   * target (which is then read as 'keep'; its highlight, zoom and layers
   * still apply): MAIN at your head or VIEW at your avatar (TutorialHome).
   * Omitted, the scene's target says, as before.
   */
  home?: TutorialHome
  /**
   * Gravity held off while the step is up, without touching the device's
   * choice (tutorial/terrainRoute.ts holdGravity, which the blocks cards
   * hold already): a newcomer walks at the spawn and the dig chunk, where
   * there is no ground, until the GRAVITY card.
   */
  holdsGravity?: boolean
  /**
   * Done on foot, with what a ship hides or uses for itself (the tools, the way back to MAIN, GRAVITY, JUMP): while the
   * player sits at a ship's controls its slot glows in place of the step's own, and the hint is not shown
   * (coordinator, 2026-12-23; hud/TutorialCoach.tsx).
   */
  onFoot?: true
  /** A registered effect run as the step comes up (store/useTutorial.ts registerTutorialEffect). */
  effect?: string
  /**
   * A registered effect run on this step's NEXT only, never on BACK or a
   * choice (store/useTutorial.ts next): the ITEMS step closes the menu it
   * opened, so on a phone the course is not behind it (feedback 2026-11-12,
   * item 15).
   */
  onNext?: string
  /**
   * A panel of its own under the caption, by name, for a step whose words
   * depend on the player (hud/TutorialCoach.tsx draws it): the Straylight
   * route's identity step says what to do for the signer the player is on
   * (hud/StraylightIdentity.tsx); the Earth route's pick and BOARD steps
   * list the short trips from where the player stands (hud/EarthTrips.tsx).
   */
  panel?: 'straylight-identity' | 'earth-trips'
  /** A button in the coach that runs a registered effect when tapped (OPEN WORKSHOP); nothing runs untapped. */
  action?: { label: string; effect: string }
  /**
   * Reached only by a choice (`choices` on the step before it): NEXT on the
   * way through the script passes over it, and its own NEXT is FINISH.
   */
  branch?: boolean
  /**
   * On a branch step: the next step of the same route, by id. A route can be
   * several steps long (the Earth route, owner 2026-11-13: one thing per
   * panel); NEXT goes on to this one, BACK comes back, and only the route's
   * last step (no `then`) has FINISH, which returns to the choices with the
   * route checked off.
   */
  then?: string
  /**
   * A modal step's choices, one button each, above its own button (which
   * ends the run). A choice runs what was registered for it, if anything
   * (store/useTutorial.ts registerTutorialChoice), then goes to its `step` or
   * ends the run; one that names `when` is shown only once something
   * registered it (the dungeon: tutorial/dungeon.ts, with games on).
   */
  choices?: TutorialChoice[]
}

export interface TutorialChoice {
  id: string
  label: string
  /** One short line under the button. */
  about: string
  /** The branch step it goes to. */
  step?: string
  /** Shown only when a choice by this name is registered. */
  when?: string
  /** Shown only while no choice by this name is registered (the ride on a browser that can ride: tutorial/earthRoute.ts). */
  unless?: string
}

export interface TutorialScript {
  steps: TutorialStep[]
}
