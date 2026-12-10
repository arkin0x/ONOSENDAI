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
 * time a terrain session opens or a sound is wanted (preloadSfxFiles), and
 * decoded on the shared context, which may still be held back by the
 * browser then (decoding needs no tap). Each play picks one of the variants,
 * never the same twice running, at a slightly different pitch and level, so
 * a run of them does not sound mechanical.
 */

import { audioContext } from './audioContext'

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
/** When a load last left a file out, ms: asked again only after RETRY_MS, never every footstep. */
let failedAt = -Infinity
const RETRY_MS = 15_000

/** Where a file is served from. */
export function sfxFileUrl(name: SfxFile): string {
  return `${import.meta.env.BASE_URL}audio/blocks/${name}.mp3`
}

const ALL: readonly SfxFile[] = Object.values(SFX_FILES).flat()

/** Fetch and decode every file into `into`, with `ac`. One that fails is left out (that variant is not picked). */
export async function loadSfxFiles(ac: BaseAudioContext, into: SfxFileBuffers = {}): Promise<SfxFileBuffers> {
  await Promise.all(ALL.map(async (name) => {
    if (into[name]) return
    try {
      const res = await fetch(sfxFileUrl(name))
      if (!res.ok) return
      into[name] = await ac.decodeAudioData(await res.arrayBuffer())
    } catch { /* left out */ }
  }))
  return into
}

/** Fetch the files, once (again after RETRY_MS for any that failed). Safe to call anywhere, and often. */
export function preloadSfxFiles(now: number = Date.now()): void {
  if (loading || now - failedAt < RETRY_MS) return
  let ac: AudioContext | null = null
  try { ac = audioContext() } catch { ac = null }
  if (!ac) return
  loading = loadSfxFiles(ac, buffers).then(() => {
    if (ALL.some((n) => !buffers[n])) { loading = null; failedAt = Date.now() }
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
  failedAt = -Infinity
  lastPick.clear()
}
