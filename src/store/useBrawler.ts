/**
 * useBrawler.ts - what the Brawler's seat adds to the controls (owner's rulings, 2026-12-28, onosendai/ships/
 * SHIP-CAPABILITIES.md): in its seat SMASH's place holds WEAPON and SURVEY's place UTILITY. A tap on either opens its
 * two holds beside it, as DEVELOP rises out of SURVEY:
 *   WEAPON   FIRE (the gatling: not built yet, shown and never firing) and LAUNCH (your swarm pod's missiles, from the
 *            two launchers on the ship's shoulders, with its Salvage)
 *   UTILITY  GATHER (the gather beam: not built yet, shown and never working) and SURVEY (the survey you know, from the
 *            seat: this is the only ship that may)
 * Only one is open at a time; getting out closes it. Keys in the seat: R FIRE, F LAUNCH (as the pod's), Q GATHER, G
 * SURVEY, held, with nothing opened first.
 *
 * Nothing here is kept or synced: which menu is open is the screen's, gone on a reload.
 */

import { create } from 'zustand'
import { BRAWLER } from '../lib/ships/shipDef'
import { ownsPod, type Inventory } from '../lib/terrain/terrainDb'
import { useShip } from './useShip'
import { useTerrain } from './useTerrain'

export type BrawlerMenu = 'weapon' | 'utility'

export interface BrawlerUi {
  /** Which of the two is open, or neither. */
  open: BrawlerMenu | null
}

export const useBrawlerUi = create<BrawlerUi>(() => ({ open: null }))

/** Whether you sit in a Brawler now. */
export const inBrawler = (): boolean => useShip.getState().seated?.id === BRAWLER.id

/** Open `menu`, or close it if it is the one open; the other closes. Nothing out of the seat. */
export function toggleBrawlerMenu(menu: BrawlerMenu): void {
  if (!inBrawler()) { useBrawlerUi.setState({ open: null }); return }
  useBrawlerUi.setState((s) => ({ open: s.open === menu ? null : menu }))
}

/** Close whatever is open. */
export const closeBrawlerMenu = (): void => { if (useBrawlerUi.getState().open !== null) useBrawlerUi.setState({ open: null }) }

/** Whether LAUNCH works from the seat now: you sit in a Brawler and own a swarm pod (yours, or a preview's granted one). */
export function brawlerPodReady(inv: Pick<Inventory, 'pod'> = useTerrain.getState().inventory): boolean {
  return inBrawler() && ownsPod(inv)
}

/** Whether SURVEY works from a ship's seat: only from the Brawler's (owner, 2026-12-28). */
export const surveysFromSeat = (): boolean => inBrawler()

// Out of the seat (or into another ship), nothing stays open.
useShip.subscribe((s, prev) => { if (s.seated !== prev.seated) closeBrawlerMenu() })

/** For tests. */
export function resetBrawlerUiForTest(): void { useBrawlerUi.setState({ open: null }) }
