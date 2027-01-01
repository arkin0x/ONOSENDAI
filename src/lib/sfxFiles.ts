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
 * A rare block mined into your bag has its own sound in place of `mine`
 * (owner, 2026-12-11: "special sounds for mining rare blocks"): one per tier
 * of the rare band (RARE_TIERS), Glowcore to Genesis shard, escalating with
 * rarity. Each opens with its own glass strike where the clink sits, so it
 * replaces the mine sound and never plays over it. They are our own,
 * synthesised by scripts/rare-sfx-render.mjs, CC0, about 95 KB together,
 * fetched only when TERRAIN opens (preloadSfxFiles 'rare'), never by WALK.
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

/**
 * The rare band's tiers, commonest first (DECK-0009 ground revision 4, the
 * owner's doubling curve of 2026-12-06): each block's id (lib/terrain/blocks.ts),
 * its sound, and the hours of active surveying it takes on average to hold
 * one (lib/terrain/generate.ts RARE_HOURS_R4; Glowcore, a vein, about 1).
 */
export const RARE_TIERS = [
  { id: 42, name: 'Glowcore', sound: 'glowcore', hours: 1 },
  { id: 193, name: 'Voidpearl', sound: 'voidpearl', hours: 2 },
  { id: 194, name: 'Auroric', sound: 'auroric', hours: 4 },
  { id: 195, name: 'Chronite', sound: 'chronite', hours: 8 },
  { id: 43, name: 'Gibsonite', sound: 'gibsonite', hours: 16 },
  { id: 196, name: 'Singularity core', sound: 'singularity', hours: 32 },
  { id: 192, name: 'Relic shard', sound: 'relic', hours: 64 },
  { id: 197, name: 'Genesis shard', sound: 'genesis', hours: 128 },
] as const

/**
 * Each rare tier's variants (public/audio/blocks/rare-*): the commoner tiers,
 * met in runs (Glowcore comes in veins), have two or three; the rarest four
 * one each, a signature that is always the same.
 */
export const RARE_FILES = {
  glowcore: ['rare-glowcore-1', 'rare-glowcore-2', 'rare-glowcore-3'],
  voidpearl: ['rare-voidpearl-1', 'rare-voidpearl-2'],
  auroric: ['rare-auroric-1', 'rare-auroric-2'],
  chronite: ['rare-chronite-1', 'rare-chronite-2'],
  gibsonite: ['rare-gibsonite-1'],
  singularity: ['rare-singularity-1'],
  relic: ['rare-relic-1'],
  genesis: ['rare-genesis-1'],
} as const satisfies Record<typeof RARE_TIERS[number]['sound'], readonly string[]>

export type RareSound = keyof typeof RARE_FILES

/**
 * The striking tools' clangs (public/audio/tools; owner, 2026-12-26: "clang on each hit ... the Compiler's clang is
 * deeper"): one on each quick hit that loosens a placed block, four variants each, never the same twice running. Cut
 * from one CC0 anvil recording (public/audio/tools/CREDITS.md); the Compiler's has a synthesised body under it.
 * Fetched the first time a striking tool is in hand (preloadSfxFiles 'tools').
 */
export const TOOL_FILES = {
  /** HAMMER_CLANG: the Hammer's hit. */
  hammerClang: ['hammer-1', 'hammer-2', 'hammer-3', 'hammer-4'],
  /** COMPILER_CLANG: the Compiler's hit, deeper. */
  compilerClang: ['compiler-1', 'compiler-2', 'compiler-3', 'compiler-4'],
} as const
export type ToolSound = keyof typeof TOOL_FILES
/** The hook names the clangs go by: HAMMER_CLANG and COMPILER_CLANG. */
export const HAMMER_CLANG: ToolSound = 'hammerClang'
export const COMPILER_CLANG: ToolSound = 'compilerClang'

/**
 * The gravity wells' sounds (public/audio/wells; owner, 2026-12-27: "one when you enter their pull, one when you land on
 * their surface", and 2026-12-28: "can we jazz it up a bit?"): a placed well's and a wild one's of each, one file each,
 * about 80 KB together. Layered from Mixkit recordings and our own synthesis by scripts/well-sfx-render.mjs
 * (public/audio/wells/CREDITS.md); not under the code licence (NOTICE.md). Fetched with the block sounds when WALK runs
 * (lib/sfx.ts preloadSfx); until they come, lib/sfxWell.ts synthesises a plainer sound in their place.
 */
export const WELL_FILES = {
  /** A well's pull takes you: a low rumble throbbing and rising, a woosh and air over it. */
  wellEnter: ['well-enter'],
  /** A wild well's: the rumble lurching, under a twisted jungle. */
  wellEnterWild: ['well-enter-wild'],
  /** Two feet landing on a placed well's core, the soles grinding as they settle, and the core ringing like a struck plate. */
  wellLand: ['well-land'],
  /** Two feet landing on a wild well's core: it cracks, dirt crumbles, a flame whooshes up, a deep sour bell tolls under it. */
  wellLandWild: ['well-land-wild'],
} as const
export type WellFileSound = keyof typeof WELL_FILES

/**
 * A parking orbit's sounds (public/audio/orbit; owner, 2026-12-31: "a soft slow beeping, and as you get closer the
 * beeping gets faster, and when you are successfully in the orbit docked the beeping should stop and give you a success
 * noise"): the guidance beep and the lock. Layered from real recordings by scripts/orbit-sfx-render.mjs
 * (public/audio/orbit/CREDITS.md). Fetched on their own (the 'orbit' bank) the first time a tube shows, while sound
 * may be heard (store/orbitSounds.ts); silent until they come.
 */
export const ORBIT_FILES = {
  /** One soft guidance beep: played on a gap that quickens as the ship closes on the tube. */
  orbitBeep: ['orbit-beep'],
  /** Docked: a soft latch and a rising chime. */
  orbitLock: ['orbit-lock'],
} as const
export type OrbitFileSound = keyof typeof ORBIT_FILES

/**
 * The Brawler's gatling (public/audio/brawler; owner, 2026-12-28: "sound demo A is good"): the spin-up, the fire loop,
 * the spin-down, the thunder tail and three hits on a block, about 145 KB together. Built from real rotary cannon
 * recordings (public domain and CC0), Mixkit recordings and our own synthesis (public/audio/brawler/CREDITS.md); not
 * under the code licence (NOTICE.md). lib/ships/sound/gatlingSound.ts plays them itself (the loop and its crossfades),
 * so they are not lib/sfx.ts sounds; fetched when you sit in a seat with FIRE (preloadSfxFiles 'brawler').
 */
/**
 * Which of the sound designer's dry spins the gatling plays once its rounds run out (owner, 2026-12-29, round 11: "it
 * should change to a rapid metallic spinning noise, indicating its out of ammo"; onosendai brawler-dry-spin-sound-
 * 2026-12-29): A, the owner's pick (2026-12-29). Swapping is this one line, with the set's file in public/audio/brawler
 * as gun-dry-spin-<set>.mp3 and its sources in CREDITS.md.
 */
export const DRY_SPIN_SET = 'a' as const

export const GUN_FILES = {
  spinUp: ['gun-spin-up'],
  /** The 3 s loop twice over: the app loops GUN_LOOP_START to GUN_LOOP_END, inside it. */
  fireLoop: ['gun-fire-loop'],
  spinDown: ['gun-spin-down'],
  tail: ['gun-tail'],
  hit: ['gun-hit-1', 'gun-hit-2', 'gun-hit-3'],
  /** Out of rounds: the barrels spinning dry, the 3 s loop three times over (looped GUN_DRY_LOOP, the middle one), and the bolt closing on nothing. */
  drySpin: [`gun-dry-spin-${DRY_SPIN_SET}`],
  dryClack: ['gun-dry-clack'],
} as const
export type GunFile = typeof GUN_FILES[keyof typeof GUN_FILES][number]

/**
 * The Brawler's other sounds (public/audio/brawler; owner, 2026-12-29: "these sound great"): a block the gatling breaks
 * loose, GATHER's tractor beam (its start, the loop three times over, played from TRACTOR_LOOP_START to TRACTOR_LOOP_END
 * inside it, its stop, a block docking), ULTRASURVEY's charge and burst, the WORK PAD set down and folded, and an Ammo Can fed to the gun. Real
 * recordings (Freesound CC0 and Mixkit) with a synthesised layer under them (CREDITS.md). Played by
 * lib/ships/sound/utilitySounds.ts, gatlingSound.ts (blockBreak) and ammoCanSound.ts, in the 'brawler' bank.
 */
export const BRAWLER_MORE_FILES = {
  blockBreak: ['block-break-c-1', 'block-break-c-2', 'block-break-c-3', 'block-break-c-4', 'block-break-c-5'],
  canLoaded: ['ammo-loaded'],
  tractorStart: ['tractor-start'],
  tractorLoop: ['tractor-loop'],
  tractorStop: ['tractor-stop'],
  tractorCatch: ['tractor-catch-1', 'tractor-catch-2', 'tractor-catch-3'],
  ultraCharge: ['ultrasurvey-charge'],
  ultraBurst: ['ultrasurvey-burst'],
  padOn: ['workpad-on'],
  padOff: ['workpad-off'],
} as const
export type BrawlerMoreFile = typeof BRAWLER_MORE_FILES[keyof typeof BRAWLER_MORE_FILES][number]

export type SfxFileSound = keyof typeof SFX_FILES | RareSound | ToolSound | WellFileSound | OrbitFileSound
export type SfxFile = typeof SFX_FILES[keyof typeof SFX_FILES][number] | typeof RARE_FILES[RareSound][number] | typeof TOOL_FILES[ToolSound][number] | typeof WELL_FILES[WellFileSound][number] | typeof ORBIT_FILES[OrbitFileSound][number] | GunFile | BrawlerMoreFile
export type SfxFileBuffers = Partial<Record<SfxFile, AudioBuffer>>

/** Every sound's variants. */
const FILES_OF: Readonly<Record<SfxFileSound, readonly SfxFile[]>> = { ...SFX_FILES, ...RARE_FILES, ...TOOL_FILES, ...WELL_FILES, ...ORBIT_FILES }

const RARE_BY_ID: ReadonlyMap<number, RareSound> = new Map(RARE_TIERS.map((t) => [t.id, t.sound]))

/** The rare tier's sound for a block's kind id, or null for every other block (lib/terrain/blocks.ts kindId). */
export function rareSoundOf(kind: number): RareSound | null {
  return RARE_BY_ID.get(kind) ?? null
}

/** A block kind's place in RARE_TIERS (0 Glowcore to 7 Genesis shard), or -1 when it is not rare. */
export function rareTierOf(kind: number): number {
  return RARE_TIERS.findIndex((t) => t.id === kind)
}

/** Whether a sound is a rare tier's. */
export const isRareSound = (sound: SfxFileSound): sound is RareSound => sound in RARE_FILES

/**
 * How loud each plays at its middle, 0 to 1 (the files peak at -1 dBFS).
 * About the message chime and the bounce for mine and place, a little over
 * them since a click is heard as quieter than a tone; footsteps well under,
 * low in the mix.
 */
export const SFX_FILE_LEVEL: Record<SfxFileSound, number> = {
  mine: 0.2, place: 0.18, step: 0.07,
  // The rare tiers open as loud as the mine clink and ring on under it: they grow by richness and length, never volume.
  glowcore: 0.18, voidpearl: 0.18, auroric: 0.17, chronite: 0.18, gibsonite: 0.18, singularity: 0.18, relic: 0.17, genesis: 0.18,
  // The clangs: their files peak near -3 dBFS and ring on, so they sit a little over the mine clink they come with.
  hammerClang: 0.3, compilerClang: 0.28,
  // The wells': long, low and full, so they sit by their loudness over 400 ms (about -28 dBFS, as the swarm pod's
  // warm-up), not their peak; a landing's strength (how hard you came down) scales it.
  wellEnter: 0.2, wellEnterWild: 0.18, wellLand: 0.22, wellLandWild: 0.19,
  // An orbit's: the beep soft and low in the mix (it repeats, under the engine), the lock about a well's landing.
  orbitBeep: 0.09, orbitLock: 0.2,
}

/**
 * How far each play's pitch (and speed with it) may wander from the file's,
 * either way. The rare tiers wander less, so each keeps its own colour; the
 * rarest four least, a signature heard as itself.
 */
export const SFX_FILE_PITCH: Record<SfxFileSound, number> = {
  mine: 0.08, place: 0.06, step: 0.08,
  glowcore: 0.04, voidpearl: 0.04, auroric: 0.03, chronite: 0.03, gibsonite: 0.02, singularity: 0.02, relic: 0.02, genesis: 0.02,
  hammerClang: 0.03, compilerClang: 0.02,
  wellEnter: 0.02, wellEnterWild: 0.02, wellLand: 0.03, wellLandWild: 0.03,
  orbitBeep: 0, orbitLock: 0.01,
}

/** How far each play's level may wander from SFX_FILE_LEVEL, either way, as a share of it. */
const LEVEL_SPREAD = 0.15

const buffers: SfxFileBuffers = {}
/** Files this browser could not decode: never fetched again this session (an old Safari, a damaged file). */
const undecodable = new Set<SfxFile>()
const RETRY_MS = 15_000
const RETRY_MAX_MS = 10 * 60_000

/**
 * The files fetched together: `blocks` (mine, place, step), asked for when
 * TERRAIN opens or WALK runs under GRAVITY, and `rare` (the rare tiers),
 * asked for only when TERRAIN opens, since only mining plays them.
 */
export type SfxBank = 'blocks' | 'rare' | 'tools' | 'wells' | 'brawler' | 'orbit'

interface BankState {
  files: readonly SfxFile[]
  loading: Promise<void> | null
  /** A file that would not come (offline, a server error): asked again only after `wait`, longer each time in a row. */
  retryAt: number
  wait: number
}

const banks: Record<SfxBank, BankState> = {
  blocks: { files: Object.values(SFX_FILES).flat(), loading: null, retryAt: -Infinity, wait: 0 },
  rare: { files: Object.values(RARE_FILES).flat(), loading: null, retryAt: -Infinity, wait: 0 },
  tools: { files: Object.values(TOOL_FILES).flat(), loading: null, retryAt: -Infinity, wait: 0 },
  wells: { files: Object.values(WELL_FILES).flat(), loading: null, retryAt: -Infinity, wait: 0 },
  orbit: { files: Object.values(ORBIT_FILES).flat(), loading: null, retryAt: -Infinity, wait: 0 },
  brawler: { files: [...Object.values(GUN_FILES).flat(), ...Object.values(BRAWLER_MORE_FILES).flat()], loading: null, retryAt: -Infinity, wait: 0 },
}

/** The bank a sound's files are in. */
export const bankOf = (sound: SfxFileSound): SfxBank => (isRareSound(sound) ? 'rare' : sound in TOOL_FILES ? 'tools' : sound in WELL_FILES ? 'wells' : sound in ORBIT_FILES ? 'orbit' : 'blocks')

const TOOL_FILE_NAMES: ReadonlySet<string> = new Set(Object.values(TOOL_FILES).flat())
const WELL_FILE_NAMES: ReadonlySet<string> = new Set(Object.values(WELL_FILES).flat())
const ORBIT_FILE_NAMES: ReadonlySet<string> = new Set(Object.values(ORBIT_FILES).flat())
const GUN_FILE_NAMES: ReadonlySet<string> = new Set([...Object.values(GUN_FILES).flat(), ...Object.values(BRAWLER_MORE_FILES).flat()])

/** Where a file is served from. */
export function sfxFileUrl(name: SfxFile): string {
  return `${import.meta.env.BASE_URL}audio/${TOOL_FILE_NAMES.has(name) ? 'tools' : WELL_FILE_NAMES.has(name) ? 'wells' : ORBIT_FILE_NAMES.has(name) ? 'orbit' : GUN_FILE_NAMES.has(name) ? 'brawler' : 'blocks'}/${name}.mp3`
}

/**
 * Fetch and decode every file of `names` (the blocks bank's, if left out)
 * into `into`, with `ac` (decodeAudio, the callback form every Safari has).
 * One that fails is left out (that variant is not picked); one that came and
 * would not decode is put in `bad`.
 */
export async function loadSfxFiles(ac: BaseAudioContext, into: SfxFileBuffers = {}, bad: Set<SfxFile> = new Set(), names: readonly SfxFile[] = banks.blocks.files): Promise<SfxFileBuffers> {
  await Promise.all(names.map(async (name) => {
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
 * Fetch a bank's files (`blocks` if left out), once. Only what is missing is
 * asked again, and only after a pause that grows with each failure in a row
 * (RETRY_MS, four times longer each time, up to RETRY_MAX_MS), each bank
 * keeping its own; a file that would not decode is never asked again this
 * session. Safe to call anywhere, and often. Callers ask only while sound
 * may be heard (lib/sfx.ts preloadSfx): this makes the audio context.
 */
export function preloadSfxFiles(now: number = Date.now(), bank: SfxBank = 'blocks'): void {
  const b = banks[bank]
  if (b.loading || now < b.retryAt) return
  if (b.files.every((n) => buffers[n] || undecodable.has(n))) return
  let ac: AudioContext | null = null
  try { ac = audioContext() } catch { ac = null }
  if (!ac) return
  b.loading = loadSfxFiles(ac, buffers, undecodable, b.files).then(() => {
    b.loading = null
    if (b.files.some((n) => !buffers[n] && !undecodable.has(n))) {
      b.wait = b.wait ? Math.min(RETRY_MAX_MS, b.wait * 4) : RETRY_MS
      b.retryAt = Date.now() + b.wait
    } else b.wait = 0
  })
}

/** A file's decoded sound, once it has come; null before (or when it would not decode). */
export const sfxBuffer = (name: SfxFile): AudioBuffer | null => buffers[name] ?? null

const lastPick = new Map<SfxFileSound, SfxFile>()

/** One of `sound`'s loaded variants, never the one it picked last when it has another; null when none is loaded. */
export function pickSfxFile(sound: SfxFileSound, bufs: SfxFileBuffers = buffers, random: () => number = Math.random): SfxFile | null {
  const have = FILES_OF[sound].filter((n) => !!bufs[n])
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
    if (bufs === buffers) preloadSfxFiles(Date.now(), bankOf(sound))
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
  undecodable.clear()
  for (const b of Object.values(banks)) { b.loading = null; b.retryAt = -Infinity; b.wait = 0 }
  lastPick.clear()
}
