/**
 * sfxFiles.ts: the recorded sound effects for blocks and footsteps (owner
 * item #35, 2026-12-09: "sound effects for mining or smashing a block,
 * placing a block, and footsteps while gravity is on").
 *
 *   mine   a glass clink with a quiet digital glitch on its attack: a block
 *          taken out of the grid (useTerrain `mine`);
 *   place  a soft thud with a crystalline ping as it locks in: a block set
 *          into the grid (useTerrain `place`);
 *   step   a concrete footfall, low-passed soft: a footstep in WALK under
 *          GRAVITY (store/footsteps.ts).
 *
 * The smash has its own, louder layers (lib/blueprint/smashSound.ts).
 *
 * Every file is CC0, cut from Kenney's packs (public/audio/blocks/CREDITS.md),
 * each about 2 KB, 19 KB together. They play through the one audio context
 * (lib/audioContext, the ruling of 2026-10-23: one audio plumbing, never a
 * second context) and only through lib/sfx.ts `sfx.play`, behind its gates.
 *
 * Nothing is fetched as the page loads: the files are asked for the first
 * time a terrain session opens or WALK runs, only while sound may be heard
 * (lib/sfx.ts preloadSfx), and
 * decoded on the shared context, which may still be held back by the
 * browser then (decoding needs no tap). Each play picks one of the variants,
 * never the same twice running, at a slightly different pitch and level, so
 * a run of them does not sound mechanical.
 */

import { audioContext } from './audioContext'
import { decodeAudio } from './decodeAudio'

/** The variants of each sound (public/audio/blocks). */
export const SFX_FILES = {
  mine: ['mine-1', 'mine-2', 'mine-3', 'mine-4'],
  place: ['place-1', 'place-2', 'place-3'],
  step: ['step-1', 'step-2', 'step-3', 'step-4'],
} as const

export type SfxFileSound = keyof typeof SFX_FILES
export type SfxFile = typeof SFX_FILES[SfxFileSound][number]
export type SfxFileBuffers = Partial<Record<SfxFile, AudioBuffer>>

/**
 * How loud each plays at its middle, 0 to 1 (the files peak at -1 dBFS).
 * About the message chime and the bounce for mine and place, a little over
 * them since a click is heard as quieter than a tone; footsteps well under,
 * low in the mix.
 */
export const SFX_FILE_LEVEL: Record<SfxFileSound, number> = { mine: 0.2, place: 0.18, step: 0.07 }

/** How far each play's pitch (and speed with it) may wander from the file's, either way. */
export const SFX_FILE_PITCH: Record<SfxFileSound, number> = { mine: 0.08, place: 0.06, step: 0.08 }

/** How far each play's level may wander from SFX_FILE_LEVEL, either way, as a share of it. */
const LEVEL_SPREAD = 0.15

const buffers: SfxFileBuffers = {}
let loading: Promise<void> | null = null
/** Files this browser could not decode: never fetched again this session (an old Safari, a damaged file). */
const undecodable = new Set<SfxFile>()
/** A file that would not come (offline, a server error): asked again only after `wait`, longer each time in a row. */
let retryAt = -Infinity
let wait = 0
const RETRY_MS = 15_000
const RETRY_MAX_MS = 10 * 60_000

/** Where a file is served from. */
export function sfxFileUrl(name: SfxFile): string {
  return `${import.meta.env.BASE_URL}audio/blocks/${name}.mp3`
}

const ALL: readonly SfxFile[] = Object.values(SFX_FILES).flat()

/**
 * Fetch and decode every file into `into`, with `ac` (decodeAudio, the
 * callback form every Safari has). One that fails is left out (that variant
 * is not picked); one that came and would not decode is put in `bad`.
 */
export async function loadSfxFiles(ac: BaseAudioContext, into: SfxFileBuffers = {}, bad: Set<SfxFile> = new Set()): Promise<SfxFileBuffers> {
  await Promise.all(ALL.map(async (name) => {
    if (into[name] || bad.has(name)) return
    let bytes: ArrayBuffer
    try {
      const res = await fetch(sfxFileUrl(name))
      if (!res.ok) return
      bytes = await res.arrayBuffer()
    } catch { return }
    try { into[name] = await decodeAudio(ac, bytes) } catch { bad.add(name) }
  }))
  return into
}

/**
 * Fetch the files, once. Only what is missing is asked again, and only
 * after a pause that grows with each failure in a row (RETRY_MS, four times
 * longer each time, up to RETRY_MAX_MS); a file that would not decode is
 * never asked again this session. Safe to call anywhere, and often. Callers
 * ask only while sound may be heard (lib/sfx.ts preloadSfx): this makes the
 * audio context.
 */
export function preloadSfxFiles(now: number = Date.now()): void {
  if (loading || now < retryAt) return
  if (ALL.every((n) => buffers[n] || undecodable.has(n))) return
  let ac: AudioContext | null = null
  try { ac = audioContext() } catch { ac = null }
  if (!ac) return
  loading = loadSfxFiles(ac, buffers, undecodable).then(() => {
    loading = null
    if (ALL.some((n) => !buffers[n] && !undecodable.has(n))) {
      wait = wait ? Math.min(RETRY_MAX_MS, wait * 4) : RETRY_MS
      retryAt = Date.now() + wait
    } else wait = 0
  })
}

const lastPick = new Map<SfxFileSound, SfxFile>()

/** One of `sound`'s loaded variants, never the one it picked last when it has another; null when none is loaded. */
export function pickSfxFile(sound: SfxFileSound, bufs: SfxFileBuffers = buffers, random: () => number = Math.random): SfxFile | null {
  const have = SFX_FILES[sound].filter((n) => !!bufs[n]) as SfxFile[]
  if (have.length === 0) return null
  const last = lastPick.get(sound)
  const from = have.length > 1 ? have.filter((n) => n !== last) : have
  const pick = from[Math.min(from.length - 1, Math.floor(random() * from.length))]
  lastPick.set(sound, pick)
  return pick
}

/**
 * Play one variant of `sound` at `t0` on `ac`, to its speakers, at its level
 * times `strength` (0 to 1; 1 for full). False when no variant is loaded yet
 * (and asks for them): nothing sounds. lib/sfx.ts's gates are asked before this.
 */
export function playSfxFile(ac: BaseAudioContext, t0: number, sound: SfxFileSound, strength = 1, bufs: SfxFileBuffers = buffers, random: () => number = Math.random): boolean {
  const name = pickSfxFile(sound, bufs, random)
  if (!name) {
    if (bufs === buffers) preloadSfxFiles()
    return false
  }
  const s = Math.min(1, Math.max(0, strength))
  const src = ac.createBufferSource()
  src.buffer = bufs[name]!
  const pitch = SFX_FILE_PITCH[sound]
  src.playbackRate.setValueAtTime(1 + (random() * 2 - 1) * pitch, t0)
  const g = ac.createGain()
  g.gain.setValueAtTime(SFX_FILE_LEVEL[sound] * s * (1 + (random() * 2 - 1) * LEVEL_SPREAD), t0)
  src.connect(g)
  g.connect(ac.destination)
  src.start(t0)
  return true
}

/** For tests: forget what was loaded and picked. */
export function resetSfxFiles(): void {
  for (const k of Object.keys(buffers)) delete buffers[k as SfxFile]
  loading = null
  undecodable.clear()
  retryAt = -Infinity
  wait = 0
  lastPick.clear()
}
