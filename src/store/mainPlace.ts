/**
 * mainPlace.ts - placing in MAIN, where you look (owner, 2026-12-05: "view mode is for VIEWING"; the verb is PLACE).
 *
 * Anything lined up to be put in the world while MAIN is on screen (the hotbar's PLACE on a shard, an item, a seed or
 * a blueprint; the workshop's PLACE IT; PLACE from ITEMS) opens the same cards PLACE HERE opens in VIEW
 * (hud/DeployBar.tsx), over MAIN, first person: nothing changes mode, nothing leaves TERRAIN.
 *
 * Where it lands: the gibson MAIN's crosshair points at (lib/terrain/terrainCursor.ts crosshairSpot): the cell a
 * block would go into on the face it looks at, else the air ghost's cell, else as far along the look as the ghost
 * would stand; your avatar only when there is no look at all. In MAIN the cursor is the walker, which the camera
 * rides, so the placement never moves it: the aim is useCyberspace `placeAim`, which everything that reads the build
 * cursor reads first (lib/buildCursor.ts buildAt). While the cards are up it follows the cross as you look round
 * (scene/TerrainLayer.tsx followAim), except while it is being sent, or for a seed, whose height SEED measured for
 * the spot it was composed at. The MOVE card's six arrows set where it stands from the cross, in your own frame: it
 * follows the look at that offset until the cards close (store/cursorStep.ts aimFrom; owner, 2026-12-09). The arrows
 * step it only where the cross could aim: never into you or a solid block.
 *
 * With a mouse the capture is let go while the cards are up, so they can be used, and taken back when they close
 * (closing them was a press, the gesture a browser asks for). PLACE (E, or the PLACE button) while they are up
 * presses their main button; CANCEL or Esc closes them, and MAIN is as it was.
 *
 * No Builder session runs under the cards here: the Builder rides a view (store/useBuilder.ts), and MAIN has none.
 * So there is no STEP finer than MAIN's 2^0. AGAIN is the deploy's own (useShards `placedLast`): after a placement the
 * same thing is lined up again, the cards stay, and DONE closes them, as in VIEW.
 *
 * Never inside you, a wall or the ground (review of #1135): the aim is the face cell the cross looks at, or the cell
 * ahead in open air; when that cell is one your body takes, PLACE says TOO_CLOSE and nothing opens, and while the cards
 * are up the aim stays where it was.
 */

import type { Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'
import { customModesApply } from './modeOrder'
import { currentPadMode } from './padMode'
import { holdDeployWhen, useShards } from './useShards'
import { headNow, offsetOf, terrainSession } from './useTerrain'
import { cellAt, mainCell, terrainCursor } from '../lib/terrain/terrainCursor'
import { airProblem, bodyCells } from '../lib/terrain/airPlace'
import { solid as isSolid } from '../lib/terrain/blocks'
import { freeMouse, mouseLocked, recapture, recaptureSoon } from '../hooks/useMouseLock'
import { aimFrom, holdAimAt, releaseAim, setStepGuard } from './cursorStep'
import { backToLatest, inMainHistory } from './mainHistory'
import { wellTakes } from './wellTakes'

/** Whether the cards are up over MAIN now (or SEED's composer, opened from MAIN's PLACE, before them). */
export function mainPlacing(s: { placeAim: Position | null } = useCyberspace.getState()): boolean {
  return s.placeAim !== null
}

/** The cells your body takes now in TERRAIN's field: the walker's, and those up to the eye. */
export function bodyNow(): ReadonlyArray<readonly [number, number, number]> {
  const s = terrainSession
  return s ? bodyCells(offsetOf(s, headNow()), terrainCursor.eye ?? null) : []
}

/**
 * Why `at` cannot take MAIN's placement, in the crosshair's words, or null when it can: a cell your body takes
 * (TOO_CLOSE), or one a solid block fills (lib/terrain/airPlace.ts airProblem). Null with no field to read.
 */
export function mainStepRefused(at: Position): string | null {
  const s = terrainSession
  if (!s) return null
  const o = s.world.origin
  const cell: [number, number, number] = [Number(at.x - o.x), Number(at.y - o.y), Number(at.z - o.z)]
  return airProblem(cell, (c) => isSolid(s.world.blockCs(c[0], c[1], c[2])), bodyNow() as Parameters<typeof airProblem>[2])
}

// The MOVE card's arrows step the aim only where the crosshair could put it (review of #1149: a step toward you
// went into your own cell): a refused step leaves it where it was (store/cursorStep.ts).
setStepGuard((at) => mainStepRefused(at) === null)

/** Where a placement from MAIN lands now (lib/terrain/terrainCursor.ts mainCell), or the word why not. */
export function mainAim(): Position | { refused: string } {
  const s = terrainSession
  const m = s ? mainCell(terrainCursor, bodyNow()) : null
  if (m && 'refused' in m) return m
  return m && s ? cellAt(s.world.origin, m.cell) : { ...headNow() }
}

/**
 * What a placement asked for from MAIN's history says (beginMainPlacing): it came back to the latest instead, and the
 * next press places. In the bag's line, or MAIN's one line, where every refusal is said.
 */
export const BACK_AT_LATEST = 'Back at the latest.'

/**
 * MAIN's history begun with cards up (lined up at your head, then a step back): they stand down, unless what they
 * hold is being sent already, aimed at your head before you looked back. Nothing is placed from a past position.
 */
function standDownForHistory(): void {
  if (useCyberspace.getState().placeAim === null) return
  const sh = useShards.getState()
  if (sh.deployStatus === 'working') return
  if (sh.pending !== null) sh.cancelDeploy()
  endMainPlacing()
}

/**
 * Why a placement lined up now would be refused in MAIN (TOO_CLOSE: the only spot is one your body takes), or null:
 * also null outside MAIN, on the tour, and while the cards are up (their aim stands). MAKE's tiles and the composers
 * over the bag ask before they line anything up, so the word shows where you are and nothing typed is lost.
 */
export function mainRefusal(): string | null {
  // In MAIN's history (store/mainHistory.ts) a composer's PLACE comes back to the latest, as beginMainPlacing does,
  // and lines nothing up: the word says so, and what was typed stays for the next press.
  if (backToLatest()) return BACK_AT_LATEST
  if (!customModesApply() || currentPadMode() !== 'terrain' || useCyberspace.getState().placeAim !== null) return null
  const at = mainAim()
  return 'refused' in at && !wellTakes.aim ? at.refused : null
}

/** Whether the mouse was captured when the cards came up, so closing them takes it back. */
let wasLocked = false

/**
 * The cards come up over MAIN, aimed at the crosshair (kept when they are up already: SEED's composer measured its
 * seed for that spot). The mouse is let go for them. The word why not (TOO_CLOSE), with nothing changed, when the only
 * spot is one your body takes.
 */
export function beginMainPlacing(): string | null {
  // Looking back along your chain from MAIN (store/mainHistory.ts): the crosshair looks at the past, so nothing is
  // aimed there. Back to the latest, as MAIN's own PLACE comes back, and nothing lines up on this press: the next one
  // aims at the crosshair from your head.
  if (backToLatest()) return BACK_AT_LATEST
  // A new aim follows the cross until an arrow steps it (store/cursorStep.ts). One already up is kept, held or not:
  // this runs again for every edit of what is lined up (store/placeSession.ts), which is not another thing.
  if (useCyberspace.getState().placeAim === null) {
    const at = mainAim()
    if ('refused' in at && !wellTakes.aim) return at.refused
    releaseAim()
    useCyberspace.setState({ placeAim: 'refused' in at ? { ...headNow() } : at })
  }
  releaseMouse()
  return null
}

/**
 * The cards over MAIN with the aim on `at` exactly, whatever the crosshair says (no TOO_CLOSE): what the placing cards'
 * GO/VIEW toggle brings from VIEW (store/placeToggle.ts). The aim then follows the look at that offset from the cross,
 * as if the MOVE card's arrows had put it there (store/cursorStep.ts holdAimAt).
 */
export function placeMainAt(at: Position): void {
  releaseAim()
  holdAimAt(at)
  useCyberspace.setState({ placeAim: { ...at } })
  releaseMouse()
}

/** The mouse let go for the cards, taken back when they close. */
function releaseMouse(): void {
  if (mouseLocked()) {
    wasLocked = true
    freeMouse()
  }
}

/** Whether one set of cards is being swapped for another (acrossSwap): the mouse stays free between them. */
let swapping = false

/**
 * `swap` closes the cards up and opens others in their place (another thing in hand): the mouse captured before the
 * first is kept free between them, and taken back when the last closes, or now when none came up.
 */
export function acrossSwap(swap: () => void): void {
  swapping = true
  try { swap() } finally { swapping = false }
  if (useCyberspace.getState().placeAim === null) endMainPlacing()
}

/** The cards are gone from MAIN: the aim goes, and a mouse captured before them is taken back (not mid-swap). */
export function endMainPlacing(): void {
  releaseAim()
  if (useCyberspace.getState().placeAim !== null) useCyberspace.setState({ placeAim: null })
  if (swapping || !wasLocked) return
  wasLocked = false
  if (!recapture()) recaptureSoon()
}

/** PLACE (E, the PLACE button) while the cards are up over MAIN: their main button, as a tap on it. */
export function pressPlaced(): void {
  if (typeof document === 'undefined') return
  const main = document.querySelector<HTMLButtonElement>('.deploybar__deploy')
  if (main && !main.disabled) main.click()
}

/**
 * Whether the aim may follow the cross now: not while it is being sent, nor for a seed (its height was measured for
 * its spot). Once the MOVE card's arrows stepped it, followCross keeps it at that offset from the cross.
 */
export function aimFollows(): boolean {
  const sh = useShards.getState()
  return sh.pending !== null && sh.deployStatus !== 'working' && sh.pending.type !== 'seed'
}

/**
 * The cross points at `at` now (scene/TerrainLayer.tsx followAim): the aim follows it, at the offset the MOVE card's
 * arrows set (store/cursorStep.ts aimFrom), pulled back toward the cross where that cell is refused.
 */
export function followCross(at: Position): void {
  moveAim(aimFrom(at))
}

/** The aim onto `at`, when it moved. */
export function moveAim(at: Position): void {
  const was = useCyberspace.getState().placeAim
  if (was === null || (was.x === at.x && was.y === at.y && was.z === at.z)) return
  useCyberspace.setState({ placeAim: at })
}

// What was lined up is gone (placed, canceled): the cards close, and MAIN is back as it was. AGAIN (a copy lined up
// after a placement) keeps the offset the MOVE card set: the next copy goes the same distance off the cross (owner,
// 2026-12-09: "this allowed move to set a relative distance"). Another thing in hand comes up from the cross (acrossSwap).
useShards.subscribe((s, prev) => {
  if (useCyberspace.getState().placeAim === null) return
  if (s.pending === null && prev.pending !== null) endMainPlacing()
})

// A send under way when MAIN looked back was left to finish (standDownForHistory): when it ends with MAIN still looking
// back, failed (what it held stays lined up) or done (AGAIN lines the same thing up), the cards stand down then, so
// nothing is lined up, or sent, from the past position.
useShards.subscribe((s, prev) => {
  if (prev.deployStatus !== 'working' || s.deployStatus === 'working' || !inMainHistory()) return
  standDownForHistory()
})

// deploy() itself, however it is pressed (DEPLOY on the cards, E, Space, AGAIN): in MAIN's history it comes back to
// the latest and sends nothing, as E does.
holdDeployWhen(() => backToLatest())

// Into MAIN's history (a step back in the CHAIN chip, [ ], the Chain panel): any cards up over MAIN stand down.
let lookedBack = false
useCyberspace.subscribe(() => {
  const now = inMainHistory()
  if (now && !lookedBack) standDownForHistory()
  lookedBack = now
})
