/**
 * useToast.ts - one chip in the instrument stack for something that just
 * finished elsewhere: a cloud job done,
 * a place starred, BUILD mode ended by something other than EXIT
 * (store/useBuilder.ts), a WALK stopped short (store/useWalk.ts), or what a
 * /C/ link named (store/useCoordRoute.ts), or that the signer is on another
 * account than the identity on screen (store/useCyberspace.ts), or how a
 * hide is going (store/deployToast.ts). One at a time; a new one replaces
 * the last, but for one that must be read (keep), which waits its turn.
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
  /**
   * Must be read: said nowhere else and never again. It waits its turn while another toast is up, and one that comes
   * over it puts it back in line. The others are replaced, as ever.
   */
  keep?: boolean
  /** A RELOAD button: for a state only a fresh load gets out of (a chain held, a saved chain cleared). */
  reload?: boolean
  at: number
}

/** What a failure is said with. */
export interface FailureWords extends Omit<Toast, 'id' | 'at'> {
  about: 'ride' | 'move' | 'key' | 'balance'
  /** RESUME on it: what was paid for only waits for you, and going on takes no sats. */
  resume?: boolean
}
export type Failure = FailureWords & Pick<Toast, 'id' | 'at'>

export const RIDE_FAILED = 'YOUR RIDE DID NOT HAPPEN'
export const MOVE_FAILED = 'YOUR MOVE DID NOT HAPPEN'
export const KEY_FAILED = 'THE KEY WAS NOT BOUGHT'
/** You declined it yourself: that, and no more. */
export const NOT_SIGNED = 'NOT SIGNED'
export const PAID_KEPT = 'It is paid for and kept.'
/** Whether it was charged is not known. */
export const CHECK_BALANCE = 'Check your HOSAKA balance before you try again.'
/** A route that had its sats together when it stopped. */
export const UNUSED_SATS = 'Your unused sats are on your HOSAKA balance.'

interface ToastState {
  toast: Toast | null
  /** Toasts to keep that wait for the one that is up (Toast.keep). */
  waiting: Toast[]
  /**
   * Something you asked for that did not happen (a ride, a paid move, a key): a card of its own, chips folded or not
   * (hud/FailureLine.tsx), so no other toast takes its place or keeps it waiting. One failure, one message.
   */
  failure: Failure | null
  /** The card's line is on the page (not under an open menu): what a panel would say of the same failure, it leaves to the card. */
  cardOnPage: boolean
  fail: (words: FailureWords) => void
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
/** The same when you declined it yourself. */
export const QUIET_MS = 8_000

const stamped = <T extends Omit<Toast, 'id' | 'at'>>(toast: T): T & Pick<Toast, 'id' | 'at'> => {
  const now = Date.now()
  return { ...toast, id: `${now}-${++shown}`, at: now }
}

export const useToast = create<ToastState>((set) => ({
  toast: null,
  waiting: [],
  failure: null,
  cardOnPage: false,
  show: (toast) => {
    const next = stamped(toast)
    set((s) => {
      if (s.toast && next.keep) return { waiting: [...s.waiting, next] }
      return s.toast?.keep ? { toast: next, waiting: [s.toast, ...s.waiting] } : { toast: next }
    })
  },
  fail: (words) => set({ failure: stamped({ ...words, ms: words.ms ?? FAILURE_MS }) }),
  dismissFailure: () => set({ failure: null }),
  dismiss: () => set((s) => ({ toast: s.waiting[0] ?? null, waiting: s.waiting.slice(1) })),
}))

/** Whether a key's failure has been said since `at`, and still stands: whoever asked for the key does not say it again. */
export function keyFailedSince(at: number): boolean {
  const f = useToast.getState().failure
  return f?.about === 'key' && f.at >= at
}
