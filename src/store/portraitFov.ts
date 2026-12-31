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
 * With no choice made the view upright is as wide as this screen allows, the
 * top of the slider (owner, 2026-12-06: "I have the new FOV maxed out on my
 * phone and it makes portrait play feel great", then "yes, max fov in
 * portrait"). RESET goes back there.
 *
 * | Case | Camera |
 * |---|---|
 * | No choice made, screen taller than wide | the widest this screen allows, the slider's top (defaultAcross) |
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
import { FOV, FOV_VERTICAL_MAX, FOV_VERTICAL_MIN, acrossFov, verticalFov } from '../scene/camera'

/** The record's prefix; the pubkey follows. */
export const PORTRAIT_FOV_PREFIX = 'onosendai:portrait-fov:'

/**
 * The widest ends the slider ever has, and its step, degrees across. On a
 * given screen it runs only as far as the camera can go there
 * (acrossRange): the vertical angle stays between FOV_VERTICAL_MIN and
 * FOV_VERTICAL_MAX, which on a 412 by 915 phone is 25 to 76 across.
 */
export const PORTRAIT_FOV_MIN = 25
export const PORTRAIT_FOV_MAX = 100
export const PORTRAIT_FOV_STEP = 1

/**
 * The lowest choice kept, degrees across: below PORTRAIT_FOV_MIN, for a
 * screen so narrow that FOV's look is under 25 across (a folding phone's
 * outer screen, about 23), where the slider starts at FOV's look instead.
 */
export const PORTRAIT_FOV_FLOOR = 10

/** The address parameter that sets the angle across for a quick test. */
export const PORTRAIT_FOV_PARAM = 'fov'

/** What RESET writes: no choice, so the camera takes the default (defaultAcross upright, FOV otherwise). */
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

/** A whole number of degrees across between PORTRAIT_FOV_FLOOR and PORTRAIT_FOV_MAX, or null for anything else. */
export function parseAcross(text: string | null | undefined): number | null {
  if (text == null || !/^\s*\d+(\.\d+)?\s*$/.test(text)) return null
  const n = Math.round(Number(text))
  return Number.isFinite(n) ? Math.min(PORTRAIT_FOV_MAX, Math.max(PORTRAIT_FOV_FLOOR, n)) : null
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

/** The angle across in use for `pubkey`: the address's override, else its choice, else null (no choice: the default). */
export function acrossFor(pubkey: string): number | null {
  return override ?? storedAcrossFor(pubkey)
}

/** The angle across in use for the identity on screen, or null. */
export function portraitAcross(): number | null {
  return acrossFor(identity())
}

/** Choose `across` degrees for `pubkey` (the identity on screen), or null to go back to the default; ends the address's override. */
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
 * The vertical angle the main view's camera takes: FOV on TV or on a screen
 * as wide as tall or wider; otherwise the one that gives `across` degrees
 * across at `aspect` (width over height), and with no angle across chosen
 * (null) the widest this screen allows (defaultAcross).
 */
export function lensFov(across: number | null, aspect: number, tv: boolean): number {
  if (tv || !(aspect > 0) || aspect >= 1) return FOV
  return verticalFov(across ?? defaultAcross(aspect), aspect)
}

/** The screen's shape held upright, its short side over its long side, from a width and height; 9 by 19.5 when either is unknown. */
export function uprightOf(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 9 / 19.5
  return Math.min(width, height) / Math.max(width, height)
}

/**
 * The slider's ends on a screen of `upright` shape (short side over long),
 * whole degrees across: no lower than the narrowest vertical angle gives
 * there, and within PORTRAIT_FOV_MIN (or FOV's look, where that is
 * lower) and PORTRAIT_FOV_MAX, rounded to whole degrees. Every whole angle from one end
 * to the other is one the camera really gets (to within half a degree at
 * the ends), so no stretch of the slider is dead and the number beside it
 * always matches where it sits. FOV's look always lies
 * inside, since FOV lies between the two vertical limits.
 */
export function acrossRange(upright: number): { min: number; max: number } {
  const low = Math.min(PORTRAIT_FOV_MIN, Math.round(acrossFov(FOV, upright)))
  const min = Math.max(low, Math.round(acrossFov(FOV_VERTICAL_MIN, upright)))
  const max = Math.min(PORTRAIT_FOV_MAX, Math.round(acrossFov(FOV_VERTICAL_MAX, upright)))
  return { min, max: Math.max(min, max) }
}

/**
 * The angle across with no choice made on a screen of `upright` shape (short
 * side over long): the top of the slider there (acrossRange), the same as
 * dragging it all the way up.
 */
export function defaultAcross(upright: number): number {
  return acrossRange(upright).max
}

/** The vertical angle `across` (or no choice, null: defaultAcross) gives on a screen of `upright` shape. */
export function uprightVertical(across: number | null, upright: number): number {
  return verticalFov(across ?? defaultAcross(upright), upright)
}

/**
 * What the camera really gets on a screen of `upright` shape, whole degrees:
 * the angle across and the angle from top to bottom. A choice past what this
 * screen can show is held at its edge, and this says the held angle, not the
 * one asked for.
 */
export function realAngles(across: number | null, upright: number): { across: number; tall: number } {
  const tall = uprightVertical(across, upright)
  return { across: Math.round(acrossFov(tall, upright)), tall: Math.round(tall) }
}

/** The scene canvas's size in CSS pixels, as the lens last saw it (0 by 0 until it runs). Read with getState() after subscribing, as usePortraitAcross does, so a render away from the page reads it too. */
export const useSceneSize = create<{ width: number; height: number }>(() => ({ width: 0, height: 0 }))

/** The lens says the scene canvas's size. */
export function noteSceneSize(width: number, height: number): void {
  const s = useSceneSize.getState()
  if (s.width !== width || s.height !== height) useSceneSize.setState({ width, height })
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

/** The window's width over its height, for the same framings; 1 where there is no window. */
export function sceneAspect(): number {
  if (typeof window === 'undefined' || !(window.innerHeight > 0)) return 1
  return window.innerWidth / window.innerHeight
}

/** For tests: forget refused choices and the address's override, or set the override as a page load with `search` would. */
export function resetPortraitFov(search = ''): void {
  unsaved.clear()
  override = urlAcross(search)
  applied = FOV
  useSceneSize.setState({ width: 0, height: 0 })
}
