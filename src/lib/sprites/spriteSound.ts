/**
 * spriteSound.ts - what a sprite sounds like near you, as arithmetic (owner, 2026-12-25: "every sprite kind gets its
 * own unique, subtle sound, heard only when you're really close").
 *
 * - Heard only within its hearing radius of you, measured from your avatar to the sprite's body (its centre less its
 *   radius, so a wide swarm is heard at its edge, not only at its heart): silent there and beyond, rising smoothly
 *   toward you (hearGain), and quiet even touching it (the level is in lib/sprites/spriteLoops.ts).
 * - The radius is HEAR_GIBSONS for a small, slow sprite and grows with its size (hearRadius; owner, 2026-12-27: "5
 *   gibsons may be too short depending on the size of the sprite and its speed. Scale this radius appropriately"),
 *   and a moving one is heard LEAD_S before it reaches you, never past HEAR_MAX (owner, 2026-12-31: "the faster the
 *   sprite is, the farther the range you can hear it at needs to be so you get a hint and hear it before it's gone,
 *   and hopefully, before it arrives").
 * - Every kind its own sound: SOUND_OF maps each kind's id (lib/sprites/kinds.ts) to its sound, one to one. A kind
 *   this table does not have (one from a later version of the app) is silent.
 * - Only the MAX_VOICES loudest sprites in range sound at once (pickVoices): never dozens.
 *
 * No Web Audio here, so a test can hold the rules. lib/sprites/spriteSoundBank.ts plays what this picks.
 */

import { KINDS } from './kinds'

/** A small, slow sprite's hearing radius, gibsons from your avatar to its body: further, it is not heard at all. */
export const HEAR_GIBSONS = 5
/** The radius grows by this share of the sprite's body radius: a wide swarm or wall is heard from further. */
export const SIZE_SHARE = 0.5
/** A moving sprite is heard this many seconds before it reaches you: its radius is at least its speed times this. */
export const LEAD_S = 2
/**
 * The most any radius grows to, gibsons: room for the fastest traveller's LEAD_S (a Seraph's fastest glides, about 74
 * gibsons a second, 148 gibsons). Only MAX_VOICES sound at once however many are in range.
 */
export const HEAR_MAX = 160

/**
 * A sprite's hearing radius, gibsons: the size rule (HEAR_GIBSONS, grown by its body radius `rho`) or how far it goes
 * in LEAD_S at its `speed` (gibsons a second), whichever is further, to HEAR_MAX at most.
 */
export function hearRadius(rho: number, speed: number): number {
  const size = HEAR_GIBSONS + SIZE_SHARE * (rho > 0 ? rho : 0)
  const lead = LEAD_S * (speed > 0 ? speed : 0)
  const r = Math.max(size, lead)
  return Number.isFinite(r) ? Math.min(HEAR_MAX, r) : HEAR_GIBSONS
}

/** The most sprites sounding at once, the nearest first. */
export const MAX_VOICES = 3

/**
 * How loud a sprite is at `d` gibsons from its body, 0 to 1: 0 at its radius `r` (hearRadius) and beyond, 1 touching
 * it, an equal-power curve between (a quarter sine): silent at the edge and rising from it at once, so the warning
 * of one coming is heard from its start, and settling as you reach it. Never above 1. Not a number: 0.
 */
export function hearGain(d: number, r: number = HEAR_GIBSONS): number {
  const R = r > HEAR_GIBSONS ? Math.min(r, HEAR_MAX) : HEAR_GIBSONS
  if (!(d < R)) return 0
  const s = 1 - Math.max(0, d) / R
  return Math.min(1, Math.sin(s * Math.PI / 2))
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
  seraph: 'fire',
  'paper-crane': 'paper',
  knot: 'twang',
  corona: 'fizz',
  tessel: 'hum',
  lifeship: 'bells',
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
  /** Its hearing radius (hearRadius); HEAR_GIBSONS when absent. */
  r?: number
  /** Where it is, left -1 to right 1, as you face. */
  pan: number
}

/** A sprite chosen to sound: its sound and how loud (hearGain). */
export interface Voiced extends HeardSprite {
  sound: string
  gain: number
}

/**
 * A sprite already sounding keeps its place against a newcomer unless the newcomer is nearer by this many gibsons
 * (at HEAR_GIBSONS; the same share of a larger radius): two of a kind side by side, or a shard school, would otherwise
 * trade places every update, each swap a fade out and a fresh start.
 */
export const KEEP_MARGIN = 0.75

/**
 * The sprites to sound now: those in range with a sound, the nearest first by share of its radius (so the loudest
 * first), at most `max`; those in `sounding` ranked KEEP_MARGIN nearer than they are. A sprite listed twice (a follower
 * the engine still lists) sounds once.
 */
export function pickVoices(heard: readonly HeardSprite[], max: number = MAX_VOICES, sounding?: { has(id: string): boolean }): Voiced[] {
  const out: (Voiced & { rank: number })[] = []
  for (const h of heard) {
    const r = h.r ?? HEAR_GIBSONS
    const gain = hearGain(h.d, r)
    if (gain <= 0) continue
    const sound = soundOf(h.kindId)
    if (sound === undefined) continue
    if (out.some((o) => o.id === h.id)) continue
    const R = Math.max(HEAR_GIBSONS, Math.min(HEAR_MAX, r))
    out.push({ ...h, sound, gain, rank: (h.d - (sounding?.has(h.id) ? KEEP_MARGIN * (R / HEAR_GIBSONS) : 0)) / R })
  }
  out.sort((a, b) => a.rank - b.rank)
  if (out.length > max) out.length = Math.max(0, max)
  return out.map(({ rank: _rank, ...v }) => v)
}
