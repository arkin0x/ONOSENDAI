/**
 * codexFinds.ts - what your chain proves for the CODEX (lib/codex.ts readFinds), read while the CODEX is open.
 *
 * Reading a nebula tier is a terrain K per place stood (four SHA-256 each), so a long chain (the owner's is past
 * 20,000 moves) is read in small steps on a frame budget (lib/hopStage.ts frameBudget: the thread is given back once
 * FRAME_MS of reading have gone, so a frame is drawn on a phone as well), and only while the CODEX is open: closing
 * the Bag stops the read (stopCodexFinds) and opening it again goes on from where it stopped. The store hears what
 * is proven at most once a SHOW_MS, so the tiles are not drawn again every frame. What was read is kept for the page
 * per identity: a chain that grew is read only from where it was left, and one that changed under it (a take-back, a
 * switch) is read again from the start.
 *
 * What is shown is that with what your earlier chains proved (store/codexPast.ts), so a derezz loses nothing (owner,
 * 2026-12-21). The chain a derezz retires is kept there as it goes (bankChain): the one thing here that is written.
 */

import { create } from 'zustand'
import type { ActionEvent } from '../lib/events'
import { emptyFinds, findsFit, readFinds, type ChainFinds } from '../lib/codex'
import { frameBudget, yieldTask } from '../lib/hopStage'
import { keepPast, landmarksOf, withPast } from './codexPast'
import { parsedActions, useCyberspace } from './useCyberspace'

/** Actions read in one step, between looks at the frame budget. */
export const STEP = 16
/** Reading the chain keeps the thread at most this long at a time. */
export const FRAME_MS = 8
/** The store is told what is proven at most this often while reading. */
export const SHOW_MS = 250

interface CodexFindsState {
  /** Whose finds these are. */
  owner: string
  /** The current chain's as far as it is read, with the earlier chains' (`count` and `lastId` are the current one's). */
  finds: ChainFinds
  /** The chain is still being read. */
  reading: boolean
}

export const useCodexFinds = create<CodexFindsState>(() => ({ owner: '', finds: emptyFinds(), reading: false }))

/** Per identity, what was read of the current chain alone: kept across switches for the page. */
const kept = new Map<string, ChainFinds>()
/** Bumped on every new read, so a read overtaken stops. */
let run = 0

/** For tests: forget everything read. */
export function forgetCodexFinds(): void {
  kept.clear()
  run++
  useCodexFinds.setState({ owner: '', finds: emptyFinds(), reading: false })
}

/** The CODEX closed (the Bag closed, or another tab): any read stops where it is; what it read is kept. */
export function stopCodexFinds(): void {
  run++
  if (useCodexFinds.getState().reading) useCodexFinds.setState({ reading: false })
}

/** For tests: the yield the read uses. */
export type YieldNow = () => Promise<void>
const realYield: YieldNow = () => yieldTask('codex')

/**
 * Bring `owner`'s finds up to `actions` (their chain as the store parses it): the rest read STEP actions at a time,
 * the thread given back once FRAME_MS have gone (frameBudget), the store told at most once a SHOW_MS and at the end,
 * so entries fill in as they are proven. `kOf` and `yieldNow` for tests.
 */
export async function readCodexFinds(owner: string, actions: readonly ActionEvent[], kOf?: (coordHex: string) => number | null, yieldNow: YieldNow = realYield): Promise<void> {
  const mine = ++run
  let finds = kept.get(owner) ?? emptyFinds()
  if (!findsFit(finds, actions)) finds = emptyFinds()
  const more = (): boolean => !finds.stopped && finds.count < actions.length
  useCodexFinds.setState({ owner, finds: withPast(owner, finds), reading: more() })
  let shown = performance.now()
  const pause = frameBudget(FRAME_MS, async () => {
    if (performance.now() - shown >= SHOW_MS) { useCodexFinds.setState({ owner, finds: withPast(owner, finds), reading: true }); shown = performance.now() }
    await yieldNow()
  })
  while (more()) {
    finds = readFinds(finds, actions, finds.count, finds.count + STEP, kOf)
    kept.set(owner, finds)
    if (!more()) break
    await pause()
    if (mine !== run) return
  }
  if (mine !== run) return
  useCodexFinds.setState({ owner, finds: withPast(owner, finds), reading: false })
}

/** More was kept of `owner`'s earlier chains: shown at once where the finds on show are theirs. */
export function showPastFinds(owner: string): void {
  if (useCodexFinds.getState().owner === owner) useCodexFinds.setState({ finds: withPast(owner, kept.get(owner) ?? emptyFinds()) })
}

/**
 * Keep what `owner`'s chain `actions` proved, now that it is not the one they are on: its landmarks before this
 * returns, then its nebula tiers on the CODEX's own frame budget, from where the CODEX had read to. The tiers proven
 * so far are kept at most once a SHOW_MS, so a page closed meanwhile loses only what was not read yet.
 */
export async function bankChain(owner: string, actions: readonly ActionEvent[], kOf?: (coordHex: string) => number | null, yieldNow: YieldNow = realYield): Promise<void> {
  const had = kept.get(owner)
  let finds = had && findsFit(had, actions) ? had : emptyFinds()
  const bank = (f: ChainFinds): void => { keepPast(owner, f); showPastFinds(owner) }
  bank(landmarksOf(actions))
  let bankedAt = performance.now()
  const pause = frameBudget(FRAME_MS, async () => {
    if (performance.now() - bankedAt >= SHOW_MS) { bank(finds); bankedAt = performance.now() }
    await yieldNow()
  })
  while (!finds.stopped && finds.count < actions.length) {
    finds = readFinds(finds, actions, finds.count, finds.count + STEP, kOf)
    await pause()
  }
  bank(finds)
}

let started = false

/** Watch for a chain left behind: the same identity on another chain (a derezz here or on another device). */
export function startCodexFinds(): void {
  if (started) return
  started = true
  useCyberspace.subscribe((s, p) => {
    if (s.genesisId === p.genesisId || !p.genesisId || p.events.length === 0 || s.identity.pubkey !== p.identity.pubkey) return
    // Never in the way of the derezz itself.
    try { void bankChain(p.identity.pubkey, parsedActions(p.events)).catch(() => {}) } catch { /* the relay's copy of its rides is read when the CODEX opens */ }
  })
}
