/**
 * useTutorial.ts: the first-arrival tutorial's engine (first-arrival
 * tutorial design, 2026-11-10; T1, T3).
 *
 * The script (src/tutorial/script.ts) is data; this walks it, with the /demo
 * tour's own pieces (store/useDemo.ts applyScene, watchAction, aimCursor).
 * A first arrival starts LIVE (owner, 2026-11-14), so Cyberspace TV and the
 * numbers that say whether new players stay can see them: while a run is
 * going and its card is up, every public event the player signs carries the
 * no-broadcast tag (spec §8.13, lib/noBroadcast.ts), and TV skips it. The tag
 * pauses while the card is folded (owner, 2026-11-14) and stops with the run
 * (a finish, a skip, a pause, another identity); events already signed keep
 * it. Until 2026-11-14 a first arrival started LOCAL (feedback
 * 2026-11-11, item 15), so the tutorial's moves would not crowd TV; the tag
 * does that now. The publishing switch is never touched here: a first
 * arrival has the device's (LIVE unless someone turned it off), and a resume
 * or a RESTART leaves it where the player left it. It is gated by a
 * device switch, on by default since 2026-11-13
 * (tutorial/gate.ts), shown only to a brand-new identity on arrival
 * (isNewArrival) on an address that asked for no arrival mode (a ?mode= link
 * gets its mode instead: tutorialStarts), kept per player pubkey so a reload
 * resumes, started again by RESTART TUTORIAL in the menu's Tutorial panel or
 * START on the tutorial toast (tutorial/toast.ts), and picked up where it was
 * by RESUME TUTORIAL in that panel (resumeTutorial).
 *
 * The /tutorial address (owner, 2026-11-13) asks for a run on its load: a
 * brand-new identity gets the first arrival as above, and anyone else the
 * tutorial from the first step, laid out where they stand now, as RESTART
 * lays it out (watchFirstArrival). A first arrival is laid out at the spawn;
 * a RESTART at where the player stands, kept with the progress (the anchor)
 * so a reload stages the same place.
 *
 * A step that waits counts as done when its action happens, and the tutorial
 * goes on by itself a moment later (ADVANCE_MS): less reading, more doing.
 * NEXT is there on every step and reads SKIP while a step waits; SKIP
 * TUTORIAL (the coach's X) ends it for this player.
 */

import { create } from 'zustand'
import { RETIRED_STEPS, TUTORIAL_SCRIPT } from '../tutorial/script'
import type { TutorialHome, TutorialScript, TutorialStep, TutorialWait } from '../tutorial/types'
import type { DemoAction } from '../demo/types'
import { applyTutorialRoute, arrivalModeAsked, isTutorialPath, landedPath, readProgress, takeTutorialAsk, tutorialAsked, tutorialOn, writeProgress, type TutorialAnchor, type TutorialProgress } from '../tutorial/gate'
import { aimCursor, applyScene, useDemo, watchAction } from './useDemo'
import { appMinted, chosenNewKey, keyMintedOnLoad, savedChainLoaded, useCyberspace, whyNoMove } from './useCyberspace'
import { isTvPath, useTv } from './useTv'
import { setMenuOpen } from '../hooks/useMenuOpen'
import { holdBroadcastWhile } from '../lib/noBroadcast'

/** How long a done step stays on screen, its ✓ showing, before the next comes up. */
export const ADVANCE_MS = 900

/**
 * A watcher for one of the tutorial's own waits (tutorial/types.ts
 * TutorialAction): calls `onDone` once when the player has done it, and
 * returns what stops it. Each part of the tutorial registers its own
 * (registerTutorialWatcher), next to what it stages.
 */
export type TutorialWatcher = (onDone: () => void) => () => void

const TUTORIAL_WATCHERS = new Map<string, TutorialWatcher>()

export function registerTutorialWatcher(name: string, watcher: TutorialWatcher): void {
  TUTORIAL_WATCHERS.set(name, watcher)
}

/**
 * Something a step does as it comes up, beyond its scene (TutorialStep
 * `effect`): lining the cursor up on a staged place, say. Registered by name
 * next to what it is about (registerTutorialEffect); returns what undoes it.
 */
export type TutorialEffect = () => (() => void) | void

const TUTORIAL_EFFECTS = new Map<string, TutorialEffect>()

export function registerTutorialEffect(name: string, effect: TutorialEffect): void {
  TUTORIAL_EFFECTS.set(name, effect)
}

/**
 * Where a step stands the player (TutorialStep `home`): MAIN at your head, or
 * VIEW at your avatar. Registered by tutorial/mainView.ts, which knows the
 * mode stores; this engine imports none of them, since they read it.
 */
const TUTORIAL_HOMES = new Map<TutorialHome, () => void>()

export function registerTutorialHome(home: TutorialHome, stand: () => void): void {
  TUTORIAL_HOMES.set(home, stand)
}

/**
 * MAIN as the engine reads it for a step that needs it (TutorialStep
 * `needsMain`): whether the player stands in MAIN at their own head now, and
 * a subscription that calls back whenever that may have changed. Set by
 * tutorial/mainView.ts, for the same reason as the homes; unset, nobody is
 * ever in MAIN.
 */
export interface TutorialMainSense {
  inMain: () => boolean
  subscribe: (onChange: () => void) => () => void
}

let mainSense: TutorialMainSense | null = null

export function senseTutorialMain(sense: TutorialMainSense | null): void {
  mainSense = sense
}

/** Whether the player stands in MAIN at their own head, as the registered sense says. */
function inMainNow(): boolean {
  return mainSense?.inMain() ?? false
}

/** Run a registered effect once, for a coach button (TutorialStep `action`); what it returns to undo is not kept. */
export function runTutorialEffect(name: string): void {
  try { TUTORIAL_EFFECTS.get(name)?.() } catch (err) { console.warn('[tutorial] action failed:', err) }
}

/**
 * What a choice does that a step cannot (TutorialChoice `when`): the dungeon
 * enters a game (Track C, the Games DECK). Unregistered, the choice is not
 * offered; registering it later shows it at once (the coach redraws).
 *
 * The seam for Track C: `registerTutorialChoice('dungeon', { run })` from
 * any module, at any time (tutorial/dungeon.ts does). `run` is the player's
 * own choice and may return a promise (publishing enter-virtual is async).
 * It runs while the card is still up, and a second tap meanwhile does
 * nothing. Words it returns are a refusal: they are shown on the card
 * (`choiceNote`) and the card stays, so the player can choose again or take
 * DONE. Nothing returned means it went: a choice with a `step` goes to that
 * step, so a coach step can follow the player into the game, and one without
 * ends the tutorial as finished. A `run` that throws or rejects is logged and
 * said on the card in plain words (CHOICE_FAILED_MESSAGE).
 */
export type TutorialChoiceResult = void | string | null
export interface TutorialChoiceRun { run: () => TutorialChoiceResult | Promise<TutorialChoiceResult> }
const TUTORIAL_CHOICES = new Map<string, TutorialChoiceRun>()
/** On the card when a choice's run threw: the error itself goes to the console. */
export const CHOICE_FAILED_MESSAGE = 'That did not work. Try again.'
/** Which run of a choice may still settle: anything that moves the tutorial on makes an older one stale. */
let choiceToken = 0

export function registerTutorialChoice(name: string, choice: TutorialChoiceRun): void {
  TUTORIAL_CHOICES.set(name, choice)
  useTutorial.setState((s) => ({ choicesVersion: s.choicesVersion + 1 }))
}

/** Whether a choice is offered: no `when`, or one registered under it; and no `unless`, or none registered under that. */
export function choiceOffered(c: { when?: string; unless?: string }): boolean {
  return (!c.when || TUTORIAL_CHOICES.has(c.when)) && (!c.unless || !TUTORIAL_CHOICES.has(c.unless))
}

/**
 * The step ids of the route a choice starts at `first`, in order: that step,
 * then each branch step's `then` (TutorialStep), stopping at a step that is
 * not a branch, an id the script lacks, or a step already passed.
 */
export function routeOf(steps: readonly TutorialStep[], first: string): string[] {
  const out: string[] = []
  let id: string | undefined = first
  while (id !== undefined && !out.includes(id)) {
    const step = steps.find((st) => st.id === id)
    if (!step) break
    out.push(id)
    if (!step.branch) break
    id = step.then
  }
  return out
}

/**
 * The first step of the route `id` is on (the branch step whose `then` chain
 * reaches it), or `id` itself when it is a route's first or no branch step.
 */
export function routeHead(steps: readonly TutorialStep[], id: string): string {
  const seen = new Set<string>([id])
  let at = id
  for (;;) {
    const before = steps.find((st) => st.branch === true && st.then === at)
    if (!before || seen.has(before.id)) return at
    seen.add(before.id)
    at = before.id
  }
}

/** Watch for a step's wait: a tutorial watcher when one is registered under its name, else the /demo engine's. */
function watchWait(wait: TutorialWait, onDone: () => void): () => void {
  const own = TUTORIAL_WATCHERS.get(wait)
  return own ? own(onDone) : watchAction(wait as DemoAction, onDone)
}

/**
 * What runs as the tutorial comes up for a player (a start, a resume or a
 * restart) and as it goes away: the stager seals the guide's things here
 * (lib/tutorial/stage.ts). `restart` is true for RESTART TUTORIAL.
 */
export interface TutorialLifecycle {
  start?: (pubkey: string, restart: boolean) => void
  /**
   * The run went away. `how` is why: 'finished' keeps what it staged on
   * screen, local only (feedback item 9); 'skipped' and 'pause' take it away.
   */
  stop?: (how: 'finished' | 'skipped' | 'pause') => void
  /** A load for a player who FINISHed: what the run kept is put back on screen, local only (feedback item 9). */
  restore?: (pubkey: string) => void
}
const lifecycles: TutorialLifecycle[] = []
export function onTutorialLifecycle(l: TutorialLifecycle): () => void {
  lifecycles.push(l)
  return () => { const i = lifecycles.indexOf(l); if (i >= 0) lifecycles.splice(i, 1) }
}

/**
 * Whether the identity on screen is brand new (T3): a key this app made on
 * this device (not an imported nsec, an extension or a bunker) with no chain,
 * and either made on this page load or checked with the relays and found to
 * have none (lib/chainHold.ts selfCheck). The /demo tour's own test
 * (useDemo tourKeyAtStart) plus the relays' answer for a key made earlier.
 */
export function isNewArrival(): boolean {
  const cs = useCyberspace.getState()
  if (cs.signerKind !== 'local' || cs.events.length > 0) return false
  const pubkey = cs.identity.pubkey
  // A key made with USE NEW KEY is a returning player's, never a first arrival (review of #716).
  if (chosenNewKey(pubkey)) return false
  if (keyMintedOnLoad() === pubkey) return true
  return appMinted(pubkey) === true && cs.selfCheck.pubkey === pubkey && cs.selfCheck.status === 'none'
}

/**
 * Whether the identity on screen can be judged yet: made on this load, a
 * chain in hand, or a relay check that said "found" or "none". A check that
 * could not say (offline, unreachable) is asked again by the self-sync, and
 * the tutorial waits for that answer rather than deciding on none.
 */
export function identitySettled(): boolean {
  const cs = useCyberspace.getState()
  const pubkey = cs.identity.pubkey
  if (keyMintedOnLoad() === pubkey || cs.events.length > 0) return true
  return cs.selfCheck.pubkey === pubkey && (cs.selfCheck.status === 'none' || cs.selfCheck.status === 'found')
}

/**
 * Whether the page landed on the bare app or on /tutorial, not /demo, /tv,
 * /C/, /workshop or any other route (tutorial/gate.ts noteLanding).
 */
function plainAddress(): boolean {
  const at = landedPath()
  return at === '/' || isTutorialPath(at)
}

/** Why the tutorial cannot start now: the /demo tour or Cyberspace TV is on. */
function blocked(): boolean {
  return useDemo.getState().active || useTv.getState().on
}

/**
 * Why a run cannot be laid out where the player stands now (a RESTART, or
 * /tutorial for a returning player): they are riding the hyperspace line
 * (boarded on this page, until the ride lands), or their chain cannot move
 * from here (useCyberspace whyNoMove: inside a game, where every move belongs
 * to the game; a broken or stopped chain, which needs a respawn; this version
 * blocked from moving), so the box step's move could never be made. Not part
 * of `blocked`: a run already going (the dungeon's coach step follows the
 * player into the game) resumes there.
 */
export function cannotStageHere(): boolean {
  const cs = useCyberspace.getState()
  return cs.transit !== null || whyNoMove(cs.actions()) !== null
}

/**
 * Whether where a returning player stands is still to be confirmed: the relay
 * check of their chain has not answered, or a choice between two versions of
 * it waits. A saved chain settles the identity at once (identitySettled), but
 * the relays may hold a newer head (another device), and a run laid out at
 * the old one would be out of reach once that head is adopted.
 */
export function headUnsettled(pubkey: string): boolean {
  const cs = useCyberspace.getState()
  return cs.selfCheck.pubkey !== pubkey || cs.selfCheck.status === 'checking' || cs.chainConflict !== null
}

/** Where the player stands now, their chain's head, in its plane: a RESTART's anchor. */
function hereAnchor(): TutorialAnchor {
  const cs = useCyberspace.getState()
  return { x: cs.position.x, y: cs.position.y, z: cs.position.z, plane: cs.headPlane }
}

interface TutorialState {
  active: boolean
  /** The player this run belongs to. */
  pubkey: string | null
  /**
   * Where this run is laid out (tutorial/layout.ts), or null for the spawn: a
   * RESTART's (and /tutorial's, for a returning player) is where they stood
   * when it started. Kept with the progress, so a reload stages the same place.
   */
  anchor: TutorialAnchor | null
  /** The step on screen, an index into the script. */
  index: number
  /** Whether the current step's `wait` has happened (true for a step with none). */
  done: boolean
  /** Folded to a one-line bar. */
  minimized: boolean
  /** The EXPLAIN pill is open. */
  explaining: boolean
  /** Bumped whenever a choice is registered, so the coach shows it. */
  choicesVersion: number
  /** The route choices done this run, checked off on the choices card (feedback item 10). */
  doneChoices: string[]
  /**
   * This run is a finished one picked up again (the dungeon's EXIT GAME, or
   * RESUME TUTORIAL): it stays finished whatever happens now, so a close, a
   * pause or a reload never turns it skipped or unfinished, and what the first
   * FINISH kept stays on screen (review of the fall-out PR).
   */
  finishedBefore: boolean
  /** The choice whose run is under way (its card waits), or null. */
  choosing: string | null
  /** Why the last choice did not go, in plain words, on the card until the next choice or step. */
  choiceNote: string | null
  /** A sentence about the step on screen (why its button did nothing), shown in place of its hint; cleared on every step change. */
  stepNote: string | null
  /** Set the step note, only while the step at `index` is still the one on screen. */
  noteStep: (index: number, note: string | null) => void
  /**
   * What the step on screen points at instead of its scene's `highlight`, a
   * CSS selector, or null for the scene's own; cleared on every step change.
   * The course step points at NUDGE and its arrows, then at HOP HERE once the
   * cursor is on its target (tutorial/director.ts to-course; owner, 2026-11-13).
   */
  stepHighlight: string | null
  /** Set the step highlight, only while the step at `index` is still the one on screen. */
  highlightStep: (index: number, selector: string | null) => void
  script: TutorialScript
  /**
   * Start (or resume) for the identity on screen; `at` names a step and
   * resumes where the run was laid out, `restart` begins again from the first
   * laid out where the player stands now. Neither is a first arrival: at the
   * spawn, the publishing switch as it is (LIVE by default).
   */
  start: (opts?: { at?: string; restart?: boolean }) => void
  /** NEXT (or SKIP on a step still waiting); on the last step, FINISH. */
  next: () => void
  /** BACK: the step before, skipping the branch steps (feedback item 8). */
  back: () => void
  /** A choice on a modal step (TutorialChoice): its registered run first, if any, then its branch step or the end. */
  choose: (choiceId: string) => void
  /**
   * Straight to the step `id` of the run going, as a step's own part says
   * (the blocks steps back to their first while TERRAIN is shut, and on
   * to where it was once it opens: tutorial/terrainRoute.ts). Nothing is
   * checked off on the way.
   */
  goTo: (id: string) => void
  /**
   * End the run for this player, kept as finished or skipped; `declined` keeps a skip as a no to the tutorial
   * (tutorial/gate.ts tutorialDeclined: a first arrival's ✕ on the welcome, tutorial/decline.ts).
   */
  end: (how: 'finished' | 'skipped', opts?: { declined?: boolean }) => void
  /** Put it away without ending it (another identity, the /demo tour): the next load resumes. */
  pause: () => void
  setMinimized: (minimized: boolean) => void
  setExplaining: (explaining: boolean) => void
}

/** What undoes the current step's watchers. */
let stepCleanups: Array<() => void> = []
let advanceTimer: ReturnType<typeof setTimeout> | null = null

function cleanupStep(): void {
  choiceToken++
  if (advanceTimer !== null) { clearTimeout(advanceTimer); advanceTimer = null }
  for (const c of stepCleanups.splice(0)) { try { c() } catch { /* already gone */ } }
}

export const useTutorial = create<TutorialState>((set, get) => {
  // `viaBack`: come to by BACK. A step already done then shows its ✓ and waits
  // for NEXT, rather than moving on by itself again (feedback item 8).
  const enter = (index: number, from?: number, viaBack = false): void => {
    cleanupStep()
    const steps = get().script.steps
    const step: TutorialStep | undefined = steps[index]
    const pubkey = get().pubkey
    if (!step || !pubkey) return
    // A step that needs WALK, come to without walking: back to the step that
    // asks for WALK, unless that is the one just SKIPped, in which case past
    // everything that needs it.
    if (step.needsWalk && !useCyberspace.getState().walking) {
      const back = steps.findIndex((s) => s.id === step.needsWalk)
      if (back >= 0 && from !== back) { enter(back); return }
      let past = index
      while (past < steps.length && (steps[past].needsWalk || steps[past].branch)) past++
      if (past < steps.length) { enter(past); return }
      get().end('skipped')
      return
    }
    // A step that needs MAIN, come to anywhere else: the same, with the step
    // that asks for MAIN (the tour on MAIN and VIEW: plan 2.3).
    if (step.needsMain && !inMainNow()) {
      const back = steps.findIndex((s) => s.id === step.needsMain)
      if (back >= 0 && from !== back) { enter(back); return }
      let past = index
      while (past < steps.length && (steps[past].needsMain || steps[past].branch)) past++
      if (past < steps.length) { enter(past); return }
      get().end('skipped')
      return
    }
    set({ index, done: !step.wait, explaining: false, choosing: null, choiceNote: null, stepNote: null, stepHighlight: null })
    writeProgress(pubkey, progress(step.id))
    // A step that waits for WALK or MAIN, or needs MAIN, keeps the walk its scene would otherwise end (MAIN walks).
    const keepsWalk = step.wait === 'walk' || step.wait === 'main' || step.needsMain !== undefined
    // A step with a home stands the player there itself: its scene's target is read as 'keep'.
    if (step.scene) applyScene(step.home ? { ...step.scene, target: 'keep' } : step.scene, keepsWalk, (c) => { stepCleanups.push(c) })
    const home = step.home ? TUTORIAL_HOMES.get(step.home) : undefined
    if (home) {
      try { home() } catch (err) { console.warn('[tutorial] step home failed:', err) }
    }
    // Leaving WALK while such a step is up goes back to the step that asks for it.
    if (step.needsWalk) {
      stepCleanups.push(useCyberspace.subscribe((s, prev) => {
        if (prev.walking && !s.walking && get().active && get().index === index) {
          const back = get().script.steps.findIndex((st) => st.id === step.needsWalk)
          if (back >= 0) queueMicrotask(() => { if (get().active && get().index === index) enter(back) })
        }
      }))
    }
    // Leaving MAIN while a step that needs it is up goes back to the step that asks for it.
    const sense = mainSense
    if (step.needsMain && sense) {
      let was = sense.inMain()
      stepCleanups.push(sense.subscribe(() => {
        const now = sense.inMain()
        const left = was && !now
        was = now
        if (!left || !get().active || get().index !== index) return
        const back = get().script.steps.findIndex((st) => st.id === step.needsMain)
        // Looked at again a moment later: a pass through another state on the way back into MAIN is not leaving it.
        if (back >= 0) queueMicrotask(() => { if (get().active && get().index === index && !sense.inMain()) enter(back) })
      }))
    }
    if (step.wait) {
      /** On by itself, a moment after the ✓ (or after `advanceOn`): the next thing to do comes up. */
      const advance = (): void => {
        if (advanceTimer !== null) return
        advanceTimer = setTimeout(() => { advanceTimer = null; if (get().active && get().index === index) get().next() }, ADVANCE_MS)
      }
      stepCleanups.push(watchWait(step.wait, () => {
        // Once: a watcher that calls twice must not start a second timer.
        if (get().index !== index || !get().active || get().done) return
        set({ done: true })
        // A route's last step done is its route done, checked off now and
        // kept, even while the step stays up (advanceOn) or a reload comes first.
        if (checkOff(step)) writeProgress(pubkey, progress(step.id))
        if (viaBack || step.stay) return
        // Done, but on only once its second wait has happened too: the Earth
        // route's RIDE waits for the ride to arrive, or to stop short.
        if (step.advanceOn) {
          stepCleanups.push(watchWait(step.advanceOn, () => { if (get().index === index && get().active) advance() }))
          return
        }
        advance()
      }))
    }
    if (step.aim && !get().done) aimCursor(step.aim)
    const effect = step.effect ? TUTORIAL_EFFECTS.get(step.effect) : undefined
    if (effect) {
      try { const undo = effect(); if (undo) stepCleanups.push(undo) } catch (err) { console.warn('[tutorial] step effect failed:', err) }
    }
  }

  /**
   * Check off the route whose last step `step` is (a branch step with no
   * `then`), once; true when it was not checked off before.
   */
  const checkOff = (step: TutorialStep): boolean => {
    if (!step.branch || step.then) return false
    const s = get()
    const ci = s.script.steps.findIndex((st) => st.choices)
    const choice = ci >= 0 ? s.script.steps[ci].choices?.find((c) => c.step !== undefined && routeOf(s.script.steps, c.step).includes(step.id)) : undefined
    if (!choice || s.doneChoices.includes(choice.id)) return false
    set({ doneChoices: [...s.doneChoices, choice.id] })
    return true
  }

  /** What is kept for a step: its id, the routes checked off so far (feedback item 10), and where the run is laid out. */
  const progress = (step: string, ended?: 'finished' | 'skipped', declined = false): TutorialProgress => {
    const { doneChoices: choices, anchor, finishedBefore } = get()
    const kept = finishedBefore ? 'finished' : ended
    return { step, ...(kept ? { ended: kept } : {}), ...(kept === 'skipped' && declined ? { declined: true as const } : {}), ...(choices.length ? { choices } : {}), ...(anchor ? { anchor } : {}) }
  }

  const stop = (how: 'finished' | 'skipped' | 'pause'): void => {
    cleanupStep()
    for (const l of lifecycles) { try { l.stop?.(how) } catch (err) { console.warn('[tutorial] stop failed:', err) } }
  }

  return {
    active: false,
    pubkey: null,
    anchor: null,
    index: 0,
    done: true,
    minimized: false,
    explaining: false,
    choicesVersion: 0,
    doneChoices: [],
    finishedBefore: false,
    choosing: null,
    choiceNote: null,
    stepNote: null,
    noteStep: (index, note) => { if (get().active && get().index === index && get().stepNote !== note) set({ stepNote: note }) },
    stepHighlight: null,
    highlightStep: (index, selector) => { if (get().active && get().index === index && get().stepHighlight !== selector) set({ stepHighlight: selector }) },
    script: TUTORIAL_SCRIPT,

    start: (opts = {}) => {
      // Never over the tour or TV, which would put it away again at once.
      if (blocked()) return
      // A RESTART is laid out where the player stands: never on the line or inside a game.
      if (opts.restart && cannotStageHere()) return
      // Started again while running (RESTART): what the run had going stops first.
      if (get().active) stop('skipped')
      const pubkey = useCyberspace.getState().identity.pubkey
      // Where it is laid out: a RESTART where the player stands now (owner,
      // 2026-11-13: "right where they are"), a resume where it was, a first
      // arrival at the spawn (null).
      const anchor = opts.restart ? hereAnchor() : opts.at ? readProgress(pubkey)?.anchor ?? null : null
      if (opts.restart) writeProgress(pubkey, null)
      const steps = get().script.steps
      // A step a saved run names that is gone (the moon blossom's, the old SURVEY AND BUILD route's) picks up where it now would.
      if (opts.at && !steps.some((st) => st.id === opts.at) && RETIRED_STEPS[opts.at]) opts = { ...opts, at: RETIRED_STEPS[opts.at] }
      // A route resumes at its first step: what a later one stood on (the
      // stop picked, the Earth view) is not kept across a reload.
      // A step that says it `resumes` (the blocks steps: tutorial/terrainRoute.ts) is picked up on itself.
      const resumeAt = opts.at ? (steps.find((st) => st.id === opts.at)?.resumes ? opts.at : routeHead(steps, opts.at)) : undefined
      const at = resumeAt ? steps.findIndex((s) => s.id === resumeAt) : 0
      // A first arrival starts clutter-free: the menu shut (feedback item
      // 16). A RESTART shuts the menu too (it is started from the menu); a
      // resume leaves it. No start touches the publishing switch: a first
      // arrival publishes (owner, 2026-11-14), its run's events tagged
      // no-broadcast (holdBroadcastWhile, below). The inventory step opens
      // the menu itself.
      if (!opts.at || opts.restart) setMenuOpen(false)
      // A resume keeps the routes already checked off (feedback item 10).
      const doneChoices = opts.at && !opts.restart ? readProgress(pubkey)?.choices ?? [] : []
      const finishedBefore = !!opts.at && !opts.restart && readProgress(pubkey)?.ended === 'finished'
      set({ active: true, pubkey, anchor, minimized: false, doneChoices, finishedBefore })
      for (const l of lifecycles) { try { l.start?.(pubkey, opts.restart === true) } catch (err) { console.warn('[tutorial] start failed:', err) } }
      enter(at >= 0 ? at : 0)
    },

    next: () => {
      const s = get()
      if (!s.active) return
      const step = s.script.steps[s.index]
      if (step?.gate && !s.done) return
      // A branch's NEXT goes on to the route's next step, if it has one; the
      // route's last returns to the choices with it checked off, so the
      // player can try the rest (feedback item 10).
      if (step?.branch) {
        const then = step.then ? s.script.steps.findIndex((st) => st.id === step.then) : -1
        if (then >= 0) { enter(then, s.index); return }
        const ci = s.script.steps.findIndex((st) => st.choices)
        // SKIP on a last step still waiting goes back without the check: the route was not done.
        if (!step.wait || s.done) checkOff(step)
        if (ci >= 0) { enter(ci, s.index); return }
        get().end('finished')
        return
      }
      if (step?.onNext) runTutorialEffect(step.onNext)
      // SKIP on a step that says where a skip goes (the hop to the dig chunk, the block tools) passes the steps between.
      const skipTo = step?.skipTo && step.wait && !s.done ? s.script.steps.findIndex((st) => st.id === step.skipTo) : -1
      if (skipTo >= 0) { enter(skipTo, s.index); return }
      let i = s.index + 1
      while (i < s.script.steps.length && s.script.steps[i].branch) i++
      if (i < s.script.steps.length) enter(i, s.index)
      // Past the last step with its wait still to do is a skip, not a finish.
      else get().end(step?.wait && !s.done ? 'skipped' : 'finished')
    },

    back: () => {
      const s = get()
      if (!s.active) return
      // On a branch, BACK is the route's step before, or from its first the
      // way back to the choices, but it checks nothing off: only the route's
      // last step done (its wait, or FINISH on it) says the route was done.
      const here = s.script.steps[s.index]
      if (here?.branch) {
        const before = s.script.steps.findIndex((st) => st.branch === true && st.then === here.id)
        if (before >= 0) { enter(before, s.index, true); return }
        const ci = s.script.steps.findIndex((st) => st.choices)
        if (ci >= 0) enter(ci, s.index, true)
        return
      }
      let i = s.index - 1
      while (i > 0 && s.script.steps[i].branch) i--
      if (i >= 0 && i !== s.index) enter(i, s.index, true)
    },

    choose: (choiceId) => {
      const s = get()
      if (!s.active || s.choosing) return
      const here = s.script.steps[s.index]
      if (here?.gate && !s.done) return
      const choice = here?.choices?.find((c) => c.id === choiceId)
      if (!choice || !choiceOffered(choice)) return
      const run = choice.when ? TUTORIAL_CHOICES.get(choice.when) : undefined
      const at = choice.step ? s.script.steps.findIndex((st) => st.id === choice.step) : -1
      if (choice.step && at < 0) { console.warn(`[tutorial] choice ${choice.id} names no step ${choice.step}`); return }
      const went = (): void => { if (choice.step) enter(at); else get().end('finished') }
      if (!run) { went(); return }
      const token = ++choiceToken
      set({ choosing: choice.id, choiceNote: null })
      // Only the run still current settles: a step, an end or a restart since makes it stale.
      const settle = (note: string | null): void => {
        if (token !== choiceToken || !get().active) return
        set({ choosing: null, choiceNote: note })
        if (!note) went()
      }
      void Promise.resolve().then(() => run.run()).then(
        (result) => settle(typeof result === 'string' && result ? result : null),
        (err: unknown) => { console.warn('[tutorial] choice failed:', err); settle(CHOICE_FAILED_MESSAGE) },
      )
    },

    goTo: (id) => {
      if (!get().active) return
      const at = get().script.steps.findIndex((st) => st.id === id)
      if (at >= 0) enter(at, get().index)
    },

    end: (how, opts) => {
      const s = get()
      if (!s.active) return
      const step = s.script.steps[s.index]
      // A finished run picked up again ends finished, whichever way it is closed.
      const kept = s.finishedBefore ? 'finished' : how
      if (s.pubkey) writeProgress(s.pubkey, progress(step?.id ?? s.script.steps[0].id, kept, opts?.declined === true))
      stop(kept)
      set({ active: false, minimized: false, explaining: false })
    },

    pause: () => {
      if (!get().active) return
      // A finished run picked up again keeps what its FINISH kept on screen.
      stop(get().finishedBefore ? 'finished' : 'pause')
      set({ active: false, minimized: false, explaining: false })
    },

    setMinimized: (minimized) => set({ minimized }),
    setExplaining: (explaining) => set({ explaining }),
  }
})

/**
 * Whether the tutorial's card is up and guiding: a run going, its card not
 * folded to the one-line bar. A modal card (the welcome, "Where next?") is up
 * whatever the fold says, since it is drawn over everything. The workshop,
 * which hides the coach while open, still counts as guided: the workshop step
 * sends the player there, and nothing it signs is a tagged kind. A game
 * cannot be entered from GAMES mid-run (GamesPanel TUTORIAL_MESSAGE), and the
 * tutorial's DUNGEON choice ends the run.
 */
export function tutorialCardUp(s: Pick<TutorialState, 'active' | 'minimized' | 'index' | 'script'> = useTutorial.getState()): boolean {
  return s.active && (!s.minimized || s.script.steps[s.index]?.modal === true)
}

/**
 * Whether beacon flares are off screen (their plumes, their markers, the FLARE
 * chip): only while a tutorial run is going (review of #1250; owner,
 * 2026-12-12: hidden during the first-arrival tutorial, back at once however
 * it ends). Every way out (FINISH, SKIP, the welcome's ✕, a pause for the
 * tour, TV or another identity) clears `active`, and this hook draws again
 * as it does: one flag, read live, never a copy kept from when the run began.
 */
export function useTutorialHidesFlares(): boolean {
  return useTutorial((s) => s.active)
}

/** Whether a run is going for `who` (the identity on screen when not given), folded or not. */
export function tutorialRunFor(who?: string): boolean {
  const t = useTutorial.getState()
  const me = who ?? useCyberspace.getState().identity.pubkey
  return t.active && t.pubkey !== null && t.pubkey === me
}

/**
 * While the run's card is up and guiding for the identity on screen, every
 * public Cyberspace event this client signs carries the no-broadcast tag
 * (spec §8.13; lib/noBroadcast.ts, added in the store's signEvent). Owner,
 * 2026-11-14 (ruled A): "no-broadcast tag only while the tutorial card is up
 * and guiding (minimize/leave pauses tagging; resume restarts)". So folding
 * the card to its bar pauses the tag and unfolding it brings it back, and a
 * run finished, skipped or paused (another identity, the tour) tags nothing;
 * RESUME TUTORIAL starts it again. A run belongs to its player only (another
 * identity pauses it, watchFirstArrival; and only an event signed by the
 * run's own key is tagged). An event already signed keeps what it was signed
 * with.
 */
holdBroadcastWhile((signer) => tutorialRunFor(signer) && tutorialCardUp())

/**
 * Where RESUME TUTORIAL would pick `pubkey`'s run up, or null when it has none
 * on this device: an unfinished or skipped run at the step it was on, a
 * finished one on the "Where next?" card, so the routes after the basics stay
 * in reach (owner, 2026-11-13).
 */
export function resumeStepFor(pubkey: string, steps: readonly TutorialStep[] = useTutorial.getState().script.steps): string | null {
  const p = readProgress(pubkey)
  if (!p) return null
  if (p.ended !== 'finished') return p.step
  return steps.find((st) => st.choices)?.id ?? p.step
}

/** Why RESUME and RESTART TUTORIAL cannot be pressed now: a run going, the tour or TV, the line, a game, a chain that cannot move. */
export function tutorialButtonsBlocked(): boolean {
  return useTutorial.getState().active || blocked() || cannotStageHere()
}

/**
 * RESUME TUTORIAL (the menu's Tutorial panel): the identity on screen's run,
 * where resumeStepFor says, laid out where it was (its kept anchor), the
 * publishing switch left as it is. The menu shuts, as for RESTART, so the
 * coach is not under it. Whether it resumed.
 */
export function resumeTutorial(): boolean {
  if (tutorialButtonsBlocked()) return false
  const at = resumeStepFor(useCyberspace.getState().identity.pubkey)
  if (!at) return false
  setMenuOpen(false)
  useTutorial.getState().start({ at })
  return useTutorial.getState().active
}

/** Whether the page still has the tour's address or TV's: the Back off it has not landed yet. */
function onTheirAddress(): boolean {
  const at = typeof window === 'undefined' ? '' : window.location?.pathname ?? ''
  return /^\/demo(\/|$)/i.test(at) || isTvPath(at)
}

/** Whether the tutorial could run on this load at all, whoever the identity: the switch on, the bare address, no tour or TV. */
export function tutorialMayRun(): boolean {
  return tutorialOn() && !blocked() && plainAddress()
}

/**
 * Whether the tutorial starts, or resumes, for `pubkey` on this load, once
 * its identity can be judged (identitySettled) and its saved chain is in:
 * the switch on, the bare address, no tour or TV, and either a run asked for
 * by /tutorial, or (on a load that asked for no arrival mode) a run left
 * unfinished or a brand-new identity. What watchFirstArrival acts on, and
 * what an arrival ?mode= asks so it never starts over the tutorial
 * (store/arrivalMode.ts).
 *
 * A load that asked for ?mode=view or ?mode=region (the speakeasy page's
 * "Pick a region in ONOSENDAI" link) gets the mode, not the tutorial (owner,
 * 2026-11-13): nothing starts or resumes by itself on that load, and nothing
 * is marked ended or skipped, so a later plain load still starts it for a
 * player who is still new, and the tutorial toast (tutorial/toast.ts) can
 * offer it. /tutorial still wins over a mode.
 */
export function tutorialStarts(pubkey: string): boolean {
  if (!tutorialMayRun()) return false
  // Asked for by /tutorial: it starts for anyone (answerAsk), whatever mode the address also asked for.
  if (tutorialAsked()) return true
  // An arrival mode wins over the first arrival and a resume, for this load only.
  if (arrivalModeAsked()) return false
  const p = readProgress(pubkey)
  return p ? !p.ended : isNewArrival()
}

/**
 * What the /tutorial address asked for (tutorial/gate.ts applyTutorialRoute),
 * once the identity on screen can be judged and its saved chain is in: a run
 * already going is kept; a brand-new identity gets the first arrival (or
 * resumes the one it left unfinished, as a reload would); anyone else gets
 * the tutorial from the first step, laid out where they stand now, their
 * publishing switch as they left it (a RESTART), once the relays have said
 * where that is (headUnsettled). Over the tour or TV, riding the line, inside
 * a game or on a chain that cannot move, it waits and starts once they are
 * free. Whether it acted (the ask is then taken).
 */
function answerAsk(pubkey: string): boolean {
  if (!tutorialAsked()) return false
  const t = useTutorial.getState()
  if (t.active && t.pubkey === pubkey) return takeTutorialAsk()
  if (!tutorialOn()) return takeTutorialAsk()
  if (blocked()) return false
  if (isNewArrival()) {
    takeTutorialAsk()
    const p = readProgress(pubkey)
    if (p && !p.ended) t.start({ at: p.step })
    else t.start()
    return true
  }
  if (cannotStageHere() || headUnsettled(pubkey)) return false
  takeTutorialAsk()
  t.start({ restart: true })
  return true
}

/**
 * Start the tutorial for a first arrival, or resume one a player left
 * unfinished, once the identity on screen can be judged; and put it away if
 * the identity changes or the /demo tour starts. Only with the device switch
 * on, only on the bare address (or /tutorial), never over the tour or TV: a
 * run either one puts away comes back as it ends (comeBack).
 * Also answers the /tutorial address (answerAsk), on its load and on Back or
 * Forward onto it. Returns what stops the watching.
 */
export function watchFirstArrival(): () => void {
  let decidedFor: string | null = null
  // The identity whose saved chain is in hand: what an ask waits for.
  let chainIn: string | null = null
  let stopped = false
  /** An ask still waiting: answered once the identity is judged, its chain in, and nothing in the way. */
  const ask = (): void => {
    if (stopped || !tutorialAsked()) return
    const pubkey = useCyberspace.getState().identity.pubkey
    if (chainIn !== pubkey || !identitySettled()) return
    answerAsk(pubkey)
  }
  // Once the saved chain is in hand (a chain read from its rows can land
  // after the relays have answered "none"), and only for the identity still
  // on screen.
  const decide = (pubkey: string): void => {
    if (stopped || useCyberspace.getState().identity.pubkey !== pubkey) return
    if (!identitySettled()) { decidedFor = null; return }
    chainIn = pubkey
    // /tutorial decides for itself: it never resumes a run it is to start again.
    if (tutorialAsked()) { ask(); return }
    if (!tutorialOn() || useTutorial.getState().active || blocked() || !plainAddress()) return
    const p = readProgress(pubkey)
    if (p?.ended === 'finished') for (const l of lifecycles) { try { l.restore?.(pubkey) } catch (err) { console.warn('[tutorial] restore failed:', err) } }
    if (!tutorialStarts(pubkey)) return
    if (p) useTutorial.getState().start({ at: p.step })
    else useTutorial.getState().start()
  }
  const check = (): void => {
    const cs = useCyberspace.getState()
    const pubkey = cs.identity.pubkey
    const t = useTutorial.getState()
    // Someone else signed in: this run is theirs no longer. Their progress
    // stays, unless it was on a last word after the choice (logging in is
    // what AGENTS asks for), which counts as finished.
    if (t.active && t.pubkey !== pubkey) {
      if (t.script.steps[t.index]?.branch) t.end('finished')
      else t.pause()
    }
    // Another identity: its saved chain is read afresh before an ask is answered for it.
    if (chainIn !== null && chainIn !== pubkey) chainIn = null
    if (decidedFor === pubkey || !identitySettled()) return
    decidedFor = pubkey
    void savedChainLoaded().then(() => decide(pubkey), () => decide(pubkey))
  }
  /** The run the tour or TV put away: whose, on which step, and whether its card was folded. */
  let away: { pubkey: string; at: string; minimized: boolean } | null = null
  const putAway = (): void => {
    const t = useTutorial.getState()
    const step = t.script.steps[t.index]
    if (t.active && t.pubkey && step) away = { pubkey: t.pubkey, at: step.id, minimized: t.minimized }
    t.pause()
  }
  /**
   * The tour and TV are over: the card they put away is back on its step (a route at its start, as a reload has it),
   * folded if it was. Not for another identity, nor over a run started since; riding the line or inside a game it waits.
   */
  const comeBack = (): void => {
    if (stopped || !away || blocked() || onTheirAddress()) return
    const was = away
    if (useCyberspace.getState().identity.pubkey !== was.pubkey || useTutorial.getState().active || !tutorialOn()) { away = null; return }
    if (cannotStageHere()) return
    away = null
    useTutorial.getState().start({ at: was.at })
    if (was.minimized) useTutorial.getState().setMinimized(true)
  }
  // Once what ended has put the view back (TV says it is off first: store/useTv.ts stop), and the Back it stepped has
  // landed: TV asked for from the tour's last card starts on that Back (hud/DemoCoach.tsx watchTvFromTour).
  const later = (): void => { if (away && !blocked()) setTimeout(comeBack, 0) }
  check()
  const offCs = useCyberspace.subscribe(() => { check(); ask(); later() })
  // The tour and the tutorial never run together: the tour wins, and the tutorial comes back after it.
  const offDemo = useDemo.subscribe((d) => { if (d.active) putAway(); else { ask(); later() } })
  const offTv = useTv.subscribe((v) => { if (v.on) putAway(); else { ask(); later() } })
  // Back or Forward onto /tutorial asks again, as loading it would.
  const onPop = (): void => { if (applyTutorialRoute()) ask(); later() }
  const events = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null
  events?.addEventListener('popstate', onPop)
  return () => { stopped = true; offCs(); offDemo(); offTv(); events?.removeEventListener('popstate', onPop) }
}
