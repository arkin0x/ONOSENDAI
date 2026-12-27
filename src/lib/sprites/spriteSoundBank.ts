/**
 * spriteSoundBank.ts - the sprites near you, heard (owner, 2026-12-25; lib/sprites/spriteSound.ts holds the rules,
 * lib/sprites/spriteVoices.ts the sounds).
 *
 * scene/Sprites.tsx hands `update` the sprites near your avatar a few times a second. The nearest MAX_VOICES in range
 * sound, each its kind's own sound, as loud as hearGain says for how near it is, times its level, panned to where it
 * is as you face. Each comes in and goes out smoothly (FADE_S): one that leaves range, or that a nearer one takes the
 * place of, fades out and its nodes are stopped and let go. Nothing is made for a sprite out of range, and with none
 * in range there is not one node.
 *
 * It goes through the one audio context (lib/audioContext) and the Sound effects gates (lib/sfx.ts sfxAllowed: the
 * Settings switch, MUTE ALL, TV, a hidden page): while any is shut, every voice fades out at once and none starts
 * (installSpriteSoundGates hears a mute or the page hidden even while no frame is drawn, and a watchdog fades every
 * voice out when the updates stop, as they do under the workshop bench or a game). While the browser holds sound
 * back nothing is made, and it is asked to let it out (lib/audioWake). Each sound peaks at SPRITE_PEAK touching
 * it (its SOUND_LEVEL), and those sounding together are turned down alike past TOGETHER_MOST.
 */

import { audioContext } from '../audioContext'
import { wakeAudio } from '../audioWake'
import { sfxAllowed } from '../sfx'
import { useSoundMutes } from '../../store/useSoundMutes'
import { useSfxSwitch } from '../../store/sfxSwitch'
import { MAX_VOICES, pickVoices, type HeardSprite } from './spriteSound'
import { SOUND_LEVEL, SOUND_VOICES, varyOf, type SpriteVoice } from './spriteVoices'

/** How long a voice takes to come in or go out, about, seconds (a time constant of a third of it). */
export const FADE_S = 0.3
/** How far a pan is drawn in toward the middle: a sprite beside you is heard to that side, never in one ear only. */
export const PAN_SHARE = 0.7
/**
 * Without an update for this long, ms, every voice fades out: the scene's frames have stopped (the workshop bench or a
 * game covering it, or anything else that pauses them), and a loop must not go on at its last level meanwhile.
 */
export const STALE_MS = 500
/** How often the watchdog looks, ms. */
export const WATCH_MS = 250
/**
 * The most the sprites sounding together add up to, in voices touching you (hearGain 1 each): past it all are turned
 * down alike, so three near you are never much louder than one beside you.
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
}

export interface BankDeps {
  /** The context, or null where there is none. */
  context: () => AudioContext | null
  /** Whether a sound effect may be heard now. */
  allowed: () => boolean
  /** Ask a held-back context to run again. */
  wake: (ac: AudioContext) => void
  /** Let a voice's last nodes go after they have stopped. */
  later: (f: () => void, ms: number) => void
  /** The clock the watchdog reads, ms. */
  clock: () => number
}

const DEPS: BankDeps = {
  context: audioContext,
  allowed: sfxAllowed,
  wake: wakeAudio,
  later: (f, ms) => { setTimeout(f, ms) },
  clock: () => performance.now(),
}

export class SpriteSoundBank {
  private live = new Map<string, Live>()
  private deps: BankDeps
  private updated = -Infinity

  constructor(deps: Partial<BankDeps> = {}) {
    this.deps = { ...DEPS, ...deps }
  }

  /** How many sprites sound now. */
  get voices(): number { return this.live.size }

  /** Which sprites sound now, and their sounds (for tests and checks). */
  sounding(): { id: string; sound: string; gain: number }[] {
    return [...this.live].map(([id, l]) => ({ id, sound: l.sound, gain: l.gain }))
  }

  /** The sprites near you now: the nearest in range sound, the rest go quiet. */
  update(heard: readonly HeardSprite[]): void {
    this.updated = this.deps.clock()
    try {
      if (!this.deps.allowed()) { this.silence(); return }
      const pick = pickVoices(heard, MAX_VOICES, this.live)
      if (pick.length === 0 && this.live.size === 0) return
      const ac = pick.length > 0 ? this.deps.context() : this.contextIfMade()
      if (!ac) { this.drop(); return }
      if (ac.state !== 'running') {
        if (ac.state !== 'closed') this.deps.wake(ac)
        this.silence(ac)
        return
      }
      const now = ac.currentTime
      const keep = new Set(pick.map((p) => p.id))
      for (const [id, l] of this.live) if (!keep.has(id) || pick.find((p) => p.id === id)?.sound !== l.sound) this.fadeOut(id, l, now)
      let together = 0
      for (const p of pick) together += p.gain
      const share = together > TOGETHER_MOST ? TOGETHER_MOST / together : 1
      for (const p of pick) {
        const gain = p.gain * share * (SOUND_LEVEL[p.sound] ?? 0)
        const pan = Math.max(-1, Math.min(1, p.pan)) * PAN_SHARE
        let l = this.live.get(p.id)
        if (!l) {
          const made = this.start(ac, p.id, p.sound, now)
          if (!made) continue
          l = made
        }
        if (Math.abs(gain - l.gain) > LEVEL_EPSILON * Math.max(gain, l.gain)) {
          l.level.gain.setTargetAtTime(gain, now, FADE_S / 3)
          l.gain = gain
        }
        if (l.panner && Math.abs(pan - l.pan) > 0.02) {
          l.panner.pan.setTargetAtTime(pan, now, FADE_S / 3)
          l.pan = pan
        }
        l.voice.tick(now)
      }
    } catch {
      this.drop()
    }
  }

  /** The watchdog: no update for STALE_MS (the frames have stopped), every voice fades out. */
  watch(): void {
    if (this.live.size > 0 && this.deps.clock() - this.updated > STALE_MS) this.silence()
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

  private start(ac: AudioContext, id: string, sound: string, now: number): Live | null {
    const design = SOUND_VOICES[sound]
    if (!design) return null
    const level = ac.createGain()
    level.gain.setValueAtTime(0, now)
    let panner: StereoPannerNode | null = null
    if (typeof ac.createStereoPanner === 'function') {
      panner = ac.createStereoPanner()
      panner.pan.setValueAtTime(0, now)
      level.connect(panner)
      panner.connect(ac.destination)
    } else level.connect(ac.destination)
    const voice = design(ac, level, now, varyOf(id))
    const l: Live = { sound, voice, level, panner, gain: 0, pan: 0 }
    this.live.set(id, l)
    return l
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
