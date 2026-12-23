/**
 * useToast.ts - one chip in the instrument stack for something that just
 * finished elsewhere: a cloud job done,
 * a place starred, BUILD mode ended by something other than EXIT
 * (store/useBuilder.ts), a WALK stopped short (store/useWalk.ts), or what a
 * /C/ link named (store/useCoordRoute.ts), or that the signer is on another
 * account than the identity on screen (store/useCyberspace.ts), or how a
 * hide is going (store/deployToast.ts). One at a time; a new one replaces
 * the last.
 */

import { create } from 'zustand'

export interface Toast {
  id: string
  label: string
  meta: string
  /** What stands as the chip's glyph: the cloud provider's mark, a yellow star, the Builder's wrench, WALK's footprints, or a pin for a /C/ link, a goal flag for GOAL, a crossed-out person for a signer on another account, a ban sign for a block or mute (store/useMutes.ts), a drive for this device's own storage (store/useCyberspace.ts sayStoreStuck), a hide's spinner, tick or warning (store/deployToast.ts). */
  mark: 'hosaka' | 'star' | 'build' | 'walk' | 'place' | 'goal' | 'signer' | 'block' | 'device' | 'hiding' | 'hidden' | 'unhidden'
  /** How long it stays up once on screen; TOAST_MS when not given. */
  ms?: number
  /**
   * Stays until tapped, with no clock at all (arkinox, 2026-10-14: the
   * block a /C/ link named should not vanish before it is read).
   */
  sticky?: boolean
  /**
   * No clock and no ✕, for something still under way (a hide working: store/deployToast.ts):
   * it stays while the work goes on, the next word replaces it, and a tap still puts it away.
   */
  held?: boolean
  /** A RELOAD button: for a state only a fresh load gets out of (a chain held, a saved chain cleared). */
  reload?: boolean
  at: number
}

interface ToastState {
  toast: Toast | null
  /**
   * Something you asked for that did not happen (a ride, a paid move, a key): a line of its own under the arrow, chips
   * folded or not (hud/ToastChip.tsx FailureLine), so no other toast takes its place or keeps it waiting.
   */
  failure: Toast | null
  fail: (toast: Omit<Toast, 'id' | 'at'>) => void
  dismissFailure: () => void
  show: (toast: Omit<Toast, 'id' | 'at'>) => void
  dismiss: () => void
}

/** How long the chip stays up once it is on screen. */
export const TOAST_MS = 10_000

/** A brief one: long enough to read a sentence, short enough not to linger. */
export const BRIEF_TOAST_MS = 4_000

/** How long a toast stays once on screen, or null when it waits for a tap (sticky) or for the work it follows (held). */
export function toastClockMs(toast: Pick<Toast, 'ms' | 'sticky' | 'held'>): number | null {
  return toast.sticky || toast.held ? null : toast.ms ?? TOAST_MS
}

/** Counts the toasts shown, so two in the same millisecond still have ids of their own (store/deployToast.ts tells its own by id). */
let shown = 0

/** How long a failure stays up once on screen: there is something to read, and maybe money in it. */
export const FAILURE_MS = 30_000

const stamped = (toast: Omit<Toast, 'id' | 'at'>): Toast => {
  const now = Date.now()
  return { ...toast, id: `${now}-${++shown}`, at: now }
}

export const useToast = create<ToastState>((set) => ({
  toast: null,
  failure: null,
  show: (toast) => set({ toast: stamped(toast) }),
  fail: (toast) => set({ failure: stamped({ ms: FAILURE_MS, ...toast }) }),
  dismissFailure: () => set({ failure: null }),
  dismiss: () => set({ toast: null }),
}))
