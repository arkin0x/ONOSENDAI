/**
 * decline.ts: the ✕ on the tutorial's modal cards (hud/TutorialCoach.tsx), and what it means on the welcome (owner,
 * 2026-12-11: "if i cancel the first arrival tutorial modal, I still get hit with an annoying overlay about mining").
 *
 * On the welcome, for a first arrival (store/useTutorial.ts isNewArrival: a key this app made, with no chain), the ✕
 * is a no to the tutorial: the run ends skipped and kept as declined (tutorial/gate.ts tutorialDeclined), so the
 * first visit's steps and the tutorial toast stay away, and WHAT CHANGED and its hints are marked seen
 * (store/whatChanged.ts tourTaught): a new player has nothing that changed to be told. For anyone else (a player
 * with a chain who opened it on purpose: RESTART, /tutorial, ?newcomer=1), and on any other card, it is a skip, as
 * it always was: nothing kept that would outlast the next run.
 */

import { isNewArrival, useTutorial } from '../store/useTutorial'
import { tourTaught } from '../store/whatChanged'
import { WELCOME_STEP } from './gate'

/** The ✕ on a modal card of the run on screen. */
export function closeTutorialCard(): void {
  const t = useTutorial.getState()
  if (!t.active) return
  const first = t.script.steps[t.index]?.id === WELCOME_STEP && isNewArrival()
  t.end('skipped', { declined: first })
  if (first) tourTaught()
}
