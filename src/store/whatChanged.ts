/**
 * whatChanged.ts - how a returning player learns there are only MAIN and VIEW (PROPOSAL-v2.md section 6 and phase 7;
 * the owner's option C, both).
 *
 * The card: on the first load after the mode update, an identity that has played before (it has a chain, or a
 * finished or skipped tutorial) sees WHAT CHANGED once, three short lines with their keys; dismissed, it never shows
 * again for that npub. New players never see it (the tutorial teaches them), nor the tour (the teaching list:
 * store/modeOrder.ts customModesApply). Cyberspace TV and the /demo tour are off the teaching list, so the card and the
 * hints wait for them by name, and are looked at again when they end.
 *
 * The in-place hints, each once per npub, fading after first use, in the line over the hotbar (useTerrain's message
 * slot, so a hint never moves anything):
 *   - after the card, in MAIN: TAB · VIEW (keys), TAP VIEW TO LOOK AROUND (a finger); seen once VIEW opens;
 *   - (no HOP hint: removed by the owner, 2026-12-09);
 *   - the old keys (H, B, T, Y) answer once already (store/viewToggle.ts oldKeyAnswer), the "past 16" line's job.
 * The words are drafts for the owner to edit.
 *
 * A first arrival who closes the tutorial's welcome with its ✕ (owner, 2026-12-11; tutorial/decline.ts) has the
 * card and the hints marked seen there (tourTaught): a new player has nothing that changed to be told, though the
 * skipped run makes it "returning" here. And the card waits while such a player has no chain (tutorial/gate.ts
 * tutorialDeclined), in case that mark was not kept. A player with a chain who skips, or closes a welcome they opened
 * on purpose, is returning and gets the card as ever.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { readProgress, tutorialDeclined } from '../tutorial/gate'
import { useCyberspace } from './useCyberspace'
import { customModesApply } from './modeOrder'
import { currentPadMode } from './padMode'
import { useTerrain } from './useTerrain'
import { useHopHold } from './hopHold'
import { fingerInput } from '../hooks/useFingerInput'
import { useTv } from './useTv'
import { isTourKey, useDemo } from './useDemo'

/** The card's seen flag, per npub. */
export const CHANGED_PREFIX = 'onosendai:changed:'
/** The hints seen, per npub: a JSON list of hint ids. */
export const HINTS_PREFIX = 'onosendai:hints:'

export type HintId = 'view' | 'hop'

/** The card's lines: the words, and the keys or buttons under them, for keys and for a finger. */
export const CHANGED_ROWS: ReadonlyArray<{ icon: 'box' | 'eye' | 'crosshair'; keys: [string, string]; finger: [string, string] }> = [
  { icon: 'box', keys: ['You walk and build here.', 'E place · Q mine · I inventory'], finger: ['You walk and build here.', 'PLACE, SMASH, SURVEY and the hotbar.'] },
  { icon: 'eye', keys: ['TAB or VIEW to look around.', 'SCAN and far placing are there too.'], finger: ['VIEW to look around.', 'SCAN and far placing are there too.'] },
  { icon: 'crosshair', keys: ['Hold ENTER in VIEW to hop.', 'Let go early and nothing happens.'], finger: ['Hold HOP HERE in VIEW to hop.', 'Let go early and nothing happens.'] },
]

export const HINT_WORDS: Record<HintId, { keys: string; finger: string }> = {
  view: { keys: 'TAB · VIEW', finger: 'TAP VIEW TO LOOK AROUND' },
  hop: { keys: 'HOLD ENTER · HOP', finger: 'HOLD HOP HERE TO HOP' },
}

/** Whether `pubkey` has played before: a chain of its own, or a tutorial it finished or skipped. */
export function returningPlayer(pubkey: string, chainLength: number): boolean {
  if (chainLength > 0) return true
  const p = readProgress(pubkey)
  return p?.ended === 'finished' || p?.ended === 'skipped'
}

/** Whether the card is for the identity on screen now. */
export function changedCardDue(): boolean {
  const cs = useCyberspace.getState()
  const pubkey = cs.identity.pubkey
  if (!pubkey || !customModesApply() || useTv.getState().on || useDemo.getState().active) return false
  if (kvGet(CHANGED_PREFIX + pubkey) === '1' || (cs.events.length === 0 && tutorialDeclined(pubkey))) return false
  return returningPlayer(pubkey, cs.events.length)
}

function seenHints(pubkey: string): HintId[] {
  try {
    const v = JSON.parse(kvGet(HINTS_PREFIX + pubkey) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((h): h is HintId => h === 'view' || h === 'hop') : []
  } catch { return [] }
}

/** Mark a hint seen for the identity on screen: it never shows again. */
export function markHint(id: HintId): void {
  const pubkey = useCyberspace.getState().identity.pubkey
  if (!pubkey) return
  const seen = seenHints(pubkey)
  if (!seen.includes(id)) kvSet(HINTS_PREFIX + pubkey, JSON.stringify([...seen, id]))
}

interface ChangedState {
  /** The card is up. */
  open: boolean
  /** Dismiss the card for good (its ✕, Escape, or its OK). */
  dismiss: () => void
}

export const useWhatChanged = create<ChangedState>((set) => ({
  open: false,
  dismiss: () => {
    const pubkey = useCyberspace.getState().identity.pubkey
    if (pubkey) kvSet(CHANGED_PREFIX + pubkey, '1')
    set({ open: false })
    // The first hint follows the card, where you stand.
    queueMicrotask(offerHints)
  },
}))

/** The words for a hint on this device. */
export function hintWords(id: HintId): string {
  return fingerInput() ? HINT_WORDS[id].finger : HINT_WORDS[id].keys
}

/** The card and both hints marked seen for the identity on screen: it learned the modes as they are now. */
export function tourTaught(): void {
  const pubkey = useCyberspace.getState().identity.pubkey
  if (!pubkey) return
  kvSet(CHANGED_PREFIX + pubkey, '1')
  markHint('view')
  markHint('hop')
}

/** Show the hint that matters now, if it has not been seen: only past the tour, after the card. */
export function offerHints(): void {
  const cs = useCyberspace.getState()
  const pubkey = cs.identity.pubkey
  if (!pubkey || !customModesApply() || useTv.getState().on || useDemo.getState().active || useWhatChanged.getState().open || kvGet(CHANGED_PREFIX + pubkey) !== '1') return
  const seen = seenHints(pubkey)
  const mode = currentPadMode()
  const st = useTerrain.getState()
  // No HOP hint in VIEW: the owner removed it (2026-12-09, "cartoony"); HOP HERE says what it does.
  if (mode === 'terrain' && !seen.includes('view') && st.message === null) st.say(hintWords('view'))
}

/**
 * Open the card when it is due and keep the hints going. Returns what stops it (App). The card waits for the chain
 * (its length says returning) a short while after each identity appears, so a chain still loading is not "new".
 */
export function watchWhatChanged(waitMs = 4000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const consider = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; if (changedCardDue()) useWhatChanged.setState({ open: true }); else offerHints() }, waitMs)
  }
  consider()
  let lastMode = currentPadMode()
  // First use: VIEW open is the VIEW hint's (however it opened); a hop held is the hop hint's.
  const modeMaybeChanged = (): void => {
    const mode = currentPadMode()
    if (mode === lastMode) return
    lastMode = mode
    if (mode === 'view') markHint('view')
    offerHints()
  }
  const offs = [
    useCyberspace.subscribe((s, prev) => {
      if (s.identity.pubkey !== prev.identity.pubkey) { useWhatChanged.setState({ open: false }); consider(); return }
      if (s.events.length !== prev.events.length && prev.events.length === 0) consider()
      if (s.cursor !== prev.cursor && currentPadMode() === 'view') offerHints()
      modeMaybeChanged()
    }),
    useTerrain.subscribe((t, prev) => { if (t.active !== prev.active) modeMaybeChanged() }),
    useHopHold.subscribe((h, prev) => { if (h.phase === 'holding' && prev.phase !== 'holding') markHint('hop') }),
    // TV over: the card it held back, or the hint for where TV left you.
    useTv.subscribe((t, prev) => { if (prev.on && !t.on) consider() }),
    // The /demo tour over: the same, except for a key the tour made itself (store/useDemo.ts isTourKey), whose only
    // history is the tour: it learned MAIN, VIEW and HOP HERE there, so nothing changed for it.
    useDemo.subscribe((d, prev) => {
      if (!prev.active || d.active) return
      if (isTourKey()) tourTaught()
      consider()
    }),
  ]
  return () => {
    if (timer) clearTimeout(timer)
    for (const off of offs) off()
  }
}
