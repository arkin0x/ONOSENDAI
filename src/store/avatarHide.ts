/**
 * avatarHide.ts: the avatars you have hidden from view (owner, 2026-12-09,
 * item #14: "per-avatar hide toggles, replacing the planned settings
 * toggle ... each avatar in the 'in this sector' chip gets a toggle that
 * hides it from view. There is also a master toggle that hides them all. An
 * avatar in your target panel still appears even if muted here.").
 *
 * Hidden is someone untargeted in the sector: their body in the scene
 * (scene/PresenceAvatars.tsx) and their HUD marker (hud/Targets.tsx, through
 * App's TargetsHere) are both left out. Someone you target, or follow, is
 * drawn by TargetAvatars or scene/Avatar and marked through the target list,
 * neither of which reads this: they always show. The sector chip still
 * counts and lists everyone hidden, so you can show them again.
 *
 * ONLY THIS DEVICE'S VIEW: nothing is published, and nobody is muted on
 * nostr (store/useMutes is the block list, a different thing).
 *
 * The choice is `all` plus `except`: with `all` off, `except` is who is
 * hidden; with `all` on (the master toggle), everyone is hidden but `except`,
 * so someone arriving later is hidden too. Flipping the master starts a clean
 * list either way.
 *
 * KEPT PER IDENTITY IN INDEXEDDB (owner, 2026-11-19: "all local data per
 * npub, in IndexedDB"): one record per pubkey, `onosendai:avatar-hide:<pubkey>`,
 * through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES), read
 * synchronously from memory. Switching identity reads that identity's own
 * record and deletes nothing.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { useCyberspace } from './useCyberspace'

/** The record's prefix; the pubkey follows. */
export const AVATAR_HIDE_PREFIX = 'onosendai:avatar-hide:'

/** The most pubkeys kept in `except`, the newest kept: a list that cannot grow without end. */
export const AVATAR_HIDE_KEPT = 500

/** One identity's choice. */
export interface HideChoice {
  /** The master toggle: everyone hidden but `except`. */
  all: boolean
  /** Hidden ones while `all` is off; shown ones while it is on. Oldest first. */
  except: readonly string[]
}

/** Nobody hidden: no record, or one that cannot be read. */
export const SHOW_ALL: HideChoice = { all: false, except: [] }

const HEX64 = /^[0-9a-f]{64}$/

/** A record's text as a choice; anything unreadable is SHOW_ALL. */
export function parseHide(raw: string | null): HideChoice {
  if (!raw) return SHOW_ALL
  try {
    const v = JSON.parse(raw) as { all?: unknown; except?: unknown }
    if (!v || typeof v !== 'object') return SHOW_ALL
    const except = Array.isArray(v.except) ? v.except.filter((k): k is string => typeof k === 'string' && HEX64.test(k)) : []
    return { all: v.all === true, except: [...new Set(except)].slice(-AVATAR_HIDE_KEPT) }
  } catch {
    return SHOW_ALL
  }
}

/** A choice as its record's text. */
export function serializeHide(c: HideChoice): string {
  return JSON.stringify({ all: c.all, except: c.except })
}

/** Whether `pubkey` is hidden under `c`. */
export function hiddenIn(c: HideChoice, pubkey: string): boolean {
  return c.all !== c.except.includes(pubkey)
}

/**
 * Whether `pubkey` is really out of view under `c`: hidden, and neither a
 * target nor the avatar you follow, which always show (owner, 2026-12-09:
 * "an avatar in your target panel still appears even if muted here").
 */
export function outOfView(c: HideChoice, pubkey: string, shown: { targets: Record<string, unknown>; focus?: string | null }): boolean {
  return hiddenIn(c, pubkey) && !shown.targets[pubkey] && shown.focus !== pubkey
}

/** `c` with `pubkey` hidden or shown, the newest kept when the list is full. */
export function withOne(c: HideChoice, pubkey: string, hide: boolean): HideChoice {
  if (hiddenIn(c, pubkey) === hide) return c
  const rest = c.except.filter((k) => k !== pubkey)
  // In `except` when it differs from the master: hidden with `all` off, shown with it on.
  const except = hide !== c.all ? [...rest, pubkey].slice(-AVATAR_HIDE_KEPT) : rest
  return { all: c.all, except }
}

/** The master toggle set: everyone hidden, or everyone shown, a clean list either way. */
export function withAll(hide: boolean): HideChoice {
  return { all: hide, except: [] }
}

/** Whether anyone at all could be hidden under `c`: false lets a reader skip filtering. */
export function hidesAny(c: HideChoice): boolean {
  return c.all || c.except.length > 0
}

/** Choices that did not read back once written (storage refused, or none at all): kept for this page's life. */
const unsaved = new Map<string, HideChoice>()

/** Ticks on every change, here or in another tab, so whatever reads it draws again. */
export const useAvatarHideTick = create<{ n: number }>(() => ({ n: 0 }))

function changed(): void {
  useAvatarHideTick.setState((s) => ({ n: s.n + 1 }))
}

// Another tab's change: kvStore hears it on its BroadcastChannel and dispatches a `storage` event for it here.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(AVATAR_HIDE_PREFIX)) changed() })
}

function identity(): string {
  return useCyberspace.getState().identity.pubkey
}

/** The last record read per pubkey and its choice: the same object while the text is the same, so a memo keyed on it holds. */
const parsed = new Map<string, { raw: string | null; choice: HideChoice }>()

/** `pubkey`'s choice: the stored one, or SHOW_ALL. */
export function hideChoiceFor(pubkey: string): HideChoice {
  const kept = unsaved.get(pubkey)
  if (kept) return kept
  const raw = kvGet(AVATAR_HIDE_PREFIX + pubkey)
  const last = parsed.get(pubkey)
  if (last && last.raw === raw) return last.choice
  const choice = parseHide(raw)
  parsed.set(pubkey, { raw, choice })
  return choice
}

/** Keep `c` as `pubkey`'s choice (the identity on screen by default), in IndexedDB. */
export function setHideChoice(c: HideChoice, pubkey: string = identity()): void {
  if (!pubkey) return
  const key = AVATAR_HIDE_PREFIX + pubkey
  const value = serializeHide(c)
  try { kvSet(key, value) } catch { /* refused: kept below */ }
  if (kvGet(key) === value) unsaved.delete(pubkey)
  else unsaved.set(pubkey, c)
  changed()
}

/** A row's eye: hide or show one avatar for the identity on screen. */
export function toggleAvatarHidden(target: string): void {
  const c = hideChoiceFor(identity())
  setHideChoice(withOne(c, target, !hiddenIn(c, target)))
}

/** The master eye: hide everyone, or show everyone again, for the identity on screen. */
export function toggleAllHidden(): void {
  setHideChoice(withAll(!hideChoiceFor(identity()).all))
}

/** The identity on screen's choice, kept current. */
export function useHideChoice(): HideChoice {
  const pubkey = useCyberspace((s) => s.identity.pubkey)
  useAvatarHideTick((s) => s.n)
  return hideChoiceFor(pubkey)
}

/** For tests: forget the choices whose write was refused, as a reload does. */
export function forgetAvatarHide(): void {
  unsaved.clear()
}
