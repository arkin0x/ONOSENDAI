/**
 * auroraSky.ts - how a room's sky is drawn from its Aurora (DECK-0010 §8.8.9, §8.8.10; the owner's numbers of
 * 2026-12-15: a 60 s fade, one change a minute, a 0.10 luminance cap, a 1/16 horizon, a shimmer of at most 8% with no
 * cycle under 10 s). Pure: colour math, the fade, the shimmer and the one-change-a-minute gate.
 *
 * - The gradient: overhead is +Y of the world axes, whatever gravity the viewer walks in. At elevation e the sky is
 *   the zenith colour (linear sRGB) times 1/16 + 15/16 sin(e)^2; below the horizon it keeps the horizon's.
 * - The cap: the brightest point at any moment of the shimmer has a relative luminance (WCAG 2.x) of at most 0.10. A
 *   brighter colour is scaled down by one factor on its three linear channels, which keeps its hue.
 * - The shimmer: the brightness drifts by at most 8% either way, made of slow sines whose shortest period is 13 s.
 *   Under reduced motion it holds still.
 * - The fade: a change while the viewer stays fades from the colour drawn at that moment to the new one over 60 s,
 *   in OKLab; entering a room fades over 5 s. No Aurora fades to the client's own sky: black.
 * - The gate: a change of one Aurora is applied no sooner than 60 s after the previous one applied; a sooner one
 *   waits, and of several waiting only the newest is applied. The first time a reader meets an Aurora it is drawn at
 *   once.
 */

/** A colour in linear sRGB, each channel 0 to 1. */
export type Lin = readonly [number, number, number]

export const BLACK: Lin = [0, 0, 0]
/** The brightest the sky may be, as a relative luminance (§8.8.9). */
export const LUMINANCE_CAP = 0.10
/** The horizon's share of the zenith (§8.8.9). */
export const HORIZON = 1 / 16
/** The shimmer's reach either way, as a share of the zenith's luminance (§8.8.9). */
export const SHIMMER = 0.08
/** A change's fade, ms (§8.8.9). */
export const CHANGE_FADE_MS = 60_000
/** Entering or first opening a room: its fade, ms (§8.8.9). */
export const ENTER_FADE_MS = 5_000
/** The least time between two changes of one Aurora applied, ms (§8.8.10). */
export const CHANGE_GAP_MS = 60_000

/**
 * The shimmer's parts: [weight, period in seconds, phase]. The weights add to 1, so the sum never passes 1 either
 * way; the shortest period is 13 s, above the spec's 10.
 */
export const SHIMMER_PARTS: ReadonlyArray<readonly [number, number, number]> = [[0.5, 13, 0], [0.3, 21, 1.3], [0.2, 34, 2.1]]

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/** One sRGB channel (0 to 1) to linear (WCAG 2.x). */
export function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** One linear channel back to sRGB (0 to 1). */
export function toSrgb(c: number): number {
  const v = clamp01(c)
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
}

/** `#rrggbb` to linear sRGB; black for anything else. */
export function hexToLin(hex: string): Lin {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return BLACK
  const n = parseInt(hex.slice(1), 16)
  return [toLinear(((n >> 16) & 255) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255)]
}

/** Linear sRGB to `#rrggbb`. */
export function linToHex(c: Lin): string {
  const b = (v: number): string => Math.round(toSrgb(v) * 255).toString(16).padStart(2, '0')
  return `#${b(c[0])}${b(c[1])}${b(c[2])}`
}

/** Relative luminance of a linear colour (WCAG 2.x). */
export function luminance(c: Lin): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

/**
 * The zenith as drawn: the owner's colour, scaled down by one factor (keeping its hue) so that the shimmer's peak,
 * 1 + SHIMMER times it, is at most the cap. A dark colour is drawn as written.
 */
export function cappedZenith(hex: string): Lin {
  const c = hexToLin(hex)
  const peak = luminance(c) * (1 + SHIMMER)
  if (peak <= LUMINANCE_CAP || peak <= 0) return c
  const k = LUMINANCE_CAP / peak
  return [c[0] * k, c[1] * k, c[2] * k]
}

/** The gradient's factor at elevation `e` radians: 1/16 at the horizon and below, rising to 1 overhead. */
export function skyFactor(e: number): number {
  if (!(e > 0)) return HORIZON
  const s = Math.sin(Math.min(e, Math.PI / 2))
  return HORIZON + (1 - HORIZON) * s * s
}

/** The shimmer's multiplier at `tS` seconds: 1 plus at most SHIMMER either way; exactly 1 under reduced motion. */
export function shimmerAt(tS: number, still = false): number {
  if (still) return 1
  let v = 0
  for (const [w, period, phase] of SHIMMER_PARTS) v += w * Math.sin((2 * Math.PI * tS) / period + phase)
  return 1 + SHIMMER * v
}

// ---- OKLab (Björn Ottosson's), from and to linear sRGB ----

export type Lab = readonly [number, number, number]

export function linToOklab(c: Lin): Lab {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2])
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2])
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2])
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

export function oklabToLin(c: Lab): Lin {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3
  const s = (c[0] - 0.0894841775 * c[1] - 1.2914855480 * c[2]) ** 3
  return [
    Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ]
}

/** A colour written in place: the frame loop's own, so a fade allocates nothing per frame. */
export type LinOut = [number, number, number]

// Scratch for mixOklab: the two ends in OKLab, written in place each call.
const P: [number, number, number] = [0, 0, 0]
const Q: [number, number, number] = [0, 0, 0]

/** linToOklab without allocating: into `o`. */
function labInto(c: Lin, o: [number, number, number]): void {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2])
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2])
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2])
  o[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
  o[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  o[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
}

/**
 * `a` to `b` by `t` (0 to 1), interpolated in OKLab. Written into `out` when given (nothing allocated: the sky's
 * frame loop passes its own), else into a new array.
 */
export function mixOklab(a: Lin, b: Lin, t: number, out?: LinOut): Lin {
  const k = clamp01(t)
  const o: LinOut = out ?? [0, 0, 0]
  if (k <= 0 || k >= 1) {
    const e = k <= 0 ? a : b
    o[0] = e[0]; o[1] = e[1]; o[2] = e[2]
    return o
  }
  labInto(a, P)
  labInto(b, Q)
  const L = P[0] + (Q[0] - P[0]) * k
  const A = P[1] + (Q[1] - P[1]) * k
  const B = P[2] + (Q[2] - P[2]) * k
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3
  o[0] = Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  o[1] = Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  o[2] = Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
  return o
}

// ---- the fade ----

/** A fade under way: from one colour to another, from `start` for `ms`. */
export interface Fade {
  from: Lin
  to: Lin
  start: number
  ms: number
}

/** The colour a fade draws at `now` (ms), into `out` when given (nothing allocated per frame). */
export function fadeAt(f: Fade, now: number, out?: LinOut): Lin {
  return mixOklab(f.from, f.to, f.ms <= 0 ? 1 : (now - f.start) / f.ms, out)
}

/** Whether a fade is done at `now`. */
export const fadeDone = (f: Fade, now: number): boolean => now - f.start >= f.ms

const same = (a: Lin, b: Lin): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]

/**
 * The fade toward `to`: none started when it is already headed there; otherwise from the colour drawn at this
 * moment (a change during a fade starts from where the fade is, never jumps), over `ms`.
 */
export function fadeToward(f: Fade | null, to: Lin, now: number, ms: number): Fade {
  if (f && same(f.to, to)) return f
  const from = f ? fadeAt(f, now) : BLACK
  return { from, to, start: now, ms }
}

/** How long after entering a room (or leaving a VIEW) what is found still fades in as the entering does, ms. */
export const ENTER_READ_MS = 8000

/** What the sky's fade speed is read from: the room and view you are in, and the count of your own Aurora's changes shown. */
export interface SkyMoment { entered: number; room: string | null; viewing: boolean; acted: number }

/**
 * How long the fade to a new sky takes at `now`, and since when the entering counts (kept for the next call).
 * 5 s while a room was entered (or a VIEW left) within ENTER_READ_MS: its first read lands a moment after. 5 s for
 * the one change that is your own Aurora's (placed, or picked up): `acted` goes up in the same step as that sky, so
 * only that step is quick, however long your signer took. Anything else, another's change a second after yours
 * included, takes a change's 60 s.
 */
export function skyFadeMs(was: SkyMoment & { at: number }, next: SkyMoment, now: number): { ms: number; at: number } {
  const moved = was.entered !== next.entered || was.room !== next.room || was.viewing !== next.viewing
  const at = moved ? now : was.at
  const quick = now - at < ENTER_READ_MS || was.acted !== next.acted
  return { ms: quick ? ENTER_FADE_MS : CHANGE_FADE_MS, at }
}

// ---- one change a minute (§8.8.10) ----

/** What an Aurora shows, as the gate compares it: its colour, where it stands and when it was placed; null for none. */
export interface Shown {
  color: string
  c: string
  placed: number
}

const sameShown = (a: Shown | null, b: Shown | null): boolean =>
  a === b || (!!a && !!b && a.color === b.color && a.c === b.c && a.placed === b.placed)

interface GateRow<T extends Shown> {
  applied: T | null
  at: number
  waiting?: T | null
  /** Whether `waiting` holds a change (null is a pick-up). */
  wants: boolean
}

/**
 * The gate per Aurora (by owner, one per room): what is applied now, and what waits for its minute. A reader meets
 * an owner's Aurora for the first time: applied at once. After that, a change is applied no sooner than
 * CHANGE_GAP_MS after the last one applied; a sooner one waits, and the newest waiting replaces any older. A bag
 * rewritten for something else, its Aurora entry the same, is no change.
 */
export class ChangeGate<T extends Shown = Shown> {
  private rows = new Map<string, GateRow<T>>()

  /** Everything forgotten: a new room. */
  clear(): void { this.rows.clear() }

  /** Offer what owner's Aurora shows now. Returns what is applied after it. */
  offer(owner: string, shown: T | null, now: number): T | null {
    const row = this.rows.get(owner)
    if (!row) {
      // Met with nothing standing: no change was shown, so none counts toward the minute (a room's first read finding
      // your picked-up entry never holds back the placing that follows it).
      this.rows.set(owner, { applied: shown, at: shown ? now : Number.NEGATIVE_INFINITY, wants: false })
      return shown
    }
    if (sameShown(row.applied, shown)) {
      row.wants = false
      row.waiting = undefined
      return row.applied
    }
    if (now - row.at >= CHANGE_GAP_MS) {
      row.applied = shown
      row.at = now
      row.wants = false
      row.waiting = undefined
      return shown
    }
    row.wants = true
    row.waiting = shown
    return row.applied
  }

  /**
   * What owner's Aurora shows now, applied at once, nothing waiting: the viewer's own (placed, picked up, moved by
   * their own hand; their colour changes are already held to one a minute where they are made). The minute counts
   * from here, as from any applied change.
   */
  set(owner: string, shown: T | null, now: number): T | null {
    const row = this.rows.get(owner)
    if (row && sameShown(row.applied, shown)) { row.wants = false; row.waiting = undefined; return row.applied }
    this.rows.set(owner, { applied: shown, at: shown || row ? now : Number.NEGATIVE_INFINITY, wants: false })
    return shown
  }

  /** Apply what has waited its minute. Returns whether anything changed. */
  tick(now: number): boolean {
    let changed = false
    for (const row of this.rows.values()) {
      if (row.wants && now - row.at >= CHANGE_GAP_MS) {
        row.applied = row.waiting ?? null
        row.at = now
        row.wants = false
        row.waiting = undefined
        changed = true
      }
    }
    return changed
  }

  /** An owner let go as never met (muted: left out of the read, so met anew when unmuted). */
  forget(owner: string): void { this.rows.delete(owner) }

  /** Every owner met. */
  owners(): string[] { return [...this.rows.keys()] }

  /** When the next waiting change is due (ms), or null. */
  nextDue(): number | null {
    let due: number | null = null
    for (const row of this.rows.values()) if (row.wants) due = due === null ? row.at + CHANGE_GAP_MS : Math.min(due, row.at + CHANGE_GAP_MS)
    return due
  }

  /** What owner's Aurora shows as applied (undefined when never met). */
  applied(owner: string): T | null | undefined {
    return this.rows.get(owner)?.applied
  }

  /** Every owner met, with what is applied. */
  all(): Array<[string, T | null]> {
    return [...this.rows].map(([k, r]) => [k, r.applied])
  }
}
