/**
 * sfx.ts: the game's short sound effects, behind one call, `sfx.play(name)`
 * (arkinox, 2026-11-24: "make a PR that makes a bouncing sound effect when
 * you bounce on a shard ... for now this can be a shim").
 *
 * The first was `bounce`, played by WALK (store/useWalk.ts, (E)) each
 * time your own walker is launched off a bouncy shard, whether it landed on
 * the pad or stepped or walked onto a springboard, in step WALK and fluid
 * walk alike (both bounce through the same two places). It is decided by the
 * bounce actually happening, never by a field, so every bouncy shard sounds
 * it: the tutorial's trampoline, every shard already placed, every one
 * imported. Nothing is written into a payload or the spec.
 *
 * SHIM: the bounce's sound is DEFAULT_BOUNCE, the default bounce until
 * DECK-0003 SFX. When the spec gives a shard a sound of its own, the
 * shard's sound is chosen where the bounce is (useWalk's bounceOff and
 * padLaunch know the pad) and handed here in place of the default; the gates
 * below stay the same for every sound.
 *
 * Since owner item #35 (2026-12-09) three more are recordings, CC0, a few
 * variants each (lib/sfxFiles.ts): `mine` and `place`, played by your own
 * block mined or placed (store/useTerrain.ts), and `step`, a footstep while
 * you walk under GRAVITY (store/footsteps.ts). Only your own: nobody else's
 * block or walk sounds, as no other sound effect does.
 *
 * Since 2026-12-11 (owner: "special sounds for mining rare blocks") a rare
 * block mined into your bag plays its tier's sound IN PLACE of `mine`
 * (lib/sfxFiles.ts RARE_TIERS, Glowcore to Genesis shard): one sound, never
 * both. Until its files have come it falls back to a mine clink, so a block
 * mined is never silent.
 *
 * Since 2026-12-28 a gravity well has two (owner, 2026-12-27: "one when you enter their pull, one when you land on
 * their surface"), synthesised (lib/sfxWell.ts), a wild well's a little richer: store/wellSounds.ts plays each once
 * an entry and once a landing.
 *
 * The bounce is synthesised on the spot through the one audio context (lib/audioContext,
 * the ruling of 2026-10-23: one audio plumbing, never a second context), as
 * the chime and the OPEN ceremony are: no file to download, nothing to
 * license. A few nodes are made per sound, never per frame.
 *
 * A sound is let out only when:
 *   - the page is not Cyberspace TV's broadcast, and TV is not on (TV plays
 *     no game sounds; the stream carries only its music);
 *   - the page is visible: no sound from a tab in the background;
 *   - Sound effects is on in Settings > Effects (store/sfxSwitch; owner,
 *     2026-11-24), kept per identity, on by default;
 *   - MUTE ALL (NOW PLAYING; store/useSoundMutes) is off. The app has no
 *     volume of its own: TV's music keeps its own (store/useTvMusic), and a
 *     sound effect is as quiet as the message chime;
 *   - the same sound did not play within its gap (SFX_GAP_MS), so a run of
 *     quick bounces sounds as a run, not a pile.
 * The browser holds sound back until the page is touched, and again after a
 * quiet spell ('suspended', or 'interrupted' on iOS Safari). Where it is held
 * back, this asks for it (wantSound, for the first unlock) and the sound
 * waits for the context to run (lib/audioWake whenRunning): it plays the
 * moment it does, unless that is more than SFX_LATE_MS after it was asked
 * for, when a boing would land after the bounce (owner, 2026-12-18: the
 * first sound after a quiet spell was lost; it waited only 80 ms).
 */

import { audioContext, wantSound } from './audioContext'
import { SFX_LATE_MS, whenRunning } from './audioWake'
import { onceEvery } from './buzz'
import { isBroadcast } from './tv/broadcast'
import { tvIsOn } from '../store/tvOn'
import { useSoundMutes } from '../store/useSoundMutes'
import { sfxOn } from '../store/sfxSwitch'
import { RARE_FILES, playSfxFile, preloadSfxFiles, type RareSound, type SfxFileSound } from './sfxFiles'
import { MOSS_JUMP, MOSS_CATCH, MOSS_LAND, MOSS_LET_GO } from './sfxMoss'
import { WELL_ENTER, WELL_ENTER_WILD, WELL_LAND, WELL_LAND_WILD } from './sfxWell'

/** The sounds there are. */
export type SfxName = 'bounce' | 'blueprint' | 'madeMine' | 'madePlace' | 'mossCatch' | 'mossLetGo' | 'mossJump' | 'mossLand' | WellSound | SfxFileSound

/** A gravity well's sounds (lib/sfxWell.ts): entering its pull, and landing on its core; a wild well's own of each. */
export type WellSound = 'wellEnter' | 'wellEnterWild' | 'wellLand' | 'wellLandWild'

/**
 * A sound: scheduled at `t0` on the context's clock, with `strength`, 0 to
 * 1, how hard the moment was (for a bounce, how high it launches).
 */
export type SfxVoice = (ac: AudioContext, t0: number, strength: number) => void

/** The least time between two plays of the same sound, ms. */
export const SFX_GAP_MS: Record<SfxName, number> = {
  bounce: 150, blueprint: 1500, mine: 60, place: 60, step: 180, madeMine: 60, madePlace: 60, mossCatch: 250, mossLetGo: 250, mossJump: 120, mossLand: 120,
  glowcore: 60, voidpearl: 60, auroric: 60, chronite: 60, gibsonite: 60, singularity: 60, relic: 60, genesis: 60,
  hammerClang: 70, compilerClang: 70,
  // A well's: never over itself (store/wellSounds.ts says when, once an entry and once a landing).
  wellEnter: 1500, wellEnterWild: 1500, wellLand: 400, wellLandWild: 400,
  // An orbit's (store/orbitSounds.ts): the beep at most 5 a second, its fastest; the lock once.
  orbitBeep: 150, orbitLock: 1500,
}

/** The loudest a bounce gets: about the message chime's (lib/chime.ts, 0.08). */
const BOUNCE_PEAK = 0.07

/**
 * DEFAULT BOUNCE UNTIL DECK-0003 SFX: a soft "boing" under 0.4 s, a
 * triangle swept up fast and easing back down with a quick wobble, a
 * quiet sine an octave above for a little shine, through a lowpass so it
 * never buzzes. A higher launch is a little deeper and a little longer.
 */
export const DEFAULT_BOUNCE: SfxVoice = (ac, t0, strength) => {
  const s = Math.min(1, Math.max(0, strength))
  const f0 = 260 - 80 * s
  const len = 0.3 + 0.06 * s
  const end = t0 + len
  const out = ac.createGain()
  out.gain.setValueAtTime(0.0001, t0)
  out.gain.exponentialRampToValueAtTime(BOUNCE_PEAK, t0 + 0.006)
  out.gain.exponentialRampToValueAtTime(0.0001, end)
  out.connect(ac.destination)
  const soft = ac.createBiquadFilter()
  soft.type = 'lowpass'
  soft.frequency.setValueAtTime(2400, t0)
  soft.Q.setValueAtTime(0.7, t0)
  soft.connect(out)
  // The wobble: a slow sine bending the pitch, dying away with the sound.
  const wobble = ac.createOscillator()
  wobble.type = 'sine'
  wobble.frequency.setValueAtTime(18, t0)
  wobble.start(t0)
  wobble.stop(end + 0.02)
  for (const [mul, type, level] of [[1, 'triangle', 1], [2, 'sine', 0.2]] as const) {
    // The wobble's depth in Hz, scaled with the note, so the octave bends with the tone it shines over.
    const depth = ac.createGain()
    depth.gain.setValueAtTime(f0 * mul * 0.15, t0)
    depth.gain.exponentialRampToValueAtTime(mul, end)
    wobble.connect(depth)
    const osc = ac.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(f0 * mul, t0)
    osc.frequency.exponentialRampToValueAtTime(f0 * mul * 2.4, t0 + 0.07)
    osc.frequency.exponentialRampToValueAtTime(f0 * mul * 1.5, end)
    depth.connect(osc.frequency)
    if (level === 1) osc.connect(soft)
    else {
      const quiet = ac.createGain()
      quiet.gain.setValueAtTime(level, t0)
      osc.connect(quiet)
      quiet.connect(soft)
    }
    osc.start(t0)
    osc.stop(end + 0.02)
  }
}

/** The loudest a new blueprint's sound gets: the message chime's (lib/chime.ts, 0.08), a little under. */
const BLUEPRINT_PEAK = 0.07

/**
 * A NEW BLUEPRINT (hud/BlueprintUnlockChip.tsx), on the clock of its picture (lib/blueprint/unlockReveal.ts): five
 * soft ticks rising as its blocks come out of the smoke, then one bell of two notes a fourth apart as the light
 * crosses it, ringing out for half a second. Under 1.3 s, our own, synthesised as the bounce is: no file. `strength`
 * is not used.
 */
export const NEW_BLUEPRINT: SfxVoice = (ac, t0) => {
  const soft = ac.createBiquadFilter()
  soft.type = 'lowpass'
  soft.frequency.setValueAtTime(5200, t0)
  soft.Q.setValueAtTime(0.5, t0)
  soft.connect(ac.destination)
  // The blocks: D5 up a pentatonic step each, short and quiet, each a little louder than the last.
  const ticks = [587.33, 659.25, 783.99, 880, 987.77]
  ticks.forEach((freq, i) => {
    const at = t0 + 0.1 + i * 0.1
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(BLUEPRINT_PEAK * (0.28 + 0.06 * i), at + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.085)
    g.connect(soft)
    const osc = ac.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, at)
    osc.connect(g)
    osc.start(at)
    osc.stop(at + 0.1)
  })
  // The light: D6 and G6 together, a quiet octave over the first for shine, let ring.
  const bell = t0 + 0.64
  for (const [freq, level, len] of [[1174.66, 1, 0.6], [1567.98, 0.7, 0.55], [2349.32, 0.22, 0.32]] as const) {
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, bell)
    g.gain.exponentialRampToValueAtTime(BLUEPRINT_PEAK * level, bell + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, bell + len)
    g.connect(soft)
    const osc = ac.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, bell)
    osc.connect(g)
    osc.start(bell)
    osc.stop(bell + len + 0.02)
  }
}

/**
 * A material set in or taken out: a short struck note, metal where rock clicks. Three partials that are not in tune
 * with each other, the higher ones gone first. Our own, synthesised: no file. `base` is the lowest partial, in Hz.
 */
const struck = (base: number, len: number): SfxVoice => (ac, t0, strength) => {
  const f = base * (0.97 + 0.06 * Math.random())
  for (const [mul, level, share] of [[1, 1, 1], [2.76, 0.5, 0.6], [5.4, 0.25, 0.3]] as const) {
    const end = t0 + len * share
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.05 * level * strength), t0 + 0.003)
    g.gain.exponentialRampToValueAtTime(0.0001, end)
    g.connect(ac.destination)
    const osc = ac.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(f * mul, t0)
    osc.connect(g)
    osc.start(t0)
    osc.stop(end + 0.02)
  }
}

/** A recorded sound's voice (lib/sfxFiles.ts): one variant, `strength` its level; silent until the files have come. */
const fileVoice = (sound: SfxFileSound): SfxVoice => (ac, t0, strength) => { playSfxFile(ac, t0, sound, strength) }

/** A rare tier's voice: its own recording in place of the mine clink, or the clink while its files have not come. */
const rareVoice = (sound: RareSound): SfxVoice => (ac, t0, strength) => {
  if (!playSfxFile(ac, t0, sound, strength)) playSfxFile(ac, t0, 'mine', strength)
}

/** A well's voice: its recording (lib/sfxFiles.ts WELL_FILES), or while that has not come, the plainer synthesised one. */
const wellVoice = (sound: WellSound, plain: SfxVoice): SfxVoice => (ac, t0, strength) => {
  if (!playSfxFile(ac, t0, sound, strength)) plain(ac, t0, strength)
}

/** Each sound's voice. Bounce: the shim above, until DECK-0003 gives shards sounds. */
const VOICES = {
  bounce: DEFAULT_BOUNCE, blueprint: NEW_BLUEPRINT, mine: fileVoice('mine'), place: fileVoice('place'), step: fileVoice('step'),
  madeMine: struck(620, 0.3), madePlace: struck(410, 0.22),
  hammerClang: fileVoice('hammerClang'), compilerClang: fileVoice('compilerClang'),
  mossCatch: MOSS_CATCH, mossLetGo: MOSS_LET_GO, mossJump: MOSS_JUMP, mossLand: MOSS_LAND,
  wellEnter: wellVoice('wellEnter', WELL_ENTER), wellEnterWild: wellVoice('wellEnterWild', WELL_ENTER_WILD),
  wellLand: wellVoice('wellLand', WELL_LAND), wellLandWild: wellVoice('wellLandWild', WELL_LAND_WILD),
  orbitBeep: fileVoice('orbitBeep'), orbitLock: fileVoice('orbitLock'),
  ...Object.fromEntries(Object.keys(RARE_FILES).map((r) => [r, rareVoice(r as RareSound)])),
} as Record<SfxName, SfxVoice>

const played = new Map<string, number>()

/** Whether a sound effect may be heard now: not TV, a visible page, Sound effects on, MUTE ALL off. */
export function sfxAllowed(): boolean {
  if (isBroadcast() || tvIsOn()) return false
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false
  return !useSoundMutes.getState().master && sfxOn()
}

/**
 * Play `name` with `strength`, 0 to 1 (clamped): how hard a bounce was, or a
 * recording's level (full when left out). Safe to call anywhere and
 * fails silent. True when it was let through the gates (it sounds, or will
 * the moment the browser lets sound out); false when a gate kept it quiet.
 */
function play(name: SfxName, strength: number = name === 'bounce' ? 0 : 1, now: number = performance.now()): boolean {
  if (!sfxAllowed()) return false
  if (!onceEvery(played, name, now, SFX_GAP_MS[name])) return false
  try {
    const ac = audioContext()
    if (!ac) return false
    const voice = VOICES[name]
    // Held back: ask for sound (the first unlock waits for a tap); the sound waits for the context, never lost.
    if (ac.state !== 'running') wantSound()
    return whenRunning(ac, (c, t0) => voice(c, t0, strength), { lateMs: SFX_LATE_MS, now, still: sfxAllowed })
  } catch {
    return false
  }
}

/**
 * Fetch the recordings (lib/sfxFiles.ts), but only while a sound effect may
 * be heard: under MUTE ALL, Sound effects off, TV or a hidden page nothing is
 * fetched and no audio context is made. Callers ask again later
 * (store/footsteps.ts asks every frame in WALK until they are asked for).
 * The wells' come with them (WALK, where wells pull you).
 * `rare` asks for the rare tiers' too (TERRAIN, where blocks are mined);
 * WALK never fetches them. True when the files were asked for (or already are).
 */
export function preloadSfx(rare = false): boolean {
  if (!sfxAllowed()) return false
  preloadSfxFiles()
  preloadSfxFiles(Date.now(), 'wells')
  if (rare) preloadSfxFiles(Date.now(), 'rare')
  return true
}

/** Fetch the striking tools' clangs (lib/sfxFiles.ts TOOL_FILES), under the same gates: the first time a Hammer or a Compiler is in hand. */
export function preloadToolSfx(): boolean {
  if (!sfxAllowed()) return false
  preloadSfxFiles(Date.now(), 'tools')
  return true
}

/** The one door every sound effect goes through. */
export const sfx = { play }

/** For tests: forget when each sound last played. */
export function resetSfx(): void {
  played.clear()
}
