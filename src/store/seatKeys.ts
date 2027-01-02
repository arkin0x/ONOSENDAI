/**
 * seatKeys.ts - a seat's hold keys (owner, 2026-12-29, round 10): "when I activate anything contained in a sub-button
 * menu by its key on the keyboard, I want the appropriate sub-button menu to open and that one im activating to
 * highlight as I'm pressing the key. Releasing the key will return the buttons to their default state."
 *
 * The keys are the kind's (lib/ships/shipDef.ts ShipKind seatKeys), each for one hold of its HARDPOINT or UTILITY.
 * Pressed: that hold's menu opens (the other folding if it was open), the hold is lit, and it works as it always did
 * (held holds keep working while the key is down). Let go: the hold lets go, and once no hold key is down the menu folds
 * through the one way every menu closes (lib/ships/splitMenu.ts foldSplit, as BACK, Esc and a tap elsewhere do), even
 * if a tap had opened it before the key. Two keys down: the menu of the latest still down stays open until the last is
 * let go. Nothing here names a ship or a key.
 */

import { create } from 'zustand'
import type { SeatHold, ShipKind } from '../lib/ships/shipDef'
import { cancelSmashHold } from '../lib/blueprint/smashRun'
import { foldSeatMenus } from '../lib/ships/splitMenu'
import { weaponsRest } from './followView'
import { useShip } from './useShip'
import { holdLaunch } from './useSwarm'
import { holdPrism, releasePrism } from './seatPrism'
import { closeWeaponMenu, holdFire, openWeaponMenu, releaseFire, seatHas, useWeaponMenu } from './useSeatWeapon'
import { closeUtilityMenu, holdGather, holdUltra, holdWorkPad, openCardHere, openReportHere, openUtilityMenu, releaseGather, releaseUltra, releaseWorkPad, useUtilityMenu } from './useSeatUtility'

/** The holds lit by their keys now, in the order pressed. */
export const useSeatKeys = create<{ lit: readonly SeatHold[] }>(() => ({ lit: [] }))

/** What each hold does as its key goes down and comes up: the same as its button. */
const ACTS: Record<SeatHold, { press: () => void; release: (at?: number) => void }> = {
  fire: { press: () => holdFire(), release: () => releaseFire() },
  launch: { press: () => { if (seatHas('launch')) holdLaunch() }, release: (at) => cancelSmashHold(at) },
  // TRIARCH's PRISM laser (store/seatPrism.ts): a tap a pulse of the wide fan, held it focuses.
  laser: { press: () => holdPrism(), release: () => releasePrism() },
  gather: { press: () => holdGather(), release: () => releaseGather() },
  // Held, ULTRASURVEY charges; a tap (let go within ULTRA_TAP_MS) is the card of the chunk you are in, if it is surveyed
  // (owner, 2026-12-29: "Tapping G once while inside a surveyed chunk should bring up that chunks field survey card").
  ultrasurvey: { press: () => holdUltra(), release: () => { if (releaseUltra()) openCardHere() } },
  // Held its warm-up, the pad is set down; let go sooner, nothing (owner, 2026-12-29, round 11). With it out, stowed as
  // the key goes down.
  workpad: { press: () => { holdWorkPad() }, release: () => { releaseWorkPad() } },
  // The ULTRASURVEY report, as its button's tap (a kind may give it a key here; the Brawler's H is ultrasurvey reportKey).
  report: { press: () => { openReportHere() }, release: () => undefined },
}

/** The menu a hold is in, for the kind `k`, or null. */
export function seatMenuOf(k: ShipKind | null | undefined, h: SeatHold): 'hardpoint' | 'utility' | null {
  if ((k?.weapon as readonly string[] | undefined)?.includes(h)) return 'hardpoint'
  if ((k?.utility as readonly string[] | undefined)?.includes(h)) return 'utility'
  return null
}

/** The hold the key `code` works in the seat of `k`: one of its menus' holds, given that key in its seatKeys. Or null. */
export function seatHoldOfKey(k: ShipKind | null | undefined, code: string): SeatHold | null {
  const keys = k?.seatKeys
  if (!keys) return null
  for (const h of Object.keys(keys) as SeatHold[]) if (keys[h] === code && seatMenuOf(k, h)) return h
  return null
}

/** A key's label on its button: KeyR is R. */
export const keyLabel = (code: string | undefined): string => (code ? code.replace(/^Key|^Digit/, '') : '')

/** The hold keys down now, by code, in the order pressed. */
const down = new Map<string, SeatHold>()

const light = (): void => { useSeatKeys.setState({ lit: [...down.values()] }) }

/** Show the menu `h` is in, the other folded. */
function showMenuOf(h: SeatHold): void {
  const menu = seatMenuOf(useShip.getState().seated, h)
  if (menu === 'hardpoint') { if (useUtilityMenu.getState().open) closeUtilityMenu(); openWeaponMenu() }
  else if (menu === 'utility') { if (useWeaponMenu.getState().open) closeWeaponMenu(); openUtilityMenu() }
}

/**
 * A key down (hooks: terrain/TerrainView.tsx terrainKeys). True when it is one of the seat's hold keys, and so taken;
 * its repeats are taken and do nothing.
 */
export function pressSeatKey(code: string, repeat = false): boolean {
  const h = seatHoldOfKey(useShip.getState().seated, code)
  if (!h) return false
  if (repeat || down.has(code)) return true
  down.set(code, h)
  showMenuOf(h)
  light()
  if (!weaponsRest()) ACTS[h].press()
  return true
}

/** A key up. True when it was a hold key down: its hold lets go, and with no other hold key down, the menu folds. */
export function releaseSeatKey(code: string, at?: number): boolean {
  const h = down.get(code)
  if (!h) return false
  down.delete(code)
  ACTS[h].release(at)
  light()
  if (down.size === 0) foldSeatMenus()
  else showMenuOf([...down.values()][down.size - 1])
  return true
}

/** Every hold key let go (the window lost, TERRAIN left). */
export function releaseSeatKeys(): void {
  // Let go by the window, never by a finger: no tap of ULTRASURVEY's key opens a card.
  if (down.size) releaseUltra()
  for (const code of [...down.keys()]) releaseSeatKey(code)
}

// Out of the seat (or into another ship): the keys are forgotten (their holds were let go by their own stores).
useShip.subscribe((s, prev) => {
  if (s.seated === prev.seated || down.size === 0) return
  down.clear()
  light()
})

/** For tests. */
export function resetSeatKeysForTest(): void {
  down.clear()
  useSeatKeys.setState({ lit: [] })
}
