/**
 * audioWake.ts: the first sound after a quiet spell plays (owner,
 * 2026-12-18: "if no sfx are playing for a while, when i trigger something
 * that should play sfx, it is muted or the sound system doesnt get ready
 * before the sfx plays, and then i just hear nothing. but the next sound will
 * play fine").
 *
 * The browser holds the one audio context (lib/audioContext) back after a
 * while: 'suspended', or 'interrupted' on iOS Safari (the lock screen, a
 * call, the page put away, power saving). resume() lets it out again, but a
 * moment later, often a few hundred ms. A sound effect asked for in that
 * moment used to be lost: lib/sfx.ts played it only if resume() answered
 * within 80 ms, and the pod, smash, flare and ceremony sounds resumed only a
 * 'suspended' context, never an 'interrupted' one. So the first sound after a
 * quiet spell was silent, and the next, with the context running again,
 * played.
 *
 * whenRunning is the one door for a one-shot sound: it plays at once on a
 * running context; on one held back it asks for resume() and plays the
 * moment the context runs, in the order and with the spacing the sounds
 * were asked for. One that would come later than its cap (SFX_LATE_MS for
 * the game's sounds, timed to a bounce, a block, a strike) is dropped, since
 * it would land after its moment.
 *
 * wakeAudio asks a held-back context to run (any state but running or
 * closed). Once the context has run, every tap or key, and the page coming
 * back into view, wakes it too, from inside the gesture as Safari asks, so it
 * is usually running again before the game asks for its sound. The first
 * unlock of all stays lib/audioContext wantSound's (it ignores taps on a
 * field). Nothing is played to keep the context awake.
 */

/** How late a game sound may come and still play, ms: past it, it would land after its moment. */
export const SFX_LATE_MS = 400

/** The most sounds kept waiting for the context. */
const MAX_WAITING = 32

/**
 * A sound, scheduled at `t0` on the context's clock. `late`, s, is how long after it was asked for `t0` is (0 when it
 * plays at once): a held sound timed to a picture (a charge, a spin-up, a fuse) lays itself out from `t0 - late`, so it
 * stays with the picture, and skips the moments already past.
 */
export type WakePlay = (ac: AudioContext, t0: number, late: number) => void

export interface WhenRunningOptions {
  /** How late it may come and still play, ms (SFX_LATE_MS when left out). */
  lateMs?: number
  /** When it was asked for, on performance.now()'s clock (now when left out). */
  now?: number
  /** Asked again as it plays after waiting: false keeps it quiet (a gate closed meanwhile). */
  still?: () => boolean
}

interface Waiting { ac: AudioContext; play: WakePlay; at: number; lateMs: number; still?: () => boolean }

let waiting: Waiting[] = []
/** The context last seen, for a tap to wake. */
let known: AudioContext | null = null
/** Whether `known` has ever run: only then does a tap wake it. */
let ran = false
const watched = new WeakSet<object>()
const GESTURES = ['pointerdown', 'mousedown', 'touchend', 'keydown'] as const
let listening: { w: Window; d: Document | null } | null = null

function clock(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
}

/** Held back by the browser: neither running nor closed ('suspended', or 'interrupted' on iOS Safari). */
function heldBack(ac: AudioContext): boolean {
  return ac.state !== 'running' && ac.state !== 'closed'
}

/** Play every waiting sound whose context runs, unless it would be too late; drop those too late. */
function flush(): void {
  if (waiting.length === 0) return
  const t = clock()
  const due: Waiting[] = []
  const keep: Waiting[] = []
  for (const w of waiting) {
    if (t - w.at > w.lateMs) continue
    if (w.ac.state === 'running') due.push(w)
    else keep.push(w)
  }
  waiting = keep
  if (due.length === 0) return
  const first = Math.min(...due.map((w) => w.at))
  // Every one is shifted by the same amount, so their spacing is kept.
  const late = Math.max(0, t - first) / 1000
  for (const w of due) {
    try {
      if (w.still && !w.still()) continue
      w.play(w.ac, w.ac.currentTime + (w.at - first) / 1000, late)
    } catch { /* that voice fails silent; the others still play */ }
  }
}

function onGesture(): void {
  const ac = known
  if (ac && ran && heldBack(ac)) wakeAudio(ac)
}

function onVisible(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') onGesture()
}

/**
 * Know the context: told when it runs (then what waits plays), and taps wake it once it has run. lib/audioContext
 * calls this as the context is made and at each change of its state (onAudioContext), so a context that ran and was
 * then held back is known to have run, whoever asks for sound first.
 */
export function watchAudio(ac: AudioContext): void {
  if (known !== ac) { known = ac; ran = false }
  if (ac.state === 'running') ran = true
  if (!watched.has(ac)) {
    watched.add(ac)
    ac.addEventListener?.('statechange', () => {
      if (ac.state === 'running') { if (known === ac) ran = true; flush() }
    })
  }
  if (!listening && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const d = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null
    listening = { w: window, d }
    for (const k of GESTURES) window.addEventListener(k, onGesture, { capture: true, passive: true })
    d?.addEventListener('visibilitychange', onVisible)
  }
}

/** Ask a held-back context to run again; what waits plays when it does. Safe to call anywhere, and often. */
export function wakeAudio(ac: AudioContext): void {
  watchAudio(ac)
  if (!heldBack(ac)) return
  try {
    const p = ac.resume() as Promise<void> | undefined
    if (p && typeof p.then === 'function') p.then(flush, () => { /* still held back: a tap will ask again */ })
  } catch { /* still held back */ }
}

/**
 * Play a one-shot sound now if the context runs; if the browser holds it
 * back, wake it and play the moment it runs, or drop the sound if that is
 * more than `lateMs` after it was asked for. True when it plays or waits to;
 * false on a closed context.
 */
export function whenRunning(ac: AudioContext, play: WakePlay, opts: WhenRunningOptions = {}): boolean {
  if (ac.state === 'closed') return false
  watchAudio(ac)
  if (ac.state === 'running') {
    play(ac, ac.currentTime, 0)
    return true
  }
  const now = clock()
  waiting = waiting.filter((w) => now - w.at <= w.lateMs)
  waiting.push({ ac, play, at: opts.now ?? now, lateMs: opts.lateMs ?? SFX_LATE_MS, still: opts.still })
  if (waiting.length > MAX_WAITING) waiting.splice(0, waiting.length - MAX_WAITING)
  wakeAudio(ac)
  return true
}

/** For tests: forget what waits, the context, and stop listening for taps. */
export function resetAudioWake(): void {
  waiting = []
  known = null
  ran = false
  if (listening) {
    for (const k of GESTURES) listening.w.removeEventListener(k, onGesture, { capture: true })
    listening.d?.removeEventListener('visibilitychange', onVisible)
    listening = null
  }
}

if (import.meta.hot) import.meta.hot.dispose(resetAudioWake)
