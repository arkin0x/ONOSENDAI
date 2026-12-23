/**
 * lightNotes.ts: the timing of the light the Voidsiren's notes open behind it (VoidsirenLight.tsx). Pure.
 *
 * One input: a note began at this time, from this place on the screen, sounding this long. From it: which eight
 * ripples are alive, how bright each is now, how wide it has grown, and how far the world has sunk back.
 */

/** A note that began: `at` in ms (performance.now), `x` `y` its place on the screen from 0 to 1 (left to right, top to
 *  bottom), `lasts` how long it sounds, in seconds. */
export interface LightNote { midi: number; at: number; x: number; y: number; lasts: number }
/** A ripple alive: the note, and when it was told to give way to a newer one (ms), if it was. */
export interface Ripple extends LightNote { gone: number | null }

/** How many ripples are drawn at once. */
export const RIPPLES = 8
/** A ripple swells in over this long (s): it never flashes. */
export const SWELL = 0.22
/** One that gives way to a newer note is gone in this long (s). */
export const GIVE_WAY = 0.35
/** The light lingers a little past the sound. */
const LINGER = 1.25

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (v: number): number => { const t = clamp01(v); return t * t * (3 - 2 * t) }

/** How long a ripple's light lives, in seconds. */
export const lifeOf = (n: LightNote): number => Math.max(0.4, n.lasts) * LINGER

/** How bright a ripple is at `now`, 0 to 1: it swells in, then fades as its sound does. */
export function brightness(r: Ripple, now: number): number {
  const age = (now - r.at) / 1000
  if (!(age >= 0)) return 0
  const t = clamp01(age / lifeOf(r)), fade = (1 - t) * (1 - t) * (1 - 0.35 * t)
  const leave = r.gone === null ? 1 : 1 - smooth((now - r.gone) / 1000 / GIVE_WAY)
  return smooth(age / SWELL) * fade * leave
}

/** Whether a ripple can still be seen. */
export const alive = (r: Ripple, now: number): boolean => now - r.at < lifeOf(r) * 1000 && (r.gone === null || now - r.gone < GIVE_WAY * 1000)

/** The ripples after a note began: never more than eight. As the eighth comes the oldest starts to give way softly, so
 *  there is room for the next; in a run faster than that, the faintest one makes room. */
export function began(list: readonly Ripple[], note: LightNote, now = note.at): Ripple[] {
  let next = list.filter((r) => alive(r, now)).map((r) => ({ ...r }))
  while (next.length >= RIPPLES) {
    let faint = 0
    for (let i = 1; i < next.length; i++) if (brightness(next[i], now) < brightness(next[faint], now)) faint = i
    next = next.filter((_, i) => i !== faint)
  }
  next.push({ ...note, gone: null })
  if (next.length >= RIPPLES) {
    const staying = next.filter((r) => r.gone === null)
    if (staying.length >= RIPPLES) staying.reduce((a, b) => (b.at < a.at ? b : a)).gone = now
  }
  return next
}

/** Where a note stands in the instrument's range, 0 at the lowest to 1 at the highest. */
export const pitchOf = (midi: number, low: number, high: number): number => clamp01((midi - low) / Math.max(1, high - low))

/** A note's colour as red, green and blue from 0 to 1: the pads' run from teal through blue and violet to magenta
 *  (lib/melody/keys.ts noteHue, 178 to 328 degrees), stretched over the range it is given. */
export function colourOf(midi: number, low: number, high: number): [number, number, number] {
  const h = (178 + pitchOf(midi, low, high) * 150) / 360, s = 0.95, l = 0.6
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const ch = (t: number): number => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
  return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)]
}

/** How far the world has sunk back, 0 to 1, a step of `dt` seconds on: down with the first notes, back gently after the last. */
export function sink(was: number, sounding: boolean, dt: number): number {
  const to = sounding ? 1 : 0, rate = sounding ? 2.6 : 0.9, k = 1 - Math.exp(-rate * Math.max(0, Math.min(0.25, dt)))
  const v = was + (to - was) * k
  return !sounding && v < 0.004 ? 0 : v
}
