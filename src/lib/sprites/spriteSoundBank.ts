/**
 * spriteSoundBank.ts - the sprites near you, heard (owner, 2026-12-25; lib/sprites/spriteSound.ts holds the rules,
 * lib/sprites/spriteLoops.ts the recorded loops).
 *
 * scene/Sprites.tsx hands `update` the sprites near your avatar a few times a second. The loudest MAX_VOICES in range
 * sound, each its kind's own loop, as loud as hearGain says for how near it is, panned to where it is as you face.
 * Each comes in smoothly (FADE_S) once its file has come (fetched the first time its kind is chosen). One a nearer one
 * takes the place of goes out in FADE_S. One that leaves range, goes out of view or is gone (it vanished, or the
 * frame no longer lists it) trails off over TAIL_S from where it was last heard, never cut short (owner, 2026-12-31:
 * "some of them disappear very quickly"), and keeps its place among the MAX_VOICES while it does unless a sprite
 * louder than it now wants the place, so a quick one passing is heard out. If it comes back in the meantime it
 * carries on. Only a sprite whose file has come is chosen (a kind's file is asked for as soon as one is near enough
 * to follow, `prefetch`, so it is ready by the time it is heard). Nothing is made for a sprite out of range, and with
 * none in range there is not one node.
 *
 * It goes through the one audio context (lib/audioContext) and the Sound effects gates (lib/sfx.ts sfxAllowed: the
 * Settings switch, MUTE ALL, TV, a hidden page): while any is shut, every voice fades out at once and none starts
 * (installSpriteSoundGates hears a mute or the page hidden even while no frame is drawn, and a watchdog trails every
 * voice off when the updates stop for STALE_MS, as they do under the workshop bench or a game). While the browser
 * holds sound back nothing is made, and sound is asked for (lib/audioContext wantSound: the next tap lets it out, so
 * a sprite can be the first sound) and the context asked to run at most once a WAKE_MS. Every loop is at LOOP_GAIN
 * touching it, so none peaks past SPRITE_PEAK, and those sounding together are turned down alike once their summed
 * power passes TOGETHER_MOST.
 */

import { audioContext, wantSound } from '../audioContext'
import { wakeAudio } from '../audioWake'
import { sfxAllowed } from '../sfx'
import { useSoundMutes } from '../../store/useSoundMutes'
import { useSfxSwitch } from '../../store/sfxSwitch'
import { MAX_VOICES, pickVoices, soundOf, type HeardSprite } from './spriteSound'
import { LOOP_GAIN, spriteLoopFiles, startLoop, type SpriteLoopFiles, type SpriteVoice } from './spriteLoops'

/** How long a voice takes to come in or go out, about, seconds (a time constant of a third of it). */
export const FADE_S = 0.3
/**
 * How long a sprite that leaves range, goes out of view or is gone trails off, seconds, from where it was last heard:
 * by then it is under a hundredth of its last level (a time constant of a fifth of it), and its place is free.
 */
export const TAIL_S = 1.5
/** How far a pan is drawn in toward the middle: a sprite beside you is heard to that side, never in one ear only. */
export const PAN_SHARE = 0.7
/**
 * Without an update for this long, ms, every voice trails off (TAIL_S): the scene's frames have stopped (the workshop
 * bench or a game covering it, or anything else that pauses them), and a loop must not go on at its last level
 * meanwhile. Long enough that a hitch (a chunk locking) is no dropout; frames back within the tail carry on.
 */
export const STALE_MS = 1500
/** While the browser holds sound back, the context is asked to run at most once in this long, ms. */
export const WAKE_MS = 1000
/** How often the watchdog looks, ms. */
export const WATCH_MS = 250
/**
 * The most the sprites sounding together add up to, in voices touching you (hearGain 1 each), summed by power (the
 * square root of the sum of their squares, as separate sounds add up to the ear): past it all are turned down alike,
 * so several near you are never much louder than one beside you, and a crowd of far ones is not turned down for
 * nothing.
 */
export const TOGETHER_MOST = 1.2
/** Changes of level smaller than this share are not sent. */
const LEVEL_EPSILON = 0.03

interface Live {
  sound: string
  voice: SpriteVoice
  level: GainNode
  panner: StereoPannerNode | null
  /** The level and pan last sent. */
  gain: number
  pan: number
  /** How loud it was last heard, 0 to 1 (hearGain): a tail's starting loudness. */
  heard: number
  /** Trailing off since `tailFrom`: its place is kept until `tailUntil` on the context's clock. Absent while heard. */
  tailFrom?: number
  tailUntil?: number
}

export interface BankDeps {
  /** The context, or null where there is none. */
  context: () => AudioContext | null
  /** Whether a sound effect may be heard now. */
  allowed: () => boolean
  /** Ask a held-back context to run again. */
  wake: (ac: AudioContext) => void
  /** Ask for sound: the next tap lets a held-back context out (lib/audioContext wantSound). */
  want: () => void
  /** Let a voice's last nodes go after they have stopped. */
  later: (f: () => void, ms: number) => void
  /** The clock the watchdog reads, ms. */
  clock: () => number
  /** The loops' files, fetched as they are first needed. */
  files: Pick<SpriteLoopFiles, 'get'>
}

const DEPS: BankDeps = {
  context: audioContext,
  allowed: sfxAllowed,
  wake: wakeAudio,
  want: wantSound,
  later: (f, ms) => { setTimeout(f, ms) },
  clock: () => performance.now(),
  files: spriteLoopFiles,
}

export class SpriteSoundBank {
  private live = new Map<string, Live>()
  private deps: BankDeps
  private updated = -Infinity
  private woke = -Infinity

  constructor(deps: Partial<BankDeps> = {}) {
    this.deps = { ...DEPS, ...deps }
  }

  /** How many sprites sound now, those trailing off included. */
  get voices(): number { return this.live.size }

  /** Which sprites sound now, their sounds, and whether each is trailing off (for tests and checks). */
  sounding(): { id: string; sound: string; gain: number; tail: boolean }[] {
    return [...this.live].map(([id, l]) => ({ id, sound: l.sound, gain: l.gain, tail: l.tailUntil !== undefined }))
  }

  /**
   * The kinds of the sprites near enough to follow (scene/sprites/spriteHearing.ts), by kind id: their files are
   * asked for now, so each is ready by the time one is heard. Only while a sound effect may be heard.
   */
  prefetch(kindIds: Iterable<string>): void {
    try {
      if (!this.deps.allowed()) return
      let ac: AudioContext | null = null
      for (const k of kindIds) {
        const sound = soundOf(k)
        if (sound === undefined) continue
        if (!ac) ac = this.deps.context()
        if (!ac || ac.state === 'closed') return
        this.deps.files.get(ac, sound)
      }
    } catch { /* silent */ }
  }

  /** The sprites near you now: the nearest in range sound, those gone trail off, the rest go quiet. */
  update(heard: readonly HeardSprite[]): void {
    this.updated = this.deps.clock()
    try {
      if (!this.deps.allowed()) { this.silence(); return }
      const inRange = pickVoices(heard, Infinity, this.live)
      if (inRange.length === 0 && this.live.size === 0) return
      const ac = inRange.length > 0 ? this.deps.context() : this.contextIfMade()
      if (!ac) { this.drop(); return }
      if (ac.state !== 'running') {
        if (ac.state !== 'closed') this.ask(ac)
        this.silence(ac)
        return
      }
      const now = ac.currentTime
      const byId = new Map(inRange.map((p) => [p.id, p]))
      for (const [id, l] of this.live) {
        const p = byId.get(id)
        if (p && p.sound === l.sound) { l.tailUntil = undefined; l.tailFrom = undefined }
        else if (!p && l.tailUntil === undefined) this.trail(l, now)
        else if (p) this.fadeOut(id, l, now)
      }
      this.reap(now)
      // Only those whose file has come (asking for the rest), in order, nearest first.
      const ready = inRange.filter((p) => this.live.has(p.id) || this.deps.files.get(ac, p.sound) !== null)
      // The places: tails keep theirs, unless one ready is louder than a tail is now.
      const tails = [...this.live].filter(([, l]) => l.tailUntil !== undefined)
      const loudness = (l: Live): number => l.heard * Math.exp(-(now - (l.tailFrom ?? now)) / (TAIL_S / 5))
      const pick: typeof ready = []
      let free = MAX_VOICES - tails.length
      for (const p of ready) {
        if (free > 0) { pick.push(p); free--; continue }
        let quiet = -1
        for (let i = 0; i < tails.length; i++) if (quiet < 0 || loudness(tails[i][1]) < loudness(tails[quiet][1])) quiet = i
        if (quiet < 0 || !(p.gain > loudness(tails[quiet][1]))) break
        const [id, l] = tails[quiet]
        tails.splice(quiet, 1)
        this.fadeOut(id, l, now)
        pick.push(p)
      }
      const keep = new Set(pick.map((p) => p.id))
      for (const [id, l] of this.live) if (l.tailUntil === undefined && !keep.has(id)) this.fadeOut(id, l, now)
      let power = 0
      for (const p of pick) power += p.gain * p.gain
      const together = Math.sqrt(power)
      const share = together > TOGETHER_MOST ? TOGETHER_MOST / together : 1
      for (const p of pick) {
        const gain = p.gain * share * LOOP_GAIN
        const pan = Math.max(-1, Math.min(1, p.pan)) * PAN_SHARE
        let l = this.live.get(p.id)
        if (!l) {
          const made = this.start(ac, p.id, p.sound, now, pan)
          if (!made) continue
          l = made
        }
        l.heard = p.gain
        if (Math.abs(gain - l.gain) > LEVEL_EPSILON * Math.max(gain, l.gain)) {
          l.level.gain.setTargetAtTime(gain, now, FADE_S / 3)
          l.gain = gain
        }
        if (l.panner && Math.abs(pan - l.pan) > 0.02) {
          l.panner.pan.setTargetAtTime(pan, now, FADE_S / 3)
          l.pan = pan
        }
      }
    } catch {
      this.drop()
    }
  }

  /**
   * The watchdog: no update for STALE_MS (the frames have stopped), every voice trails off as if its sprite had gone
   * (frames back within the tail carry on); tails that are done are let go.
   */
  watch(): void {
    if (this.live.size === 0) return
    try {
      const ac = this.contextIfMade()
      if (!ac) { this.drop(); return }
      const now = ac.currentTime
      if (this.deps.clock() - this.updated > STALE_MS) for (const l of this.live.values()) if (l.tailUntil === undefined) this.trail(l, now)
      this.reap(now)
    } catch { this.drop() }
  }

  /** A held-back context: ask for sound (a tap lets it out), and ask it to run, at most once a WAKE_MS. */
  private ask(ac: AudioContext): void {
    try { this.deps.want() } catch { /* asked */ }
    const t = this.deps.clock()
    if (t - this.woke < WAKE_MS) return
    this.woke = t
    this.deps.wake(ac)
  }

  /** Every voice fades out at once and stops: the gates shut, the scene gone. */
  silence(ac: AudioContext | null = this.contextIfMade()): void {
    if (this.live.size === 0) return
    if (!ac) { this.drop(); return }
    const now = ac.currentTime
    for (const [id, l] of this.live) this.fadeOut(id, l, now)
  }

  /** The context only if there is one and a voice was made on it: silencing never makes one. */
  private contextIfMade(): AudioContext | null {
    return this.live.size > 0 ? this.deps.context() : null
  }

  private start(ac: AudioContext, id: string, sound: string, now: number, pan: number): Live | null {
    const buffer = this.deps.files.get(ac, sound)
    if (!buffer) return null
    const level = ac.createGain()
    level.gain.setValueAtTime(0, now)
    let panner: StereoPannerNode | null = null
    if (typeof ac.createStereoPanner === 'function') {
      panner = ac.createStereoPanner()
      // Where it is from the start: no glide in from the middle.
      panner.pan.setValueAtTime(pan, now)
      level.connect(panner)
      panner.connect(ac.destination)
    } else level.connect(ac.destination)
    const voice = startLoop(ac, level, buffer, sound, id, now)
    if (!voice) {
      try { level.disconnect(); panner?.disconnect() } catch { /* gone already */ }
      return null
    }
    const l: Live = { sound, voice, level, panner, gain: 0, pan: panner ? pan : 0, heard: 0 }
    this.live.set(id, l)
    return l
  }

  /** A sprite gone, out of view or out of range: it trails off from its last level, where it was last heard. */
  private trail(l: Live, now: number): void {
    l.tailFrom = now
    l.tailUntil = now + TAIL_S
    l.level.gain.setTargetAtTime(0, now, TAIL_S / 5)
    l.gain = 0
  }

  /** Let go of the tails that are done: their places are free. */
  private reap(now: number): void {
    for (const [id, l] of this.live) if (l.tailUntil !== undefined && now >= l.tailUntil) this.fadeOut(id, l, now)
  }

  private fadeOut(id: string, l: Live, now: number): void {
    this.live.delete(id)
    try {
      l.level.gain.setTargetAtTime(0, now, FADE_S / 6)
      l.voice.stop(now + FADE_S + 0.1)
    } catch { /* gone already */ }
    this.deps.later(() => { try { l.level.disconnect(); l.panner?.disconnect() } catch { /* gone already */ } }, (FADE_S + 0.3) * 1000)
  }

  /** Forget every voice at once, where there is no context to fade them on. */
  private drop(): void {
    for (const l of this.live.values()) {
      try { l.voice.stop(0); l.level.disconnect(); l.panner?.disconnect() } catch { /* gone already */ }
    }
    this.live.clear()
  }
}

/**
 * Silence `bank` the moment a gate shuts, even while no frame is drawn (a hidden page draws none): MUTE ALL, the
 * Sound effects switch, the page hidden; and its watchdog (bank.watch), for frames that stop with the page still
 * showing. Returns the uninstall.
 */
export function installSpriteSoundGates(bank: SpriteSoundBank, allowed: () => boolean = sfxAllowed): () => void {
  const check = (): void => { if (!allowed()) bank.silence() }
  const watchdog = setInterval(() => bank.watch(), WATCH_MS)
  const offMutes = useSoundMutes.subscribe(check)
  const offSwitch = useSfxSwitch.subscribe(check)
  const d = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null
  d?.addEventListener('visibilitychange', check)
  return () => {
    clearInterval(watchdog)
    offMutes()
    offSwitch()
    d?.removeEventListener('visibilitychange', check)
    bank.silence()
  }
}
