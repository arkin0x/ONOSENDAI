/**
 * slotPulseState.ts - which hotbar slot just took something, for the outline that closes in on it (owner, 2026-12-05:
 * "when they press it, do a square outline around slot 5 that contracts until it is the same sized square as the
 * slot, fading while it shrinks until 0. If we have this animation for when you put anything into a hotbar slot, we
 * can eliminate the 'Tap a ____ to equip it in slot X' text").
 *
 * The store's equip paths call pulseSlot once a slot has taken something (store/useTerrain.ts assignSlot and toSlot:
 * EQUIP, a tap in a bag opened for an empty slot, a drop on a slot, a number key over a tile, SEED's EQUIP), and so do
 * the Compiler's and the Quarry Charges' tiles, which choose the slot they keep. terrain/SlotPulse.tsx draws it.
 *
 * Light on purpose (zustand only): the TERRAIN store imports it, and it imports nothing of the app.
 */

import { create } from 'zustand'

interface SlotPulse {
  /** The slot that took something last, 0-based; null before any. */
  slot: number | null
  /** Counts every pulse, so the same slot twice in a row draws the outline again. */
  n: number
}

export const useSlotPulse = create<SlotPulse>(() => ({ slot: null, n: 0 }))

/** Slot `i` just took something: its outline closes in on it once. */
export function pulseSlot(i: number): void {
  if (!Number.isInteger(i) || i < 0) return
  useSlotPulse.setState((s) => ({ slot: i, n: s.n + 1 }))
}
