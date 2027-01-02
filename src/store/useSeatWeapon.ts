/**
 * useSeatWeapon.ts - what a ship's seat adds to the controls when its kind has a WEAPON (owner's rulings, 2026-12-28,
 * onosendai/ships/SHIP-CAPABILITIES.md; lib/ships/shipDef.ts ShipKind weapon, the Brawler's first). In its seat SMASH's
 * place holds WEAPON; a tap opens its holds beside it, as DEVELOP rises out of SURVEY:
 *   FIRE    the gatling: held, its barrels spin up over two seconds, then it fires while held (store/seatGun.ts):
 *           each block struck takes rounds and comes loose whole once it has taken enough.
 *   LAUNCH  your swarm pod's missiles, from the ship's own launchers (lib/ships/flight.ts ShipLook launchFrom).
 * Keys in the seat: the kind's seatKeys (the Brawler's R FIRE, F LAUNCH), held: WEAPON opens with the hold lit while
 * the key is down, and folds once it is let go (store/seatKeys.ts).
 *
 * And what the ship shows of your pod (seatWeapon.ts seatPod), kept up with your inventory here.
 *
 * Nothing here is kept or synced: whether WEAPON is open and the gun's turning are the screen's, gone on a reload.
 */

import { create } from 'zustand'
import type { WeaponHold } from '../lib/ships/shipDef'
import { seatGun, seatPod } from '../lib/ships/seatWeapon'
import { foldSeatMenus, foldSplit, onSeatMenuEscape, openSplit, shutSplit, tapFolds, type SplitState } from '../lib/ships/splitMenu'
import { missilesHeld, ownsPod, roundsHeld, type Inventory } from '../lib/terrain/terrainDb'
import { useShip } from './useShip'
import { salvageTierNow, useTerrain } from './useTerrain'

export { GUN_SPINUP_MS, seatGun, seatPod } from '../lib/ships/seatWeapon'

/** Whether WEAPON is open, or folding (lib/ships/splitMenu.ts SplitState). */
export const useWeaponMenu = create<SplitState>(() => ({ open: false, folding: false }))

/** The holds of the seat you sit in, or none. */
export const seatWeapon = (): readonly WeaponHold[] => useShip.getState().seated?.weapon ?? []
/** Whether the seat you sit in has the hold `h`. */
export const seatHas = (h: WeaponHold): boolean => seatWeapon().includes(h)

/** Open WEAPON, or close it. Nothing in a seat without one. */
export function toggleWeaponMenu(): void {
  if (!seatWeapon().length) { closeWeaponMenu(); return }
  if (useWeaponMenu.getState().open) closeWeaponMenu(); else openWeaponMenu()
}

/** Open WEAPON. Nothing in a seat without one. */
export function openWeaponMenu(): void { if (seatWeapon().length) openSplit(useWeaponMenu) }

/**
 * A tap (pointerdown) anywhere while WEAPON is split: unless it is on FIRE or LAUNCH (.terrain-act--split), they fold
 * back into WEAPON (owner, 2026-12-28: "tapping anywhere else and they revert back to a single weapon button"). Never
 * while FIRE or LAUNCH is held: the other thumb steers then.
 */
export function foldWeaponOnTap(target: EventTarget | null): void {
  if (!useWeaponMenu.getState().open) return
  if (tapFolds(target, seatGun.held || useSeatGun.getState().since !== null || launching() || lasing())) closeWeaponMenu()
}

/** Whether a LAUNCH hold is under way (store/useSwarm.ts sets it; read late, as useSwarm imports this file). */
let launching = (): boolean => false
/** For store/useSwarm.ts: how to tell a LAUNCH hold is under way. */
export function setLaunchingProbe(probe: () => boolean): void { launching = probe }

/** Whether a LASER hold is under way (store/seatPrism.ts sets it; read late, as it imports this file). */
let lasing = (): boolean => false
/** For store/seatPrism.ts: how to tell a LASER hold is under way. */
export function setLasingProbe(probe: () => boolean): void { lasing = probe }

/** Close WEAPON: the one way it closes, whatever closes it (BACK, Esc, a tap elsewhere, its key let go), its holds folding back (splitMenu.ts foldSplit). */
export const closeWeaponMenu = (): void => { foldSplit(useWeaponMenu) }

/**
 * Esc on the keyboard (round 9, owner: "we need a button to exit a subbutton menu, maybe just ESC for now"): an open
 * seat menu folds, and the key does nothing else. True when it folded one (hooks/useKeyboard.ts, before anything else
 * Esc closes).
 */
export function escapeSeatMenu(): boolean {
  return foldSeatMenus()
}
onSeatMenuEscape(() => {
  if (!useWeaponMenu.getState().open) return false
  closeWeaponMenu()
  return true
})

/** Whether LAUNCH works from the seat now: its WEAPON has LAUNCH and you own a swarm pod (yours, or a preview's granted one). */
export function seatPodReady(inv: Pick<Inventory, 'pod'> = useTerrain.getState().inventory): boolean {
  return seatHas('launch') && ownsPod(inv)
}

/** When FIRE was taken hold of (performance.now), or null. */
export const useSeatGun = create<{ since: number | null }>(() => ({ since: null }))

/** Hold FIRE: the barrels spin up. Only from a seat whose WEAPON has FIRE. */
export function holdFire(now: number = performance.now()): void {
  if (!seatHas('fire') || useSeatGun.getState().since !== null) return
  seatGun.held = true
  useSeatGun.setState({ since: now })
}

/** Let FIRE go: the barrels run down. */
export function releaseFire(): void {
  seatGun.held = false
  if (useSeatGun.getState().since !== null) useSeatGun.setState({ since: null })
}

/** What the ship's launchers show of your pod, from an inventory. */
export function podShown(inv: Inventory): { docked: boolean; missiles: number; salvage: number } {
  const docked = ownsPod(inv)
  return { docked, missiles: docked ? missilesHeld(inv) : 0, salvage: docked ? salvageTierNow('pod', inv) : 0 }
}

function showPod(inv: Inventory): void {
  const p = podShown(inv)
  seatPod.docked = p.docked; seatPod.missiles = p.missiles; seatPod.salvage = p.salvage
  seatPod.rounds = seatHas('fire') ? roundsHeld(inv) : null
}
showPod(useTerrain.getState().inventory)
useTerrain.subscribe((t, prev) => { if (t.inventory !== prev.inventory) showPod(t.inventory) })

// Out of the seat (or into another ship), WEAPON shuts and the gun lets go.
useShip.subscribe((s, prev) => { if (s.seated !== prev.seated) { shutSplit(useWeaponMenu); releaseFire(); showPod(useTerrain.getState().inventory) } })

/** For tests. */
export function resetSeatWeaponForTest(): void {
  shutSplit(useWeaponMenu); useSeatGun.setState({ since: null }); Object.assign(seatGun, { held: false, speed: 0, angle: 0, at: 0 })
}
