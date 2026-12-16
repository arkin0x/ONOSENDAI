/**
 * codexFinds.ts - what your chain proves for the CODEX (lib/codex.ts readFinds), read while the CODEX is open.
 *
 * Reading a nebula tier is a terrain K per place stood (four SHA-256 each), so a long chain (the owner's is past
 * 20,000 moves) is read in small steps on a frame budget (lib/hopStage.ts frameBudget: the thread is given back once
 * FRAME_MS of reading have gone, so a frame is drawn on a phone as well), and only while the CODEX is open: closing
 * the Bag stops the read (stopCodexFinds) and opening it again goes on from where it stopped. The store hears what
 * is proven at most once a SHOW_MS, so the tiles are not drawn again every frame. What was read is kept for the page
 * per identity: a chain that grew is read only from where it was left, and one that changed under it (a take-back, a
 * switch) is read again from the start. Nothing is written anywhere.
 */

import { create } from 'zustand'
import type { ActionEvent } from '../lib/events'
import { emptyFinds, findsFit, readFinds, type ChainFinds } from '../lib/codex'
import { frameBudget, yieldTask } from '../lib/hopStage'

/** Actions read in one step, between looks at the frame budget. */
export const STEP = 16
/** Reading the chain keeps the thread at most this long at a time. */
export const FRAME_MS = 8
/** The store is told what is proven at most this often while reading. */
export const SHOW_MS = 250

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
  useCodexFinds.setState({ owner, finds, reading: more() })
  let shown = performance.now()
  const pause = frameBudget(FRAME_MS, async () => {
    if (performance.now() - shown >= SHOW_MS) { useCodexFinds.setState({ owner, finds, reading: true }); shown = performance.now() }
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
  useCodexFinds.setState({ owner, finds, reading: false })
}
