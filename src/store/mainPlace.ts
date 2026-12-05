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
 * the spot it was composed at.
 *
 * With a mouse the capture is let go while the cards are up, so they can be used, and taken back when they close
 * (closing them was a press, the gesture a browser asks for). PLACE (E, or the PLACE button) while they are up
 * presses their main button; CANCEL or Esc closes them, and MAIN is as it was.
 *
 * No Builder session runs under the cards here: the Builder rides a view (store/useBuilder.ts), and MAIN has none.
 * So there is no STEP finer than MAIN's 2^0 and no AGAIN: after a placement the cards close, and PLACE lines up the
 * next one.
 */

import type { Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'
import { useShards } from './useShards'
import { headNow, terrainSession } from './useTerrain'
import { crosshairSpot } from '../lib/terrain/terrainCursor'
import { mouseLocked, recapture, recaptureSoon } from '../hooks/useMouseLock'

/** Whether the cards are up over MAIN now (or SEED's composer, opened from MAIN's PLACE, before them). */
export function mainPlacing(s: { placeAim: Position | null } = useCyberspace.getState()): boolean {
  return s.placeAim !== null
}

/** Where a placement from MAIN lands now: the crosshair's spot, else your avatar. */
export function mainAim(): Position {
  const at = crosshairSpot(terrainSession?.world.origin ?? null) ?? headNow()
  return { ...at }
}

/** Whether the mouse was captured when the cards came up, so closing them takes it back. */
let wasLocked = false

/**
 * The cards come up over MAIN, aimed at the crosshair (kept when they are up already: SEED's composer measured its
 * seed for that spot). The mouse is let go for them.
 */
export function beginMainPlacing(): void {
  if (useCyberspace.getState().placeAim === null) useCyberspace.setState({ placeAim: mainAim() })
  if (mouseLocked()) {
    wasLocked = true
    try { document.exitPointerLock() } catch { /* already free */ }
  }
}

/** The cards are gone from MAIN: the aim goes, and a mouse captured before them is taken back. */
export function endMainPlacing(): void {
  if (useCyberspace.getState().placeAim !== null) useCyberspace.setState({ placeAim: null })
  if (!wasLocked) return
  wasLocked = false
  if (!recapture()) recaptureSoon()
}

/** PLACE (E, the PLACE button) while the cards are up over MAIN: their main button, as a tap on it. */
export function pressPlaced(): void {
  if (typeof document === 'undefined') return
  const main = document.querySelector<HTMLButtonElement>('.deploybar__deploy')
  if (main && !main.disabled) main.click()
}

/** Whether the aim should follow the cross now: not while it is being sent, nor for a seed (its height was measured for its spot). */
export function aimFollows(): boolean {
  const sh = useShards.getState()
  return sh.pending !== null && sh.deployStatus !== 'working' && sh.pending.type !== 'seed'
}

/** The aim onto `at`, when it moved. */
export function moveAim(at: Position): void {
  const was = useCyberspace.getState().placeAim
  if (was === null || (was.x === at.x && was.y === at.y && was.z === at.z)) return
  useCyberspace.setState({ placeAim: at })
}

// What was lined up is gone (placed, canceled): the cards close, and MAIN is back as it was.
useShards.subscribe((s, prev) => {
  if (s.pending !== null || prev.pending === null || useCyberspace.getState().placeAim === null) return
  endMainPlacing()
})
