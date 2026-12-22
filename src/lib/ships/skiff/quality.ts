/**
 * quality.ts - which of the Skiff's two looks this device gets (skiff/metal.ts): the full one, or the simple one for a
 * weak phone. Asked once. A phone that says it has little memory or few cores, or does not say, gets the simple look; anything can be
 * told which to use from the address bar (?skiff=simple or ?skiff=full), for trying one on the other.
 *
 * And a device that turns out to be struggling is moved to the simple look by itself: while a Skiff is drawn, the frames
 * are timed, and five seconds averaging under about 22 a second switch it for the rest of the visit (never back, so the
 * look does not flicker between the two). Not when the address bar asked for one.
 */

import { touchFirst } from '../../frameGate'

export type SkiffQuality = 'full' | 'simple'

/** The look for a device with this much memory (GB, as the browser rounds it; undefined where it does not say) and this many cores; `touch`, one worked by touch. One of those that does not say how much memory it has is taken for a weak one. */
export function qualityFor(memoryGb: number | undefined, cores: number | undefined, asked?: string | null, touch = false): SkiffQuality {
  if (asked === 'simple' || asked === 'full') return asked
  if (typeof memoryGb === 'number' && memoryGb > 0 && memoryGb <= 2) return 'simple'
  if (typeof cores === 'number' && cores > 0 && cores <= 4 && typeof memoryGb === 'number' && memoryGb <= 4) return 'simple'
  if (touch && !(typeof memoryGb === 'number' && memoryGb > 0)) return 'simple'
  return 'full'
}

let picked: SkiffQuality | null = null
let asked = false

export function skiffQuality(): SkiffQuality {
  if (picked) return picked
  let want: string | null = null, memory: number | undefined, cores: number | undefined
  try { want = new URLSearchParams(window.location.search).get('skiff') } catch { /* no window */ }
  asked = want === 'simple' || want === 'full'
  try { memory = (navigator as unknown as { deviceMemory?: number }).deviceMemory; cores = navigator.hardwareConcurrency } catch { /* no navigator */ }
  picked = qualityFor(memory, cores, want, touchFirst())
  return picked
}

/** Frames slower than this on average are a device struggling: about 22 a second. */
export const STRUGGLE_S = 1 / 22
/** How long the average is taken over, and how long it must have been watched, seconds. */
export const STRUGGLE_WATCH_S = 5

/** A watcher of frame times: `note(dt)` answers true once, when the frames have been slow for long enough. */
export function struggleWatch(): { note(dt: number): boolean } {
  let mean = 0, watched = 0, told = false
  return {
    note(dt) {
      // A long gap is the page hidden or a single hitch, not the device's pace.
      if (told || !(dt > 0) || dt > 0.25) return false
      watched += dt
      mean += (dt - mean) * Math.min(1, dt / (STRUGGLE_WATCH_S / 2))
      if (watched < STRUGGLE_WATCH_S || mean <= STRUGGLE_S) return false
      told = true
      return true
    },
  }
}

const watch = struggleWatch()

/**
 * Tell it a frame's time while a Skiff is drawn. True when the look has just been moved to simple, or was moved by
 * another Skiff's frames since `mine` was built: the caller swaps its metal.
 */
export function skiffStruggles(dt: number, mine: SkiffQuality): boolean {
  if (asked || mine === 'simple') return false
  if (picked === 'simple') return true
  if (!watch.note(dt)) return false
  picked = 'simple'
  return true
}
