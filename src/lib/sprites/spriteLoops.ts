/**
 * spriteLoops.ts - each sprite kind's sound (lib/sprites/spriteSound.ts SOUND_OF): one recorded loop a kind
 * (public/audio/sprites, every source CC0, public/audio/sprites/CREDITS.md; owner, 2026-12-31: "they all sound
 * good. ship it."). lib/sprites/spriteSoundBank.ts decides who is heard and how loud; this holds the files, fetches
 * each the first time its kind comes near, and plays it as a seamless loop.
 *
 * - Fetched lazily: nothing is asked for until a sprite of the kind is chosen to sound, then its one file (48 to
 *   148 KB) is fetched and decoded once for the session. Until it is decoded that sprite is silent; it fades in when
 *   ready, as any voice does. A file that will not come (offline, a server error) is asked again only after a pause
 *   that grows each time (RETRY_MS, four times longer each time, up to RETRY_MAX_MS); one that came and will not
 *   decode is never asked again. Either way the sprite stays silent and nothing throws.
 * - Looped from loopStart to loopEnd (SPRITE_LOOPS): each file is its loop with the loop's own last 0.3 s before it
 *   and first 0.3 s after it, so the join is seamless whatever silence a browser's MP3 decoder puts at the start.
 * - Two of a kind are never one loop doubled: each starts at a place in the loop taken from its id and plays a
 *   couple of percent faster or slower (varyOf).
 * - One level for all (LOOP_GAIN): the files are all -24 LUFS, so they are as loud as each other to the ear, and
 *   none peaks past MASTER_PEAK (each file's own decoded peak is in SPRITE_LOOPS: a fire's or a sparkler's crackle
 *   peaks higher than a held hum of the same loudness), so touching a sprite none peaks past SPRITE_PEAK.
 * - The Gyre's file is mono; its circling is a slow pan side to side here.
 */

import { decodeAudio } from '../decodeAudio'

/**
 * The loudest a sprite sounds, touching it, at its loudest instant (a Seraph's crackle): about the hammer's clang at
 * its loudest (0.3 of files that peak near -3 dBFS, lib/sfxFiles.ts), so one beside you is plainly heard at an
 * ordinary volume and never over the hammer, the mine clink or a ship (owner, 2027-01-01: "I can barely hear them
 * without cranking my volume"). Held sounds sit far under it (RMS about 0.023, -33.1 LUFS touching).
 */
export const SPRITE_PEAK = 0.214
/** The most any file peaks, of full scale: the Seraph's 0.608 (each file's own is its `peak`, measured decoded). */
export const MASTER_PEAK = 0.61
/**
 * The one level for every loop, touching its sprite (times hearGain): MASTER_PEAK x LOOP_GAIN is under SPRITE_PEAK.
 * It was 0.075 (-46.5 LUFS touching, under a footstep): 13.4 dB louder now.
 */
export const LOOP_GAIN = 0.35
/** How far a sprite's loop plays faster or slower than its file, either way: two of a kind side by side differ. */
export const RATE_SPREAD = 0.02
/** The Gyre's pan side to side, cycles a second, and how far (of hard left to hard right). */
export const GYRE_PAN_HZ = 0.3
export const GYRE_PAN_DEPTH = 0.6

/** A sound's file (public/audio/sprites), its loop points, seconds into the decoded file, and its peak, of full scale. */
export interface SpriteLoop {
  file: string
  loopStart: number
  loopEnd: number
  peak: number
}

const loop = (file: string, length: number, peak: number): SpriteLoop => ({ file, loopStart: 0.3, loopEnd: Math.round((0.3 + length) * 10000) / 10000, peak })

/**
 * Every sound's loop, by the sound's id (SOUND_OF): checked seamless at four decoder delays, and each one's peak
 * measured on the decoded file (ffmpeg astats).
 */
export const SPRITE_LOOPS: Readonly<Record<string, SpriteLoop>> = {
  breath: loop('wire-jelly.mp3', 10, 0.365),
  flutter: loop('glyph-moth.mp3', 8, 0.43),
  fold: loop('fold.mp3', 12, 0.22),
  glass: loop('shard-school.mp3', 11, 0.482),
  glide: loop('eel-of-light.mp3', 10, 0.326),
  wood: loop('branch.mp3', 13, 0.371),
  ember: loop('lights.mp3', 9, 0.585),
  crystal: loop('lattice.mp3', 12, 0.219),
  circle: loop('gyre.mp3', 7.4112, 0.391),
  blips: loop('lamp-grid.mp3', 7.2, 0.393),
  whistle: loop('dart.mp3', 6, 0.39),
  sweep: loop('ray.mp3', 10, 0.374),
  fire: loop('seraph.mp3', 12, 0.608),
  paper: loop('paper-crane.mp3', 9, 0.462),
  twang: loop('knot.mp3', 11, 0.384),
  fizz: loop('corona.mp3', 8, 0.5),
  hum: loop('tessel.mp3', 12, 0.243),
  bells: loop('lifeship.mp3', 14, 0.264),
}

/** The sound that circles (the Gyre's). */
const CIRCLING = 'circle'

/** Where a sound's file is served from. */
export const spriteLoopUrl = (file: string): string => `${import.meta.env.BASE_URL}audio/sprites/${file}`

/** A number from -1 to 1 for a sprite's id (FNV-1a): how its loop varies (the same for everyone). */
export function varyOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) / 4294967295) * 2 - 1
}

/** Where in its loop a sprite's sound starts, 0 to 1 of the loop, from its id. */
export const startShareOf = (id: string): number => Math.min(0.999, Math.max(0, (varyOf(`${id}:start`) + 1) / 2))

/** A sprite's loop playing. */
export interface SpriteVoice {
  /** Stop every source at `at` (the context's clock). */
  stop(at: number): void
}

/**
 * Play `buffer` (sound `sound`'s file) for sprite `id` from `now` into `out`, looped from its loopStart to its loopEnd,
 * starting at the sprite's own place in the loop and at its own rate.
 */
export function startLoop(ac: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, sound: string, id: string, now: number): SpriteVoice | null {
  const l = SPRITE_LOOPS[sound]
  if (!l) return null
  const end = Number.isFinite(buffer.duration) && buffer.duration > 0 ? Math.min(l.loopEnd, buffer.duration) : l.loopEnd
  const start = Math.min(l.loopStart, end)
  const src = ac.createBufferSource()
  src.buffer = buffer
  src.loop = true
  src.loopStart = start
  src.loopEnd = end
  src.playbackRate.setValueAtTime(1 + RATE_SPREAD * varyOf(id), now)
  const sources: AudioScheduledSourceNode[] = [src]
  let to: AudioNode = out
  if (sound === CIRCLING && typeof ac.createStereoPanner === 'function') {
    const p = ac.createStereoPanner()
    p.pan.setValueAtTime(0, now)
    p.connect(out)
    const lfo = ac.createOscillator()
    lfo.frequency.setValueAtTime(GYRE_PAN_HZ * (1 + RATE_SPREAD * varyOf(id)), now)
    const depth = ac.createGain()
    depth.gain.setValueAtTime(GYRE_PAN_DEPTH, now)
    lfo.connect(depth)
    depth.connect(p.pan)
    lfo.start(now)
    sources.push(lfo)
    to = p
  }
  src.connect(to)
  src.start(now, start + startShareOf(id) * Math.max(0, end - start))
  return {
    stop(at: number): void {
      for (const s of sources) { try { s.stop(at) } catch { /* stopped already */ } }
    },
  }
}

/** A file not come (offline, a server error) is asked again after this long, ms, four times longer each time in a row. */
export const RETRY_MS = 15_000
/** The longest pause between asks, ms. */
export const RETRY_MAX_MS = 10 * 60_000

export interface LoopFileDeps {
  /** The file's bytes; rejects when it will not come. */
  fetch: (url: string) => Promise<ArrayBuffer>
  /** Decode bytes on a context; rejects when they cannot be decoded here. */
  decode: (ac: BaseAudioContext, bytes: ArrayBuffer) => Promise<AudioBuffer>
  /** The clock the pauses read, ms. */
  clock: () => number
}

const FILE_DEPS: LoopFileDeps = {
  fetch: async (url) => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${res.status}`)
    return res.arrayBuffer()
  },
  decode: decodeAudio,
  clock: () => Date.now(),
}

interface FileState {
  ac: BaseAudioContext | null
  buffer: AudioBuffer | null
  loading: boolean
  /** Would not decode here: never asked again. */
  bad: boolean
  retryAt: number
  wait: number
}

/** The sprites' loop files: fetched the first time each is asked for, decoded once, kept for the session. */
export class SpriteLoopFiles {
  private files = new Map<string, FileState>()
  private deps: LoopFileDeps

  constructor(deps: Partial<LoopFileDeps> = {}) {
    this.deps = { ...FILE_DEPS, ...deps }
  }

  /** `sound`'s decoded file on `ac`, or null (and it is asked for, unless it is coming or pausing). Never throws. */
  get(ac: BaseAudioContext, sound: string): AudioBuffer | null {
    const l = SPRITE_LOOPS[sound]
    if (!l) return null
    let f = this.files.get(l.file)
    if (f && f.buffer && f.ac === ac) return f.buffer
    if (!f) { f = { ac: null, buffer: null, loading: false, bad: false, retryAt: -Infinity, wait: 0 }; this.files.set(l.file, f) }
    if (f.loading || f.bad || this.deps.clock() < f.retryAt) return null
    this.load(ac, l.file, f)
    return null
  }

  /** Whether `sound`'s file is decoded on `ac` (for tests and checks). */
  has(ac: BaseAudioContext, sound: string): boolean {
    const l = SPRITE_LOOPS[sound]
    const f = l && this.files.get(l.file)
    return !!f && !!f.buffer && f.ac === ac
  }

  private load(ac: BaseAudioContext, file: string, f: FileState): void {
    f.loading = true
    f.buffer = null
    const failed = (): void => {
      f.loading = false
      f.wait = f.wait ? Math.min(RETRY_MAX_MS, f.wait * 4) : RETRY_MS
      f.retryAt = this.deps.clock() + f.wait
    }
    let bytes: Promise<ArrayBuffer>
    try { bytes = this.deps.fetch(spriteLoopUrl(file)) } catch { failed(); return }
    bytes.then(
      (b) => {
        let decoded: Promise<AudioBuffer>
        try { decoded = this.deps.decode(ac, b) } catch { f.loading = false; f.bad = true; return }
        decoded.then(
          (buffer) => { f.loading = false; f.buffer = buffer; f.ac = ac; f.wait = 0 },
          () => { f.loading = false; f.bad = true },
        )
      },
      failed,
    )
  }
}

/** The one set of files the app's bank uses. */
export const spriteLoopFiles = new SpriteLoopFiles()
