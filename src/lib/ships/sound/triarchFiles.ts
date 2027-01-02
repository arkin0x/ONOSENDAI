/**
 * triarchFiles.ts - TRIARCH's recorded sounds (public/audio/triarch, CREDITS.md there): the files of its engine
 * (sound/triarchSound.ts) and of its PRISM laser (sound/prismSound.ts), and how they are fetched.
 *
 * Every one is made only of Creative Commons 0 recordings, cut, played faster or slower to tune them, filtered and
 * mixed; nothing in them is synthesised and nothing is from Mixkit (owner's standing rule, 2026-12-29: layered real
 * recordings, never a synth-only final).
 *
 * A loop's file holds a second of the loop's end, the loop, and a second of its start (LOOP_PAD_S), so the app loops
 * well inside the file and an encoder's own start and end are never in the loop.
 *
 * Nothing is fetched as the page loads: the files are asked for when someone sits in TRIARCH, decoded on the app's one
 * audio context, and kept for that context. A file that fails is asked for again the next time.
 */

import { decodeAudio } from '../../decodeAudio'

export const TRIARCH_AUDIO = '/audio/triarch/'

/** How much of a loop's file stands before the loop, and after it, s. */
export const LOOP_PAD_S = 1

/** The engine's loops: the file and how long the loop in it is, s. */
export const TRIARCH_LOOPS = {
  /** The deep drone: ships' engines heard from inside the hull. Its pitch moves a little with the throttle. */
  core: { file: 'engine-core.mp3', s: 8 },
  /** One engine pod's whine: a turbine's line on E6 at the loop's own speed. Played three times, a hair apart. */
  turbine: { file: 'engine-turbine.mp3', s: 6 },
  /** The two Singularity cores: a hum on A, a crystal bowl held on A3 and a singing glass on the C sharp above. Never re-pitched. */
  cores: { file: 'engine-cores.mp3', s: 8 },
  /** The air over the hull, and the thrusters. */
  air: { file: 'engine-air.mp3', s: 6 },
  /** The overboost held: a roar, and a shimmer of rubbed crystal over it. */
  boost: { file: 'engine-boost.mp3', s: 6 },
} as const satisfies Record<string, { file: string; s: number }>
export type TriarchLoop = keyof typeof TRIARCH_LOOPS

/** The engine's sounds of a moment: the file and how loud. */
export const TRIARCH_SHOTS = {
  /** Getting in: the hatch seals, the cores spin up, and the ship's two notes rise (A, then C sharp). */
  seatIn: { file: 'seat-in.mp3', level: 0.5 },
  /** Getting out: the two notes fall, the cores spin down. */
  seatOut: { file: 'seat-out.mp3', level: 0.45 },
  /** The overboost catching, and letting go. */
  boostIn: { file: 'boost-in.mp3', level: 0.62 },
  boostOut: { file: 'boost-out.mp3', level: 0.5 },
} as const satisfies Record<string, { file: string; level: number }>
export type TriarchShot = keyof typeof TRIARCH_SHOTS

/** The PRISM laser's files. */
export const PRISM_FILES = {
  /** A large crystal bowl struck, on A3: the red, yellow and green rays' notes, by how fast it is played. */
  bowlA: 'prism-bowl-a.mp3',
  /** A singing bowl struck with a soft mallet, on E5: the blue and violet rays' notes. */
  bowlB: 'prism-bowl-b.mp3',
  /** Wind chimes, over the open fan. */
  chimes: 'prism-chimes.mp3',
  /** The locked beam: a singing wine glass on A5 and the octave under it. A loop, PRISM_LOOP_S long. */
  glass: 'prism-glass.mp3',
  /** The low hum under the locked beam. A loop, PRISM_LOOP_S long. */
  hum: 'prism-hum.mp3',
  /** The arc's crackle where the locked beam lands. A loop, PRISM_ARC_LOOP_S long. */
  arc: 'prism-arc.mp3',
  /** Let go: a glass tapped. */
  release: 'prism-release.mp3',
} as const
export type PrismFile = keyof typeof PRISM_FILES
export const PRISM_LOOP_S = 4
export const PRISM_ARC_LOOP_S = 3

/** Every file TRIARCH ships, by name: for the checks. */
export const TRIARCH_FILE_NAMES: readonly string[] = [
  ...Object.values(TRIARCH_LOOPS).map((l) => l.file),
  ...Object.values(TRIARCH_SHOTS).map((s) => s.file),
  ...Object.values(PRISM_FILES),
]

const decoded = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer | null>>>()
const ready = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>()

/** One of TRIARCH's files, decoded on `ac` (once); null when it would not come. A failure is asked for again next time. */
export function triarchFile(ac: BaseAudioContext, file: string): Promise<AudioBuffer | null> {
  let m = decoded.get(ac)
  if (!m) decoded.set(ac, (m = new Map()))
  let p = m.get(file)
  if (!p) {
    const all = m
    p = fetch(TRIARCH_AUDIO + file)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => decodeAudio(ac, b))
      .then((buf) => {
        let have = ready.get(ac)
        if (!have) ready.set(ac, (have = new Map()))
        have.set(file, buf)
        return buf
      })
      .catch(() => { all.delete(file); return null })
    m.set(file, p)
  }
  return p
}

/** A file already decoded on `ac`, or null: never waits. */
export const triarchFileNow = (ac: BaseAudioContext, file: string): AudioBuffer | null => ready.get(ac)?.get(file) ?? null

/** Several files at once, by the names the caller gives them. */
export async function triarchFiles<K extends string>(ac: BaseAudioContext, files: Record<K, string>): Promise<Record<K, AudioBuffer | null>> {
  const keys = Object.keys(files) as K[]
  const bufs = await Promise.all(keys.map((k) => triarchFile(ac, files[k])))
  return Object.fromEntries(keys.map((k, i) => [k, bufs[i]])) as Record<K, AudioBuffer | null>
}
