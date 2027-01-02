/**
 * spriteSound.ts - what a sprite sounds like near you, as arithmetic (owner, 2026-12-25: "every sprite kind gets its
 * own unique, subtle sound"; 2027-01-01: "you need to vastly increase the range of the sprite's sounds, and increase
 * their loudness ... You're supposed to hear them coming, especially if they are moving fast. If they are slow, the
 * radius can be a bit smaller. But I'm thinking like a minimum of 32 gibsons, maybe 64").
 *
 * - Heard within its hearing radius of you, measured from your avatar to the sprite's body (its centre less its
 *   radius, so a wide swarm is heard at its edge, not only at its heart): silent there and beyond (hearGain).
 * - The radius is HEAR_GIBSONS for a small, slow sprite and grows with its size (SIZE_SHARE of its body radius), and
 *   a moving one's is at least its speed times LEAD_S, never past HEAR_MAX (hearRadius). So a slow sprite is clearly
 *   heard from 36 gibsons, and a fast one CLEAR_SHARE x LEAD_S (3 s) before it reaches you: 64 gibsons at about 21
 *   gibsons a second, 144 for the Seraph's fastest glides.
 * - Clearly heard through most of the radius: it falls only FALL_DB over the whole of it, so it is still half as loud
 *   as touching at CLEAR_SHARE of it, and then fades smoothly to nothing at the edge (a raised cosine: no step, no pop).
 * - Every kind its own sound: SOUND_OF maps each kind's id (lib/sprites/kinds.ts) to its sound, one to one. A kind
 *   this table does not have (one from a later version of the app) is silent.
 * - Only the MAX_VOICES loudest sprites in range sound at once (pickVoices): never dozens.
 *
 * No Web Audio here, so a test can hold the rules. lib/sprites/spriteSoundBank.ts plays what this picks.
 */

import { KINDS } from './kinds'

/** A small, slow sprite's hearing radius, gibsons from your avatar to its body: further, it is not heard at all. */
export const HEAR_GIBSONS = 48
/** The radius grows by this share of the sprite's body radius: a wide swarm or wall is heard from further. */
export const SIZE_SHARE = 0.5
/**
 * A moving sprite's radius is at least its speed times this, seconds: it is heard from the edge LEAD_S before it
 * reaches you, and clearly (CLEAR_SHARE of the radius in) 3 s before.
 */
export const LEAD_S = 4
/**
 * The most any radius grows to, gibsons: how far off a traveller is in sight at all (lib/sprites T_SIGHT), so the
 * Seraph's fastest glides (about 74 gibsons a second) are still clearly heard 144 gibsons, about 2 s, out. Only
 * MAX_VOICES sound at once however many are in range.
 */
export const HEAR_MAX = 192
/** Through this share of its radius a sprite is clearly heard (at least half its level touching it); past it, it fades to nothing. */
export const CLEAR_SHARE = 0.75
/** How much quieter a sprite gets from touching it to its radius before the fade at the edge, decibels: a gentle slope, so you hear it coming nearer. */
export const FALL_DB = 8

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

/** The most sprites sounding at once, the loudest first. */
export const MAX_VOICES = 8

/**
 * How loud a sprite is at `d` gibsons from its body, 0 to 1: 1 touching it, falling FALL_DB evenly (in decibels) over
 * its radius `r` (hearRadius), and from CLEAR_SHARE of the radius out a raised-cosine fade to 0 at the radius, where
 * it meets 0 with no slope (no pop as one comes into range or leaves it). 0 at the radius and beyond; always falling
 * with distance; never above 1. Not a number: 0.
 */
export function hearGain(d: number, r: number = HEAR_GIBSONS): number {
  const R = r > HEAR_GIBSONS ? Math.min(r, HEAR_MAX) : HEAR_GIBSONS
  if (!(d < R)) return 0
  const s = Math.max(0, d) / R
  const body = 10 ** (-FALL_DB * s / 20)
  const edge = s <= CLEAR_SHARE ? 1 : 0.5 * (1 + Math.cos(Math.PI * (s - CLEAR_SHARE) / (1 - CLEAR_SHARE)))
  return Math.min(1, body * edge)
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
 * A sprite already sounding keeps its place against a newcomer unless the newcomer is nearer by this share of its
 * radius: two of a kind side by side, or a shard school, would otherwise trade places every update, each swap a fade
 * out and a fresh start.
 */
export const KEEP_SHARE = 0.15

/**
 * The sprites to sound now: those in range with a sound, the nearest first by share of its radius (so the loudest
 * first), at most `max`; those in `sounding` ranked KEEP_SHARE of their radius nearer than they are. A sprite listed twice (a follower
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
    out.push({ ...h, sound, gain, rank: Math.max(0, h.d) / R - (sounding?.has(h.id) ? KEEP_SHARE : 0) })
  }
  out.sort((a, b) => a.rank - b.rank)
  if (out.length > max) out.length = Math.max(0, max)
  return out.map(({ rank: _rank, ...v }) => v)
}
