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

/**
 * Whether a click on NUDGE is the end of the press that already toggled it
 * (`pressId`, that press's pointer, or null for none): after a press, the
 * same pointer, or any pointer's click (detail over 0: iOS Safari's click
 * after a tap carries the mouse's pointer id, not the touch's). A keyboard's
 * or a screen reader's click (detail 0) is its own.
 */
export function nudgeOwnClick(pressId: number | null, click: { pointerId?: number }, detail: number): boolean {
  if (pressId === null) return false
  return click.pointerId === pressId || detail > 0
}
