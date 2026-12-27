/**
 * codexBack.ts - the way back to the CODEX from something it showed in the world (owner, 2026-12-27: "i dont like how
 * choosing orbit or route on a well or sprite from the codex takes me out of the codex with no way to get back to where
 * i was").
 *
 * A WELLS row's VIEW WELL and ORBIT (terrain/BagCodexWells.tsx), and a sprite card's VIEW and ROUTE when the card was
 * opened from the CODEX (hud/SpriteModal.tsx), close the bag and open a VIEW. Each takes note of where the CODEX was
 * first (`codexPlace`: its section, how far its list was scrolled, the sprite card open over it) and, once its VIEW is
 * up, hands that note here with the VIEW's label (`keepCodexPlace`). While that VIEW lasts, CODEX
 * (hud/CodexBackButton.tsx), Escape and the device's back all go back (`backToCodex`): the VIEW ends as RETURN ends it,
 * and the bag opens on the CODEX as it was, the same section, the list where it was, the card open again. The VIEW
 * ending any other way (closed, or anything else looked at) lets the note go.
 *
 * The device's back has an entry of its own in the page's history while the note is kept, at the same address, so back
 * goes to the CODEX rather than off the page; the note let go another way takes its entry back off. Nothing is
 * published.
 */

import { create } from 'zustand'
import type { CodexSection } from '../lib/codex'
import { useCyberspace } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { returnToAvatar } from '../store/viewToggle'
import { openSpriteCard, useSpriteCard } from '../hud/spriteOffer'
import { showTab, useBagOpen } from './bagOpen'
import { openBagOn } from './openBag'

/**
 * Where the CODEX was: its section, how far its list was scrolled (and the bag's body round it, which is what scrolls
 * where the list is drawn at its full height, a phone on its side), the sprite card open over it, whether it came from
 * the menu.
 */
export interface CodexPlace {
  section: CodexSection
  scroll: number
  outer: number
  card: string | null
  menuBack: boolean
}

/** A place kept while the VIEW of `label` lasts; `entry` is its entry in the page's history. */
export interface CodexBack extends CodexPlace {
  label: string
  entry: string
}

export const useCodexBack = create<{ back: CodexBack | null }>(() => ({ back: null }))

/** The section the CODEX shows, as it tells it (terrain/BagCodex.tsx). */
let shownSection: CodexSection = 'ground'

export function noteCodexSection(section: CodexSection): void {
  shownSection = section
}

/** What scrolls: an element's scrollTop, and the element round it that scrolls too (absent in tests). */
export interface Scrolls {
  scrollTop: number
  closest?: (selector: string) => Scrolls | null
}

/** The section's scrolling list on screen (each section's list is given this as its ref), or null. */
let list: Scrolls | null = null

export function codexList(el: Scrolls | null): void {
  list = el
}

/** The list on screen now, and the bag's body round it. */
export function codexScrollers(): { list: Scrolls | null; outer: Scrolls | null } {
  return { list, outer: list?.closest?.('.terrain-sheet__body') ?? null }
}

/** The CODEX opened at `place`: its list, and the bag's body round it, scrolled where they were (terrain/BagCodex.tsx). */
export function scrollCodexBack(place: CodexPlace): void {
  const { list: l, outer } = codexScrollers()
  if (outer && place.outer > 0) outer.scrollTop = place.outer
  if (l && place.scroll > 0) l.scrollTop = place.scroll
}

/** Where the CODEX is now, when the bag is open on it; null otherwise (the gravity chip's DETAILS, a card from the scene). */
export function codexPlace(): CodexPlace | null {
  if (!useTerrain.getState().sheet || useBagOpen.getState().tab !== 'codex') return null
  const { list: l, outer } = codexScrollers()
  return { section: shownSection, scroll: l?.scrollTop ?? 0, outer: outer?.scrollTop ?? 0, card: useSpriteCard.getState().id, menuBack: useBagOpen.getState().menuBack }
}

const STATE_KEY = 'onosendaiCodexBack'
/** This page load's own: the browser keeps an entry's state over a reload, and an entry of an earlier load is not ours. */
const LOAD = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
let entries = 0

/** The page's history, as much of it as this uses. */
export type CodexHistory = Pick<History, 'state' | 'pushState' | 'back'>

let historyForTest: CodexHistory | null | undefined
const pageHistory = (): CodexHistory | null => (historyForTest !== undefined ? historyForTest : typeof window === 'undefined' ? null : window.history ?? null)

/** For tests: a history of their own (null: none; undefined: the page's again). */
export function setCodexHistoryForTest(h: CodexHistory | null | undefined): void {
  historyForTest = h
}
const ours = (entry: string | null): boolean => entry !== null && (pageHistory()?.state as Record<string, unknown> | null)?.[STATE_KEY] === entry

/** Our entry in the page's history, pushed and not yet taken off (null: none). */
let pushed: string | null = null
/** Our entry being taken off: back() lands a moment later, and its popstate is not a way back. */
let leaving: string | null = null
/** An entry to push once the one being taken off has gone (a push before the back lands would be lost under it). */
let toPush: string | null = null

function push(entry: string): void {
  // Ours alone: another's marker (a /C/ link's, TV's, the tour's) copied up here would have it step back off ours.
  try { pageHistory()?.pushState({ [STATE_KEY]: entry }, ''); pushed = entry } catch { pushed = null /* no history here: the button and Escape still go back */ }
}

function takeOff(entry: string): void {
  pushed = null
  leaving = entry
  try { pageHistory()?.back() } catch { leaving = null }
}

/** The VIEW of `label` is up, opened from the CODEX at `place`: kept while it lasts. Nothing when it was not (place null) or is not up. */
export function keepCodexPlace(place: CodexPlace | null, label: string): void {
  if (!place) return
  const f = useCyberspace.getState().focus
  if (!f || f.view !== true || f.label !== label) return
  // One entry while places follow one another (a place let go a moment ago leaves its entry for the next): no new one.
  let entry = pushed !== null && ours(pushed) ? pushed : toPush
  if (entry === null) {
    entry = `${LOAD}:${++entries}`
    if (leaving !== null) toPush = entry
    else push(entry)
  }
  useCodexBack.setState({ back: { ...place, label, entry } })
}

/**
 * The place let go (its VIEW over): its history entry taken back off a moment later, so the device's back is as it
 * was, unless another place has taken the entry on by then.
 */
function letGo(): void {
  if (!useCodexBack.getState().back) return
  useCodexBack.setState({ back: null })
  setTimeout(() => {
    if (useCodexBack.getState().back !== null) return
    if (toPush !== null) { toPush = null; return }
    if (pushed !== null && ours(pushed)) takeOff(pushed)
  }, 0)
}

/** What waits for the CODEX to open: its place, taken as it opens (terrain/BagCodex.tsx). */
let waiting: { place: CodexPlace; at: number } | null = null

/**
 * The place to open the CODEX at, as it opens (read, not taken: in development React mounts it twice); none past a
 * moment, so a later opening is a plain one.
 */
export function codexPlaceWaiting(nowMs: number = Date.now()): CodexPlace | null {
  return waiting && nowMs - waiting.at < WAITS_MS ? waiting.place : null
}

/** How long the place waits for the CODEX to open, ms. */
const WAITS_MS = 1500

/** CODEX, Escape, or the device's back: the VIEW ends, and the bag opens on the CODEX where it was. */
export function backToCodex(): void {
  const b = useCodexBack.getState().back
  if (!b) return
  useCodexBack.setState({ back: null })
  toPush = null
  // From the button or Escape the entry is taken off here, and its back heard as ours.
  if (ours(b.entry)) takeOff(b.entry)
  else pushed = null
  reopenCodex(b)
}

function reopenCodex(b: CodexPlace): void {
  returnToAvatar()
  // After the moment MAIN takes to come back (which shuts the bag), as a placement's way back does (terrain/openBag.ts reopenBag).
  setTimeout(() => {
    waiting = { place: b, at: Date.now() }
    openBagOn('codex')
    if (b.menuBack) useBagOpen.setState({ menuBack: true })
    if (b.card) openSpriteCard(b.card)
    // In development React mounts the bag twice (StrictMode, boot.tsx), and the first unmount puts the next opening back
    // on MINING (terrain/TerrainView.tsx BagCard): the CODEX again, a moment on, unless the bag was closed.
    setTimeout(() => {
      if (!useTerrain.getState().sheet || useBagOpen.getState().tab === 'codex') return
      showTab('codex')
      if (b.menuBack) useBagOpen.setState({ menuBack: true })
    }, 0)
  }, 0)
}

/** The device's back over the entry: the way back, unless it is letGo or backToCodex taking the entry off. Exported for tests. */
export function onCodexPop(): void {
  if (leaving !== null) {
    leaving = null
    // A place kept while that back was on its way: its entry now.
    if (toPush !== null) { const e = toPush; toPush = null; if (useCodexBack.getState().back?.entry === e) push(e) }
    return
  }
  const b = useCodexBack.getState().back
  if (!b || ours(b.entry)) return
  useCodexBack.setState({ back: null })
  pushed = null
  reopenCodex(b)
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('popstate', onCodexPop)

// The VIEW it was kept for is over, or something else is looked at: the place goes with it.
useCyberspace.subscribe((s) => {
  const b = useCodexBack.getState().back
  if (!b) return
  if (!s.focus || s.focus.view !== true || s.focus.label !== b.label) letGo()
})

/** For tests: nothing kept, nothing waiting. */
export function resetCodexBack(): void {
  useCodexBack.setState({ back: null })
  list = null
  waiting = null
  pushed = null
  leaving = null
  toPush = null
}
