/**
 * chainSettleSwitch.ts: Settings > Protocol visualization > Chain settling
 * (owner, 2026-12-02: "eliminate the region highlights and ghost avatar
 * icosahedron that visualizes your movements as your chain settles, or turn
 * them off by default for all users behind a setting"). Off by default for
 * everyone; on, the scene draws exactly what it drew before:
 *
 * | Visual | Where |
 * |---|---|
 * | The faint outline of your avatar at your chain's proven head while WALK runs ahead | scene/Avatar.tsx (lib/walkGhost.ts) |
 * | The box lit round each move as it lands on your chain, the region its proof covered | scene/CrossingFlash.tsx |
 *
 * Off, neither is mounted, so neither does any work in a frame. Only what
 * this device draws changes: never a move, a proof or the chain.
 *
 * KEPT PER IDENTITY IN INDEXEDDB (owner, 2026-11-19: "all local data per
 * npub, in IndexedDB"): one record per pubkey, `onosendai:chain-settle:<pubkey>`,
 * through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES), read
 * synchronously from memory. `1` is on; anything else, or no record, is off.
 * Switching identity reads that identity's own record and deletes nothing.
 * The same shape as store/sfxSwitch.ts, with the default the other way.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { useCyberspace } from './useCyberspace'

/** The record's prefix; the pubkey follows. */
export const CHAIN_SETTLE_PREFIX = 'onosendai:chain-settle:'

/** Choices that did not read back once written (storage refused, or none at all): kept for this page's life. */
const unsaved = new Map<string, boolean>()

/** Ticks when the switch is flipped, here or in another tab, so the scene and the Settings row draw again. */
export const useChainSettleSwitch = create<{ flips: number }>(() => ({ flips: 0 }))

function flipped(): void {
  useChainSettleSwitch.setState((s) => ({ flips: s.flips + 1 }))
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(CHAIN_SETTLE_PREFIX)) flipped() })
}

function identity(): string {
  return useCyberspace.getState().identity.pubkey
}

/** Whether `pubkey` has the chain settling visuals on: its stored choice, off when it has made none. */
export function chainSettleShownFor(pubkey: string): boolean {
  const kept = unsaved.get(pubkey)
  if (kept !== undefined) return kept
  return kvGet(CHAIN_SETTLE_PREFIX + pubkey) === '1'
}

/** Whether the identity on screen has the chain settling visuals on. */
export function chainSettleShown(): boolean {
  return chainSettleShownFor(identity())
}

/** Turn the chain settling visuals on or off for `pubkey` (the identity on screen), kept in IndexedDB. */
export function setChainSettleShown(on: boolean, pubkey: string = identity()): void {
  const key = CHAIN_SETTLE_PREFIX + pubkey
  const value = on ? '1' : '0'
  try { kvSet(key, value) } catch { /* refused: kept below */ }
  // Kept where it reads back; where it does not (refused, or no storage at all), for this page's life.
  if (kvGet(key) === value) unsaved.delete(pubkey)
  else unsaved.set(pubkey, on)
  flipped()
}

/** The switch for the identity on screen, for the scene and the Settings row. */
export function useChainSettleShown(): boolean {
  const pubkey = useCyberspace((s) => s.identity.pubkey)
  useChainSettleSwitch((s) => s.flips)
  return chainSettleShownFor(pubkey)
}

/** For tests: forget the choices whose write was refused, as a reload does. */
export function forgetChainSettleSwitch(): void {
  unsaved.clear()
}
