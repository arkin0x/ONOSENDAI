/**
 * modeHints.ts - how a returning player learns there are only MAIN and VIEW (PROPOSAL-v2.md section 6 and phase 7).
 *
 * The in-place hints, each once per npub, fading after first use, in the line over the hotbar (useTerrain's message
 * slot, so a hint never moves anything), for an identity that has played before (it has a chain, or a finished or
 * skipped tutorial):
 *   - in MAIN: TAB · VIEW (keys), TAP VIEW TO LOOK AROUND (a finger); seen once VIEW opens;
 *   - (no HOP hint: removed by the owner, 2026-12-09);
 *   - the old keys (H, B, T, Y) answer once already (store/viewToggle.ts oldKeyAnswer), the "past 16" line's job.
 * New players never get them (the tutorial teaches them), nor the tour (the teaching list: store/modeOrder.ts
 * customModesApply). Cyberspace TV and the /demo tour are off the teaching list, so the hints wait for them by name,
 * and are looked at again when they end. The words are drafts for the owner to edit.
 *
 * The WHAT CHANGED card that once came before them is gone (owner, 2026-12-11: no player should ever see it again).
 * Its seen flag (`onosendai:changed:<pubkey>`) stays on disk untouched, just unread.
 *
 * A first arrival who closes the tutorial's welcome with its ✕ (owner, 2026-12-11; tutorial/decline.ts) has the
 * hints marked seen there (tourTaught): a new player has nothing that changed to be told, though the skipped run makes
 * it "returning" here. And the hints wait while such a player has no chain (tutorial/gate.ts tutorialDeclined), in
 * case that mark was not kept. A player with a chain who skips, or closes a welcome they opened on purpose, is
 * returning and gets the hints as ever.
 */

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

/** The hints seen, per npub: a JSON list of hint ids. */
export const HINTS_PREFIX = 'onosendai:hints:'

export type HintId = 'view' | 'hop'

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

/** Whether the hints are for `pubkey`: a returning player, not a first arrival who said no to the tutorial and has no chain. */
export function hintsFor(pubkey: string, chainLength: number): boolean {
  if (chainLength === 0 && tutorialDeclined(pubkey)) return false
  return returningPlayer(pubkey, chainLength)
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

/** The words for a hint on this device. */
export function hintWords(id: HintId): string {
  return fingerInput() ? HINT_WORDS[id].finger : HINT_WORDS[id].keys
}

/** Both hints marked seen for the identity on screen: it learned the modes as they are now. */
export function tourTaught(): void {
  if (!useCyberspace.getState().identity.pubkey) return
  markHint('view')
  markHint('hop')
}

/** Show the hint that matters now, if it has not been seen: only past the tour, for a returning player. */
export function offerHints(): void {
  const cs = useCyberspace.getState()
  const pubkey = cs.identity.pubkey
  if (!pubkey || !customModesApply() || useTv.getState().on || useDemo.getState().active || !hintsFor(pubkey, cs.events.length)) return
  const seen = seenHints(pubkey)
  const mode = currentPadMode()
  const st = useTerrain.getState()
  // No HOP hint in VIEW: the owner removed it (2026-12-09, "cartoony"); HOP HERE says what it does.
  if (mode === 'terrain' && !seen.includes('view') && st.message === null) st.say(hintWords('view'))
}

/**
 * Keep the hints going. Returns what stops it (App). The first look waits for the chain (its length says returning)
 * a short while after each identity appears, so a chain still loading is not "new".
 */
export function watchModeHints(waitMs = 4000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const consider = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; offerHints() }, waitMs)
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
      if (s.identity.pubkey !== prev.identity.pubkey) { consider(); return }
      if (s.events.length !== prev.events.length && prev.events.length === 0) consider()
      if (s.cursor !== prev.cursor && currentPadMode() === 'view') offerHints()
      modeMaybeChanged()
    }),
    useTerrain.subscribe((t, prev) => { if (t.active !== prev.active) modeMaybeChanged() }),
    useHopHold.subscribe((h, prev) => { if (h.phase === 'holding' && prev.phase !== 'holding') markHint('hop') }),
    // TV over: the hint for where TV left you.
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
