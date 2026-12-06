/**
 * nudge.ts - NUDGE in VIEW on a touch screen (owner, 2026-12-03, the touch
 * cursor in VIEW: "NUDGE opens the fine-move arrows + step"): a tap puts the
 * cursor near where you want it (lib/viewTap.ts), and NUDGE opens the
 * cursor's six arrows and its step for the last cell (hud/TouchControls.tsx,
 * the pad's own keys). Shut whenever VIEW's touch layout goes.
 */

import { create } from 'zustand'

export const useNudge = create<{ open: boolean }>(() => ({ open: false }))

/** NUDGE pressed: the arrows open, or shut. */
export function toggleNudge(): void {
  useNudge.setState((s) => ({ open: !s.open }))
}

/** VIEW's touch layout gone: the arrows shut, so the next VIEW starts clear. */
export function shutNudge(): void {
  if (useNudge.getState().open) useNudge.setState({ open: false })
}
