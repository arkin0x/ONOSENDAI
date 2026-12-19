/**
 * detail.ts - everything a reader says about one sprite, from its id alone
 * (DECK-0011 §3 to §5, §8.1): what its card shows after a tap on it, and what
 * the codex and SAVED will show of a bookmarked one.
 *
 * spriteDetail(id, at, ctx) is pure: the id names the sprite (§4), `at` is
 * where the reader stands, `ctx` the wall time and the block data the reader
 * holds. Everything exact comes from the engine's own functions (resident.ts,
 * motion.ts, sight.ts), so a card can never disagree with what is drawn.
 * Only the words are this file's: the family's name, the class's name, the
 * ground's.
 *
 * A sprite is never born: its region holds it for as long as cyberspace
 * exists (§3.2), so there is no born block. The block a card can name is the
 * one whose target the sprite is gliding to now (§5.4).
 */

import { bytesToHex } from '@noble/hashes/utils.js'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { CLASS_MAX, CLASS_MIN, HABITAT, type SpriteFamily, type SpriteSide } from './constants'
import { spriteOfId } from './id'
import { homeAt, positionAt, targetWork, type BlockHash, type HeaderTime, type Units } from './motion'
import { rhoOf, type KReader, type Sprite } from './resident'
import { sightCheck } from './sight'

/** Where the reader stands. */
export interface SpriteFrom {
  position: Position
  plane: Plane
}

/** What the reader holds: the wall time, the clock height (DECK-0008 §4.1) and the verified headers. */
export interface SpriteDetailCtx {
  /** Wall time, Unix ms. */
  wallMs: number
  /** The clock height, or null before one is known. */
  clock: number | null
  time: HeaderTime
  hash: BlockHash
  k?: KReader
}

/** A sprite's centre at one moment (§5.4 to §5.6). */
export interface SpriteNow {
  /** Gliding to the target of `block`, or resting where its last glide ended (the glide's end is above the clock). */
  state: 'glide' | 'hold'
  /** The block k whose target it is heading to. */
  block: number
  /** Its centre, sprite units from its region's base. */
  units: Units
  /** The gibson its centre is in. */
  at: Position
  /** How far along the glide, 0 to 1. */
  along: number
}

/** A sprite's home at one block (§5.2): the point its targets are thrown from, which drifts one lap a season. */
export interface SpriteHome {
  block: number
  units: Units
  at: Position
}

/** How far the sprite is from the reader (§8.1). */
export interface SpriteAway {
  /** Gibsons on the axis it is furthest on (the distance sight is measured by). */
  gibsons: bigint
  /** Within sight: the same plane and within 2^n gibsons on every axis. */
  inSight: boolean
}

/** The block step a sprite is following now (§5.3). */
export interface SpriteStep {
  block: number
  /** The block's hash, displayed order. */
  hash: string
  /** The step digest, hex. */
  digest: string
  /** Which of its three candidate vectors it took. */
  chosen: number
  /** T(block), sprite units from the base. */
  target: Units
  /** The gibson the target is in. */
  at: Position
}

export interface SpriteDetail {
  id: string
  sprite: Sprite
  /** The family's name: Drifter, Nebula flock, Core sprite. */
  name: string
  family: SpriteFamily
  /** Class n, 3 to 15, and its name: Homebody, Ranger, Far ranger, Legend. */
  cls: number
  className: string
  /** Its range: the side of its home region, gibsons, and the ladder's words for it (§3.1). */
  range: number
  rangeWords: string
  /** Lights, 1 to 21, and its body radius in gibsons (§6). */
  lights: number
  body: number
  /** Genome byte 7: how large it is drawn within its class, 0 to 255. */
  size: number
  side: SpriteSide
  plane: Plane
  /** Its home region: the base, and the gibson at its middle (whose terrain K is its habitat's, §3.4). */
  base: Position
  middle: Position
  /** The home region's base coordinate, 64 hex (the id without its class). */
  coord: string
  /** Its home at the block it is following, or null while that block is not known. */
  home: SpriteHome | null
  /** Where it is now, or null while a header or hash the time needs is missing. */
  now: SpriteNow | null
  /** How far from the reader, or null with no reader, another plane, or no position. */
  away: SpriteAway | null
  /** The ground that made it (§3.3, §3.4). */
  ground: {
    /** Terrain K at the middle of its home, and its hardness |K - 8|. */
    k: number
    hardness: number
    /** The ground's name: ordinary ground, a faint, soft or bright nebula, a nebula core. */
    name: string
    /** How many times likelier a sprite is on this ground (HABITAT). */
    multiplier: number
    /** Its home's odds of holding a sprite: one in this many. */
    oneIn: number
    roll: number
    threshold: number
  }
  /** The resident digest, hex: its genome (§3.5). */
  digest: string
  /** The step it is following, or null while its block is not known. */
  step: SpriteStep | null
}

const FAMILY_NAME: Record<SpriteFamily, string> = { drifter: 'Drifter', nebula: 'Nebula flock', core: 'Core sprite' }
const GROUND_NAME: readonly string[] = ['ordinary ground', 'ordinary ground', 'ordinary ground', 'ordinary ground', 'ordinary ground', 'a faint nebula', 'a soft nebula', 'a bright nebula', 'a nebula core']

/** The family's name (§3.5): Drifter, Nebula flock, Core sprite. */
export const spriteFamilyName = (family: SpriteFamily): string => FAMILY_NAME[family]

/** A sprite in three words or fewer, for a chip: Drifter sprite, Nebula sprite, Core sprite. */
export const spriteShortName = (family: SpriteFamily): string => (family === 'drifter' ? 'Drifter sprite' : family === 'nebula' ? 'Nebula sprite' : 'Core sprite')

/** The class's name, from the DECK's own words (§1, §3.1): a homebody keeps to its cube, a legend crosses 1,024 chunks. */
export function spriteClassName(n: number): string {
  if (n <= CLASS_MIN) return 'Homebody'
  if (n >= CLASS_MAX) return 'Legend'
  return n >= 8 ? 'Far ranger' : 'Ranger'
}

/** The ladder's words for a class's range (§3.1): 1 cube, 2 cubes, 1 chunk, 8 chunks, 1,024 chunks. */
export function spriteRangeWords(n: number): string {
  if (n === 3) return '1 cube'
  if (n === 4) return '2 cubes'
  if (n === 5) return '1 chunk'
  return `${(2 ** (n - 5)).toLocaleString('en-US')} chunks`
}

/** The ground a habitat hardness is (§3.4): ordinary, or a nebula's tier. */
export const spriteGroundName = (hardness: number): string => GROUND_NAME[Math.min(8, Math.max(0, hardness))]

const gibsonOf = (s: Pick<Sprite, 'bx' | 'by' | 'bz'>, u: ArrayLike<number>): Position => ({
  x: s.bx + BigInt(Math.floor(u[0] / 65536)),
  y: s.by + BigInt(Math.floor(u[1] / 65536)),
  z: s.bz + BigInt(Math.floor(u[2] / 65536)),
})

const abs = (v: bigint): bigint => (v < 0n ? -v : v)

/**
 * Everything about the sprite `id` names, for a reader standing at `at`
 * (null: nobody), or null when the id is invalid or names an empty region
 * (§4). What needs a block (where it is, its home now, its step) is null
 * while the reader lacks the headers; the rest never depends on time.
 */
export function spriteDetail(id: string, at: SpriteFrom | null, ctx: SpriteDetailCtx): SpriteDetail | null {
  const s = spriteOfId(id, ctx.k)
  if (!s) return null
  const half = 1n << BigInt(s.n - 1)
  const p = ctx.clock === null ? null : positionAt(s, ctx.wallMs, ctx.clock, ctx.time, ctx.hash, ctx.k)

  let now: SpriteNow | null = null
  let home: SpriteHome | null = null
  let step: SpriteStep | null = null
  let away: SpriteAway | null = null
  if (p) {
    now = { state: p.hold ? 'hold' : 'glide', block: p.k, units: [p.P[0], p.P[1], p.P[2]], at: gibsonOf(s, p.P), along: p.e16 / 65536 }
    const h = homeAt(s, p.k)
    home = { block: p.k, units: h, at: gibsonOf(s, h) }
    const hash = ctx.hash(p.k)
    if (hash !== undefined) {
      const w = targetWork(s, p.k, hash, ctx.k)
      step = { block: p.k, hash, digest: bytesToHex(w.step), chosen: w.chosen, target: w.T, at: gibsonOf(s, w.T) }
    }
    if (at && at.plane === s.plane) {
      const c = now.at
      const dx = abs(at.position.x - c.x), dy = abs(at.position.y - c.y), dz = abs(at.position.z - c.z)
      away = { gibsons: dx > dy ? (dx > dz ? dx : dz) : dy > dz ? dy : dz, inSight: sightCheck(s, p.P, at.position, at.plane).inSight }
    }
  }

  return {
    id: s.id,
    sprite: s,
    name: FAMILY_NAME[s.family],
    family: s.family,
    cls: s.n,
    className: spriteClassName(s.n),
    range: 2 ** s.n,
    rangeWords: spriteRangeWords(s.n),
    lights: s.lights,
    body: rhoOf(s),
    size: s.size,
    side: s.side,
    plane: s.plane,
    base: { x: s.bx, y: s.by, z: s.bz },
    middle: { x: s.bx + half, y: s.by + half, z: s.bz + half },
    coord: s.id.slice(0, 64),
    home,
    now,
    away,
    ground: {
      k: s.habitatK,
      hardness: s.hardness,
      name: spriteGroundName(s.hardness),
      multiplier: HABITAT[s.hardness],
      oneIn: 2 ** s.n / HABITAT[s.hardness],
      roll: s.roll,
      threshold: s.threshold,
    },
    digest: bytesToHex(s.digest),
    step,
  }
}
