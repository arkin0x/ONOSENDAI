/**
 * terrainRoute.ts: the tutorial's blocks steps, in the middle of the first
 * run (owner, 2026-12-01: "replace planting a moon blossom with hopping out a
 * chunk and surveying and mining a few blocks, placing them, then going to
 * the WALK section"). Until then they were SURVEY AND BUILD, a route on the
 * "Where next?" card (owner, 2026-11-26); the route is gone and its ids are
 * read as that card (tutorial/script.ts RETIRED_STEPS).
 *
 * One thing per card (tutorial/script.ts TO_CHUNK to BACK_TO_COURSE), each
 * done by the real thing in the terrain store (store/useTerrain.ts `tally`,
 * bumped by survey, mine and place), and the control it teaches pulsing:
 *
 *   0. to-chunk       a hop into the dig chunk (tutorial/layout.ts digChunk,
 *                     tutorial/director.ts): never the course's own chunks;
 *   1. open-terrain   back to MAIN, which has the block tools (the lit VIEW);
 *   2. survey         a chunk surveyed, or the ground here surveyed already
 *                     (by you before, or by someone else), which the next
 *                     card then says;
 *   3. mine           BLOCKS mined;
 *   4. place-blocks   BLOCKS placed, counted on the card, with a word to pick
 *                     another block or mine more when the hand is empty;
 *   5. back-to-course one held HOP HERE back to the plot by the course
 *                     (tutorial/mainView.ts view-aim-plot), and on to WALK.
 *
 * Cards 2 to 4 need MAIN (the store calls it TERRAIN): shown with it shut (a
 * reload resumes on the card itself, `resumes`; GO or V into VIEW mid-way),
 * the run goes back to card 1, and on to the card it was on once MAIN is back.
 *
 * While the run is up, no chunk that holds the tutorial's footprint can be
 * surveyed or developed (store/useTerrain.ts guardClaims): a survey there
 * would fill the course with rock, and WALK runs into rock. Nothing here
 * mines, places or publishes: those are the player's presses, as LIVE or
 * LOCAL says, and while the card is up every block layer and move carries the
 * no-broadcast tag (lib/noBroadcast.ts, store/terrainShare.ts signedLayerTags).
 */

import { onTutorialLifecycle, registerTutorialEffect, registerTutorialWatcher, tutorialRunFor, useTutorial } from '../store/useTutorial'
import { guardClaims, hereSurveyedBy, terrainSession, useTerrain } from '../store/useTerrain'
import { parseChunkKey } from '../lib/terrain/coords'
import { CORE_BLOCK } from '../lib/gravityWell/wellRules'
import { useCyberspace } from '../store/useCyberspace'
import { exitShip, gravityChoice, setGravityChoice, shipGravityHolds, useShip } from '../store/useShip'
import { loadGravity } from '../store/walkGravity'
import { OPEN_TERRAIN, TERRAIN_BLOCKS, TO_CHUNK } from './script'
import { CROSS, MINE_KEY } from './controls'
import { saysOwnEyes, sayViewNext, whenOwnEyes } from './mainView'
import { useFollowView } from '../store/followView'
import { touchCapable } from '../terrain/TerrainDock'
import type { TutorialStep } from './types'
import { digChunk, holdsTutorial, inDigChunk } from './layout'
import { useTutorialStage } from './director'

/** How many blocks the mine and place cards ask for. */
export const BLOCKS = TERRAIN_BLOCKS

/** The mine card's line when the survey card found the ground surveyed already, in a finger's words or a mouse and keyboard's. */
export function alreadyNote(by: 'you' | 'someone', touch: boolean = touchCapable()): string {
  const who = by === 'you' ? 'You surveyed the ground here before.' : 'Someone already surveyed the ground here.'
  return `${who} ${touch ? 'Tap a block to mine it.' : `Click a block to mine it (or ${MINE_KEY}).`} Mine ${BLOCKS}.`
}

/** The place card's lines while the hand is empty. */
export function outOfBlocks(touch: boolean = touchCapable()): string {
  return touch ? 'Out of blocks: mine a few more.' : `Out of blocks: mine a few more (${MINE_KEY}).`
}
export function pickABlock(touch: boolean = touchCapable()): string {
  return touch ? 'Pick a block from the hotbar.' : 'Pick a block from the hotbar (1 to 9).'
}
export const minedNote = (n: number): string => `${n} of ${BLOCKS} mined.`
export const placedNote = (n: number): string => `${n} of ${BLOCKS} placed.`

/** Said by the block tools when a survey would cover the course (guardClaims). */
export const COURSE_CHUNK = 'The tutorial course is in this chunk. Hop to another chunk to survey.'
/** Said for a DEVELOP while the blocks cards are up: open ground has nothing to mine. */
export const SURVEY_INSTEAD = 'Hold SURVEY instead: the next cards need blocks to mine.'

/** The card to come back to once TERRAIN opens (a reload, or TERRAIN shut mid-way), by id. */
let returnTo: string | null = null
/** Who had surveyed the ground here when the survey card counted it, or null when the player surveyed it then. */
let alreadyBy: 'you' | 'someone' | null = null

/** For tests: what the steps remember. */
export function terrainRouteMemory(): { returnTo: string | null; alreadyBy: 'you' | 'someone' | null } {
  return { returnTo, alreadyBy }
}

/** Whether a step is one of the blocks cards (TutorialStep `allows`); past the basics `onMain` lets TERRAIN through without their rules. */
export function inTerrainRoute(step: TutorialStep | undefined): boolean {
  return step?.allows?.includes('terrain') ?? false
}

type Hand = { hotbar: readonly number[]; counts: Readonly<Record<number, number>>; slot: number }
/** Whether a slot holds a block PLACE sets down. Singularity cores are carried as blocks are, but PLACE opens the GRAVITY WELL card for them. */
const carries = (inv: Hand, i: number): boolean => { const id = inv.hotbar[i]; return !!id && id !== CORE_BLOCK && (inv.counts[id] ?? 0) > 0 }

/** The hotbar slot to pick: the one in hand when it holds a block, else the first that does; -1 for none. */
export function slotToPick(inv: Hand): number {
  return carries(inv, inv.slot) ? inv.slot : inv.hotbar.findIndex((_, i) => carries(inv, i))
}

/** The block in hand is one carried. */
function holding(): boolean {
  const inv = useTerrain.getState().inventory
  return carries(inv, inv.slot)
}

const tally = (): ReturnType<typeof useTerrain.getState>['tally'] => useTerrain.getState().tally

// --- what each card waits for -------------------------------------------------------------------------------

// Through your own eyes: behind you the tools rest (store/followView.ts).
registerTutorialWatcher('terrain-open', whenOwnEyes)

/**
 * A survey since the card came up, or the chunk you stand in surveyed
 * already, once TERRAIN has read what it kept (a chunk you surveyed on an
 * earlier visit) and nothing is being surveyed now.
 */
registerTutorialWatcher('terrain-survey', (onDone) => {
  // Whatever an earlier visit to this card found is stale: the player may stand somewhere else now.
  alreadyBy = null
  const before = tally().surveyed
  let fired = false
  let stopped = false
  /** A look at what TERRAIN kept, under way: one at a time, however often the timer asks. */
  let looking = false
  const fire = (by: 'you' | 'someone' | null): void => {
    if (fired || stopped) return
    fired = true
    alreadyBy = by
    onDone()
  }
  const check = (): void => {
    if (fired || stopped) return
    const t = useTerrain.getState()
    if (t.tally.surveyed > before) { fire(null); return }
    if (!t.active || t.loading || t.surveying.length > 0) return
    const s = terrainSession
    if (!s || looking) return
    looking = true
    void s.ready.then(() => {
      looking = false
      if (fired || stopped || terrainSession !== s) return
      const now = useTerrain.getState()
      if (!now.active || now.surveying.length > 0) return
      const by = hereSurveyedBy(s)
      if (by) fire(by)
    })
  }
  const off = useTerrain.subscribe(check)
  // The chunk you stand in changes as you walk, which the store does not say: looked at again now and then.
  const timer = setInterval(check, 500)
  check()
  return () => { stopped = true; off(); clearInterval(timer) }
})

/** `n` more of `what` than when the card came up. */
function countWatcher(what: 'mined' | 'placed', n: number) {
  return (onDone: () => void): (() => void) => {
    const before = tally()[what]
    let fired = false
    return useTerrain.subscribe((s) => {
      if (fired || s.tally[what] < before + n) return
      fired = true
      onDone()
    })
  }
}

registerTutorialWatcher('terrain-mine', countWatcher('mined', BLOCKS))
registerTutorialWatcher('terrain-place', countWatcher('placed', BLOCKS))

// --- what each card does while it is up ----------------------------------------------------------------------

/** The step on screen, and whether it still is. */
function stepUp(): { index: number; id: string | undefined; still: () => boolean } {
  const t = useTutorial.getState()
  const index = t.index
  return { index, id: t.script.steps[index]?.id, still: () => useTutorial.getState().active && useTutorial.getState().index === index }
}

/** The step after `id` in the script: where a card done in the moment before TERRAIN shut goes on to. */
function stepAfter(id: string): string | null {
  const steps = useTutorial.getState().script.steps
  const at = steps.findIndex((s) => s.id === id)
  return at >= 0 && at + 1 < steps.length ? steps[at + 1].id : null
}

/**
 * Whether the player is known to stand outside the dig chunk (BACK from the
 * way back, a walk out of it): the cards would dig by the course, where the
 * guard refuses a survey. Not known (no layout yet, the chain not read) is
 * not away.
 */
function awayFromDig(): boolean {
  const layout = useTutorialStage.getState().layout
  const dig = layout ? digChunk(layout) : null
  const cs = useCyberspace.getState()
  if (!layout || !dig || cs.events.length === 0) return false
  return cs.headPlane !== layout.plane || !inDigChunk(dig, cs.position)
}

/** Back to the hop out, keeping where the cards were (returnTo): it comes back there once the tools are out again. */
function hopBack(still: () => boolean): void {
  queueMicrotask(() => { if (still()) useTutorial.getState().goTo(TO_CHUNK.id) })
}

/** The first card: on to where the run was once TERRAIN opens; the hop out first when away from the dig chunk. */
registerTutorialEffect('terrain-open-step', () => {
  const { still } = stepUp()
  if (awayFromDig()) { hopBack(still); return }
  const onward = (): void => {
    if (!returnTo || !still()) return
    const to = returnTo
    returnTo = null
    queueMicrotask(() => { if (still()) useTutorial.getState().goTo(to) })
  }
  const offSay = sayViewNext()
  const offMain = whenOwnEyes(onward)
  return () => { offSay(); offMain() }
})

/**
 * Cards 2 to 4: with TERRAIN shut, back to the first card, to come back here
 * once it opens (or to the card after, when this one was already done in the
 * moment before it moved on); and each card's own line or pulse.
 */
registerTutorialEffect('terrain-step', () => {
  const { index, id, still } = stepUp()
  const t = useTutorial.getState()
  const step = t.script.steps[index]
  const back = (): void => {
    if (useTerrain.getState().active || !still() || !id) return
    const now = useTutorial.getState()
    const to = now.done && step?.wait ? stepAfter(id) ?? id : id
    // Done in the moment before, and the next card is not a blocks card: straight on, no tools to bring out first.
    if (to !== id && !inTerrainRoute(now.script.steps.find((st) => st.id === to))) {
      queueMicrotask(() => { if (still()) useTutorial.getState().goTo(to) })
      return
    }
    returnTo = to
    if (awayFromDig()) { hopBack(still); return }
    queueMicrotask(() => { if (still()) useTutorial.getState().goTo(OPEN_TERRAIN.id) })
  }
  back()
  const offs: Array<() => void> = [useTerrain.subscribe((s, prev) => { if (prev.active && !s.active) back() })]

  if (step?.wait === 'terrain-survey') {
    const say = (): void => { if (!saysOwnEyes(index)) useTutorial.getState().noteStep(index, null) }
    say()
    offs.push(useFollowView.subscribe(say))
  }

  if (step?.wait === 'terrain-mine') {
    const before = tally().mined
    const say = (): void => {
      if (saysOwnEyes(index)) return
      const n = Math.min(BLOCKS, tally().mined - before)
      useTutorial.getState().noteStep(index, n > 0 ? minedNote(n) : alreadyBy ? alreadyNote(alreadyBy) : null)
    }
    say()
    offs.push(useTerrain.subscribe((s, prev) => { if (s.tally !== prev.tally) say() }), useFollowView.subscribe(say))
  }

  if (step?.wait === 'terrain-place') {
    const before = tally().placed
    const say = (): void => {
      if (saysOwnEyes(index)) return
      const n = Math.min(BLOCKS, tally().placed - before)
      const at = slotToPick(useTerrain.getState().inventory)
      const empty = !holding()
      // How many so far, and what to do when the hand is empty: pick another kind, or mine more.
      const lines = [n > 0 ? placedNote(n) : null, empty ? (at >= 0 ? pickABlock() : outOfBlocks()) : null].filter((l): l is string => l !== null)
      useTutorial.getState().noteStep(index, lines.length ? lines.join(' ') : null)
      // The slot to pick glows while the hand is empty; the scene's own (PLACE) otherwise.
      useTutorial.getState().highlightStep(index, empty ? (at >= 0 ? `.terrain-hotbar > .terrain-slot:nth-child(${at + 1})` : CROSS) : null)
    }
    say()
    offs.push(useTerrain.subscribe((s, prev) => { if (s.tally !== prev.tally || s.inventory !== prev.inventory) say() }), useFollowView.subscribe(say))
  }

  return () => { for (const off of offs) off() }
})

// --- the cards as a whole -------------------------------------------------------------------------------------

/** A run starting or stopping forgets where the cards were, and one starting is on foot (leaveShip). */
onTutorialLifecycle({
  start: () => { returnTo = null; alreadyBy = null; leaveShip() },
  stop: () => { returnTo = null },
})

/**
 * Off the cards while the run goes on (on to the course, BACK, a restart):
 * where the cards were is forgotten. MAIN stays or goes as the next step's home
 * says (TutorialStep `home`), and ending the run leaves it as it is.
 */
useTutorial.subscribe((s, prev) => {
  const was = prev.active ? prev.script.steps[prev.index] : undefined
  const now = s.active ? s.script.steps[s.index] : undefined
  if (was === now) return
  // The hop out, sent to from a card (awayFromDig), keeps where the cards were.
  if (!inTerrainRoute(now) && !(now?.id === TO_CHUNK.id && inTerrainRoute(was))) { returnTo = null; alreadyBy = null }
  holdGravity(holdsGravity(now))
})

/** Whether gravity is held off while `step` is up: the blocks cards, and any step that says so (TutorialStep `holdsGravity`). */
export function holdsGravity(step: TutorialStep | undefined): boolean {
  return inTerrainRoute(step) || step?.holdsGravity === true
}

/**
 * Gravity off on the cards, without touching the device's choice: the dig
 * chunk has no ground until it is surveyed, so WALK there would fall (and
 * switch gravity off with a toast, or fall for good in Hard Mode). Off the
 * cards, it is the device's choice again (store/walkGravity.ts), which the
 * player may have changed meanwhile. A step flagged `holdsGravity` holds it
 * the same (holdsGravity): the tour on MAIN walks from the first card, with
 * no ground until the course. From one holding step to the next it stays held.
 * In a ship, which holds gravity off itself, it is what getting out gives back (store/useShip.ts setGravityChoice).
 */
let gravityHeld = false
// Held, gravity never comes back by itself on getting out of a ship beside a gravity well (store/useShip.ts exitShip).
shipGravityHolds.held = () => gravityHeld
function holdGravity(on: boolean): void {
  if (on && !gravityHeld && gravityChoice()) {
    gravityHeld = true
    setGravityChoice(false)
  } else if (!on && gravityHeld) {
    gravityHeld = false
    if (!gravityChoice() && loadGravity()) setGravityChoice(true)
  }
}

/**
 * A run starts on foot, a RESTART or a RESUME pressed in flight too: out, as the ship's slot tapped takes you
 * (store/useShip.ts exitShip). The run before's card is still the one up here, so gravity is held as you get out and
 * the first card, up once this press is over, holds it or gives it back: let go of in between, high up, it would
 * switch itself off for good.
 */
function leaveShip(): void {
  if (!useShip.getState().seated) return
  // Held already, but switched on in the seat since: held anew.
  if (gravityChoice()) gravityHeld = false
  holdGravity(true)
  exitShip()
  queueMicrotask(() => {
    const t = useTutorial.getState()
    holdGravity(t.active && holdsGravity(t.script.steps[t.index]))
  })
}

/**
 * No survey or develop of a chunk that holds the tutorial's footprint while
 * the run is up for the identity on screen: rock there would bury the course
 * and wall the run in. Anywhere else is the player's.
 */
guardClaims((key, choice) => {
  if (!tutorialRunFor()) return null
  if (choice === 'develop' && inTerrainRoute(useTutorial.getState().script.steps[useTutorial.getState().index])) return SURVEY_INSTEAD
  const layout = useTutorialStage.getState().layout
  const c = parseChunkKey(key)
  if (!layout || !c || c.plane !== layout.plane) return null
  return holdsTutorial(layout.frame, c) ? COURSE_CHUNK : null
})
