/**
 * portraitFov.ts: Settings > Interface > Field of view (portrait) (owner,
 * 2026-12-05: "I want to experiment with portrait FOV settings", then "there
 * isn't as much on screen as i think there should be").
 *
 * The main view's camera is set by its vertical angle, FOV (55 degrees,
 * scene/camera.ts). On a phone held upright that leaves little across: about
 * 26 degrees on a 412 by 915 screen. This setting is the angle ACROSS, in
 * degrees, used while the screen is taller than wide; the vertical angle is
 * worked out from it at the screen's shape on every resize
 * (scene/camera.ts verticalFov) and applied by scene/PortraitFovLens.tsx.
 *
 * | Case | Camera |
 * |---|---|
 * | No choice made | FOV (55 vertical), today's look |
 * | A choice, screen taller than wide | the vertical angle that gives that many degrees across |
 * | Screen as wide as tall or wider (landscape, desktop) | FOV |
 * | Cyberspace TV, in the app or on the stream | FOV (the upright stream keeps its own PortraitLens) |
 *
 * KEPT PER IDENTITY IN INDEXEDDB (owner, 2026-11-19: "all local data per
 * npub, in IndexedDB"): one record per pubkey, `onosendai:portrait-fov:<pubkey>`,
 * through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES), read
 * synchronously from memory. A whole number of degrees across; anything else,
 * or no record, is no choice (RESET writes `default`). Switching identity
 * reads that identity's own record and deletes nothing.
 *
 * `?fov=NN` in the address sets the angle across for this page's life, over
 * the stored choice, for quick tests. Moving the slider or RESET ends it.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { useCyberspace } from './useCyberspace'
import { FOV, verticalFov } from '../scene/camera'

/** The record's prefix; the pubkey follows. */
export const PORTRAIT_FOV_PREFIX = 'onosendai:portrait-fov:'

/** The slider's ends and step, degrees across. */
export const PORTRAIT_FOV_MIN = 25
export const PORTRAIT_FOV_MAX = 100
export const PORTRAIT_FOV_STEP = 1

/** The address parameter that sets the angle across for a quick test. */
export const PORTRAIT_FOV_PARAM = 'fov'

/** What RESET writes: no choice, so the camera keeps FOV. */
const NO_CHOICE = 'default'

/** Choices that did not read back once written (storage refused, or none at all): kept for this page's life. */
const unsaved = new Map<string, number | null>()

/** Ticks on every change here or in another tab, so the lens and the Settings row read again. */
export const usePortraitFovSwitch = create<{ flips: number }>(() => ({ flips: 0 }))

function flipped(): void {
  usePortraitFovSwitch.setState((s) => ({ flips: s.flips + 1 }))
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(PORTRAIT_FOV_PREFIX)) flipped() })
}

/** A whole number of degrees across within the slider's ends, or null for anything else. */
export function parseAcross(text: string | null | undefined): number | null {
  if (text == null || !/^\s*\d+(\.\d+)?\s*$/.test(text)) return null
  const n = Math.round(Number(text))
  return Number.isFinite(n) ? Math.min(PORTRAIT_FOV_MAX, Math.max(PORTRAIT_FOV_MIN, n)) : null
}

/** The angle across `?fov=NN` asks for in `search`, or null when it asks for none. */
export function urlAcross(search: string): number | null {
  try { return parseAcross(new URLSearchParams(search).get(PORTRAIT_FOV_PARAM)) } catch { return null }
}

/** The address's override, read once as the module loads; cleared by any change in Settings. */
let override: number | null = typeof location !== 'undefined' ? urlAcross(location.search) : null

function identity(): string {
  return useCyberspace.getState().identity.pubkey
}

/** The angle across `pubkey` chose, or null when it made no choice. The address's override is not counted. */
export function storedAcrossFor(pubkey: string): number | null {
  if (unsaved.has(pubkey)) return unsaved.get(pubkey) ?? null
  return parseAcross(kvGet(PORTRAIT_FOV_PREFIX + pubkey))
}

/** The angle across in use for `pubkey`: the address's override, else its choice, else null (FOV). */
export function acrossFor(pubkey: string): number | null {
  return override ?? storedAcrossFor(pubkey)
}

/** The angle across in use for the identity on screen, or null. */
export function portraitAcross(): number | null {
  return acrossFor(identity())
}

/** Choose `across` degrees for `pubkey` (the identity on screen), or null to go back to FOV; ends the address's override. */
export function setPortraitAcross(across: number | null, pubkey: string = identity()): void {
  const value = across === null ? NO_CHOICE : String(parseAcross(String(across)) ?? NO_CHOICE)
  const kept = parseAcross(value)
  const key = PORTRAIT_FOV_PREFIX + pubkey
  override = null
  try { kvSet(key, value) } catch { /* refused: kept below */ }
  if (kvGet(key) === value) unsaved.delete(pubkey)
  else unsaved.set(pubkey, kept)
  flipped()
}

/** The angle across in use for the identity on screen, drawn again on every change. */
export function usePortraitAcross(): number | null {
  const pubkey = useCyberspace((s) => s.identity.pubkey)
  usePortraitFovSwitch((s) => s.flips)
  return acrossFor(pubkey)
}

/**
 * The vertical angle the main view's camera takes: FOV on TV, on a screen as
 * wide as tall or wider, or with no angle across chosen; otherwise the one
 * that gives `across` degrees across at `aspect` (width over height).
 */
export function lensFov(across: number | null, aspect: number, tv: boolean): number {
  if (tv || across === null || !(aspect > 0) || aspect >= 1) return FOV
  return verticalFov(across, aspect)
}

/** The vertical angle the lens last gave the main view's camera (FOV until it runs). */
let applied = FOV

/** The lens says what it gave the camera. */
export function noteLensFov(fov: number): void {
  applied = fov
}

/** The main view camera's vertical angle now, for framings worked out away from the camera (the tutorial's Earth). */
export function sceneFov(): number {
  return applied
}

/** For tests: forget refused choices and the address's override, or set the override as a page load with `search` would. */
export function resetPortraitFov(search = ''): void {
  unsaved.clear()
  override = urlAcross(search)
  applied = FOV
}
