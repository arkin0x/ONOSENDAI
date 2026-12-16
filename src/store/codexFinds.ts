/**
 * codexFinds.ts - what your chain proves for the CODEX (lib/codex.ts readFinds), read while the CODEX is open.
 *
 * Reading a nebula tier is a terrain K per place stood (four SHA-256 each), so a long chain (the owner's is past
 * 20,000 moves) is read a slice at a time, yielding between slices, and never before the CODEX is first opened. What
 * was read is kept for the page per identity: a chain that grew is read only from where it was left, and one that
 * changed under it (a take-back, a switch) is read again from the start. Nothing is written anywhere.
 */

import { create } from 'zustand'
import type { ActionEvent } from '../lib/events'
import { emptyFinds, findsFit, readFinds, type ChainFinds } from '../lib/codex'
import { yieldTask } from '../lib/hopStage'

/** Actions read between yields. */
export const SLICE = 400

interface CodexFindsState {
  /** Whose finds these are. */
  owner: string
  finds: ChainFinds
  /** The chain is still being read. */
  reading: boolean
}

export const useCodexFinds = create<CodexFindsState>(() => ({ owner: '', finds: emptyFinds(), reading: false }))

/** Per identity, what was read: kept across switches for the page. */
const kept = new Map<string, ChainFinds>()
/** Bumped on every new read, so a read overtaken stops. */
let run = 0

/** For tests: forget everything read. */
export function forgetCodexFinds(): void {
  kept.clear()
  run++
  useCodexFinds.setState({ owner: '', finds: emptyFinds(), reading: false })
}

/**
 * Bring `owner`'s finds up to `actions` (their chain as the store parses it): the rest read in slices, the store
 * updated after each, so entries fill in as they are proven. `kOf` for tests.
 */
export async function readCodexFinds(owner: string, actions: readonly ActionEvent[], kOf?: (coordHex: string) => number | null): Promise<void> {
  const mine = ++run
  let finds = kept.get(owner) ?? emptyFinds()
  if (!findsFit(finds, actions)) finds = emptyFinds()
  useCodexFinds.setState({ owner, finds, reading: !finds.stopped && finds.count < actions.length })
  while (!finds.stopped && finds.count < actions.length) {
    finds = readFinds(finds, actions, finds.count, finds.count + SLICE, kOf)
    kept.set(owner, finds)
    if (mine !== run) return
    useCodexFinds.setState({ owner, finds, reading: !finds.stopped && finds.count < actions.length })
    if (!finds.stopped && finds.count < actions.length) await yieldTask('codex')
    if (mine !== run) return
  }
  kept.set(owner, finds)
  useCodexFinds.setState({ owner, finds, reading: false })
}
