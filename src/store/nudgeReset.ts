/**
 * nudgeReset.ts - X in VIEW with NUDGE open: the scale back to 2^0, as a tap on the pad's 2^x (owner, 2026-12-20: "in
 * view mode, nudge panel open - X should reset the 2^x to 2^0").
 *
 * X is RECALL in VIEW, and STOP while something runs. With NUDGE open it is the scale's; RECALL is its button then, and X
 * again once NUDGE is shut. What X has to stop comes first, NUDGE open or not: a proof, a route, a HOSAKA job, a scan.
 * Region mode keeps its own X (the region back to one cell, store/useRegion.ts), and so does placing (the build cursor
 * home). At 2^0 already, X does nothing: a second press never takes the cursor home.
 *
 * One rule for the key (hooks/useKeyboard.ts) and for where X is printed (hud/TouchControls.tsx: on the 2^x or on RECALL),
 * so the two never disagree.
 */

import { useSyncExternalStore } from 'react'
import { customModesApply } from './modeOrder'
import { useNudge } from './nudge'
import { shownPlan, shownProof, useCyberspace } from './useCyberspace'
import { useBuilder } from './useBuilder'
import { useRegion } from './useRegion'
import { scanBuying, useScan } from './useScan'
import { useShards } from './useShards'

/** Whether X sets the scale back to 2^0 now. */
export function xResetsScale(): boolean {
  if (!useNudge.getState().open || !customModesApply()) return false
  const s = useCyberspace.getState()
  if (!s.viewing() || s.walking) return false
  if (useBuilder.getState().active || useShards.getState().pending !== null || useRegion.getState().active) return false
  const scan = useScan.getState()
  if (scan.active && (scan.job || scan.confirm)) return false
  return shownProof(s).status !== 'computing' && shownPlan(s) === null && (s.cloud.status === 'idle' || scanBuying())
}

const STORES = [useNudge, useCyberspace, useBuilder, useShards, useRegion, useScan] as const
const watch = (on: () => void): (() => void) => {
  const offs = STORES.map((store) => store.subscribe(on))
  return () => { for (const off of offs) off() }
}

/** xResetsScale, for a component. */
export function useXResetsScale(): boolean {
  return useSyncExternalStore(watch, xResetsScale, xResetsScale)
}

/** The scale back to 2^0, the finest: the pad's 2^x, tapped or by X. */
export function resetScale(): void {
  const s = useCyberspace.getState()
  s.adjustScale(-s.scaleExp)
}
