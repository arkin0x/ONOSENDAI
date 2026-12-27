/**
 * spriteSound.ts - what a sprite sounds like near you, as arithmetic (owner, 2026-12-25: "every sprite kind gets its
 * own unique, subtle sound, heard only when you're really close").
 *
 * - Heard only within HEAR_GIBSONS of you, measured from your avatar to the sprite's body (its centre less its
 *   radius, so a wide swarm is heard at its edge, not only at its heart): silent there and beyond, rising smoothly
 *   toward you (hearGain), and quiet even touching it (the level is in lib/sprites/spriteVoices.ts).
 * - Every kind its own sound: SOUND_OF maps each kind's id (lib/sprites/kinds.ts) to its sound, one to one. A kind
 *   this table does not have (one from a later version of the app) is silent.
 * - Only the nearest MAX_VOICES sprites in range sound at once (pickVoices): never dozens.
 *
 * No Web Audio here, so a test can hold the rules. lib/sprites/spriteSoundBank.ts plays what this picks.
 */

import { KINDS } from './kinds'

/** Further than this from your avatar to a sprite's body, gibsons, it is not heard at all. */
export const HEAR_GIBSONS = 5

/** The most sprites sounding at once, the nearest first. */
export const MAX_VOICES = 3

/**
 * How loud a sprite is at `d` gibsons from its body, 0 to 1: 0 at HEAR_GIBSONS and beyond, 1 touching it, a
 * smoothstep between (no edge to hear coming in, and it settles as you reach it). Not a number: 0.
 */
export function hearGain(d: number): number {
  if (!(d < HEAR_GIBSONS)) return 0
  const s = 1 - Math.max(0, d) / HEAR_GIBSONS
  return s * s * (3 - 2 * s)
}

/** Each kind's sound, by kind id: one each, never shared. The sound's own id, never shown, says what it is. */
export const SOUND_OF: Readonly<Record<string, string>> = {
  'wire-jelly': 'breath',
  'glyph-moth': 'flutter',
  fold: 'fold',
  'shard-school': 'glass',
  'eel-of-light': 'glide',
  branch: 'wood',
  lights: 'ember',
  lattice: 'crystal',
  gyre: 'circle',
  'lamp-grid': 'blips',
  dart: 'whistle',
  ray: 'sweep',
  seraph: 'choir',
  'paper-crane': 'paper',
  knot: 'twang',
  corona: 'fizz',
  tessel: 'hum',
  lifeship: 'heartbeat',
}

/** A kind's sound, or undefined for a kind with none. */
export const soundOf = (kindId: string | undefined): string | undefined => (kindId === undefined ? undefined : SOUND_OF[kindId])

/** Every kind's id, so a test can see none is left out. */
export const KIND_IDS: readonly string[] = KINDS.map((k) => k.id)

/** A sprite as hearing sees it this moment. */
export interface HeardSprite {
  id: string
  kindId: string | undefined
  /** Gibsons from your avatar to its body. */
  d: number
  /** Where it is, left -1 to right 1, as you face. */
  pan: number
}

/** A sprite chosen to sound: its sound and how loud (hearGain). */
export interface Voiced extends HeardSprite {
  sound: string
  gain: number
}

/**
 * A sprite already sounding keeps its place against a newcomer unless the newcomer is nearer by this many gibsons:
 * two of a kind side by side, or a shard school, would otherwise trade places every update, each swap a fade out and
 * a fresh start.
 */
export const KEEP_MARGIN = 0.75

/**
 * The sprites to sound now: those in range with a sound, the nearest first, at most `max`; those in `sounding` ranked
 * KEEP_MARGIN nearer than they are. A sprite listed twice (a follower the engine still lists) sounds once.
 */
export function pickVoices(heard: readonly HeardSprite[], max: number = MAX_VOICES, sounding?: { has(id: string): boolean }): Voiced[] {
  const out: (Voiced & { rank: number })[] = []
  for (const h of heard) {
    const gain = hearGain(h.d)
    if (gain <= 0) continue
    const sound = soundOf(h.kindId)
    if (sound === undefined) continue
    if (out.some((o) => o.id === h.id)) continue
    out.push({ ...h, sound, gain, rank: sounding?.has(h.id) ? h.d - KEEP_MARGIN : h.d })
  }
  out.sort((a, b) => a.rank - b.rank)
  if (out.length > max) out.length = Math.max(0, max)
  return out.map(({ rank: _rank, ...v }) => v)
}
