/**
 * hudSwitches.ts: two Settings > Interface switches (owner, 2026-12-03: "add
 * an option to turn off the user hud pointers, and an NO HUD option that
 * hides everything while the menu is closed").
 *
 * | Switch | Default | What it does |
 * |---|---|---|
 * | People pointers | on | Off, the HUD draws no marker for another person, targeted or only nearby (hud/Targets.tsx via lib/targets.ts withoutPeople). Earth, a saved chunk and the way back to YOU keep theirs. |
 * | No HUD | off | On, while the menu is closed, the screen is the 3D scene alone; a key press or a tap in the menu button's corner shows the menu button for a few seconds (hud/noHud.ts). |
 *
 * Both change only what this device draws: never a move, a proof or the chain.
 *
 * KEPT PER IDENTITY IN INDEXEDDB (owner, 2026-11-19: "all local data per
 * npub, in IndexedDB"): one record per pubkey and switch,
 * `onosendai:people-pointers:<pubkey>` and `onosendai:no-hud:<pubkey>`,
 * through lib/kvStore.ts (both prefixes are in its MOVED_PREFIXES), read
 * synchronously from memory. `1` is on and `0` is off; anything else, or no
 * record, is the switch's default. Switching identity reads that identity's
 * own record and deletes nothing. The same shape as store/chainSettleSwitch.ts
 * and store/sfxSwitch.ts, made once for both switches.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { useCyberspace } from './useCyberspace'

/** People pointers' record prefix; the pubkey follows. */
export const PEOPLE_POINTERS_PREFIX = 'onosendai:people-pointers:'

/** No HUD's record prefix; the pubkey follows. */
export const NO_HUD_PREFIX = 'onosendai:no-hud:'

/** One switch kept per identity: its reads, its write and its hook. */
export interface IdentitySwitch {
  /** Whether `pubkey` has it on: its stored choice, the default when it has made none. */
  onFor: (pubkey: string) => boolean
  /** Whether the identity on screen has it on. */
  on: () => boolean
  /** Turn it on or off for `pubkey` (the identity on screen), kept in IndexedDB. */
  set: (on: boolean, pubkey?: string) => void
  /** The switch for the identity on screen, drawn again on every flip here or in another tab. */
  use: () => boolean
  /** For tests: forget the choices whose write was refused, as a reload does. */
  forget: () => void
}

function identity(): string {
  return useCyberspace.getState().identity.pubkey
}

function identitySwitch(prefix: string, byDefault: boolean): IdentitySwitch {
  /** Choices that did not read back once written (storage refused, or none at all): kept for this page's life. */
  const unsaved = new Map<string, boolean>()
  /** Ticks when the switch is flipped, here or in another tab, so what reads it draws again. */
  const flips = create<{ n: number }>(() => ({ n: 0 }))
  const flipped = (): void => { flips.setState((s) => ({ n: s.n + 1 })) }
  // Another tab's flip: the records live in IndexedDB, and kvStore hears the
  // other tab on its BroadcastChannel, reads the record again and dispatches
  // a synthetic `storage` event for it on this window (lib/kvStore.ts heard),
  // as localStorage did; before the move, or without IndexedDB, it is
  // localStorage's own event. Either way this hears it.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(prefix)) flipped() })
  }
  const onFor = (pubkey: string): boolean => {
    const kept = unsaved.get(pubkey)
    if (kept !== undefined) return kept
    const v = kvGet(prefix + pubkey)
    return v === '1' ? true : v === '0' ? false : byDefault
  }
  return {
    onFor,
    on: () => onFor(identity()),
    set: (on, pubkey = identity()) => {
      const key = prefix + pubkey
      const value = on ? '1' : '0'
      try { kvSet(key, value) } catch { /* refused: kept below */ }
      // Kept where it reads back; where it does not (refused, or no storage at all), for this page's life.
      if (kvGet(key) === value) unsaved.delete(pubkey)
      else unsaved.set(pubkey, on)
      flipped()
    },
    use: () => {
      const pubkey = useCyberspace((s) => s.identity.pubkey)
      flips((s) => s.n)
      return onFor(pubkey)
    },
    forget: () => { unsaved.clear() },
  }
}

/** People pointers: the HUD's markers for other people. On by default. */
export const peoplePointers = identitySwitch(PEOPLE_POINTERS_PREFIX, true)

/** No HUD: the scene alone while the menu is closed. Off by default. */
export const noHud = identitySwitch(NO_HUD_PREFIX, false)

/** The People pointers switch for the identity on screen, for the HUD and the Settings row. */
export const usePeoplePointers = peoplePointers.use

/** The No HUD switch for the identity on screen, for the app and the Settings row. */
export const useNoHud = noHud.use
