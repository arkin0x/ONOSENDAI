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
 * A sprite is never born: its home holds it for as long as cyberspace
 * exists (§3.2, §3.8), so there is no born block. The block a card can name is the
 * one whose target the sprite is gliding to now (§5.4).
 */

import { bytesToHex } from '@noble/hashes/utils.js'
import { AXIS_MAX, type Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { HABITAT, HOME_BITS, ODDS_SHIFT, PATCH_BITS, W_ODDS_SHIFT, T_HABITAT, T_ODDS_SHIFT, V_ODDS_SHIFT, type SpriteFamily, type SpriteSide } from './constants'
import { kindById } from './kinds'
import { hereAt, seasonBlocks, seasonAt } from './visitor'
import { currentStep } from './currents'
import { spriteOfId } from './id'
import { homeAt, positionAt, targetAt, targetWork, type BlockHash, type HeaderTime, type Units } from './motion'
import { rhoOf, type KReader, type Sprite } from './resident'
import { sightCheck } from './sight'
import { swarmIsReal, swarmStateAt } from './landfallSwarm'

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
  /** Whether a block is a landfall (seeds/headerBook.ts landfall), for a landfall swarm's card; none known when absent. */
  landfall?: (height: number) => boolean | undefined
}

/** A landfall swarm's landfall (landfallSwarm.ts): its block, and whether the swarm is there at the reader's clock. */
export interface SpriteLandfall {
  height: number
  /** 'before' its block, 'here', 'left' once a newer landfall came; null while the clock or a block between is not known. */
  state: 'before' | 'here' | 'left' | null
}

/** A sprite's centre at one moment (§5.4 to §5.6). */
export interface SpriteNow {
  /** Gliding to the target of `block`, or resting where its last glide ended (the glide's end is above the clock). */
  state: 'glide' | 'hold'
  /** The block k whose target it is heading to. */
  block: number
  /** Its centre, sprite units from its home's base. */
  units: Units
  /** The gibson its centre is in. */
  at: Position
  /** Carried past an end of an axis (a traveller born near one): nowhere in cyberspace for that while (§5.7). */
  outside: boolean
  /** How far along the glide, 0 to 1. */
  along: number
}

/** A sprite's home at one block (§5.2): the point its targets are thrown from, which drifts one lap a season. A traveller's home point never moves (§3.8). */
export interface SpriteHome {
  block: number
  units: Units
  at: Position
}

/** How far the sprite is from the reader (§8.1). */
export interface SpriteAway {
  /** Gibsons on the axis it is furthest on (the distance sight is measured by). */
  gibsons: bigint
  /** Within sight (§8.1): the same plane, and within 2^n gibsons of a resident or 192 of a traveller on every axis. */
  inSight: boolean
}

/** The block step a sprite is following now (§5.3), or its current is (§5.7). */
export interface SpriteStep {
  block: number
  /** The block's hash, displayed order. */
  hash: string
  /** The step digest, hex. */
  digest: string
  /** Which of its three candidate vectors it took (a current has one: 0). */
  chosen: number
  /** T(block), sprite units from the base. */
  target: Units
  /** The gibson the target is in. */
  at: Position
}

/** A visitor's season (§3.9): its blocks, and whether it is here now, not yet, or has left. */
export interface SpriteSeason {
  visit: number
  from: number
  to: number
  /** Null while the block it follows is not known. */
  state: 'before' | 'here' | 'left' | null
}

export interface SpriteDetail {
  id: string
  sprite: Sprite
  /** Its kind's name (kinds.ts): Drifter, Nebula flock, Core sprite, Visitor, and the kinds to come. */
  name: string
  /** Its family's name, the CODEX heading it is under. */
  familyName: string
  family: SpriteFamily
  /** A visitor's season, or null for any other sprite. */
  season: SpriteSeason | null
  /** A landfall swarm's landfall; null for any other sprite. */
  landfall: SpriteLandfall | null
  /** A wall dweller's wall: the axis it is square to and its height; null for any other sprite. */
  wall: { axis: number; height: number } | null
  /** Whether it stays, or rides a current. */
  kind: Sprite['kind']
  /** The lane of its current, or null for a resident. */
  lane: number | null
  /** Class n and its name: Homebody, Ranger, Far ranger, Legend. */
  cls: number
  className: string
  /** Its range: the side of the box it keeps inside, gibsons, and the DECK's words for it (§3.1). A resident's is its home region, a traveller's is centred on its home point. */
  range: number
  rangeWords: string
  /** Lights, 1 to 21, and its body radius in gibsons (§6). */
  lights: number
  body: number
  /** Genome byte 7: how large it is drawn within its class, 0 to 255. */
  size: number
  side: SpriteSide
  plane: Plane
  /** Its home (a resident's region, a traveller's cell of 128): the base, its side in gibsons, and the gibson at its middle (whose terrain K is its habitat's, §3.4). */
  base: Position
  homeSide: number
  middle: Position
  /** Where a look at its home goes: the middle of a resident's region, a traveller's own home point. */
  homePoint: Position
  /** The home's base coordinate, 64 hex (the id without its class). */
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
    /** How many times likelier a sprite is on this ground (HABITAT, T_HABITAT). */
    multiplier: number
    /** Its home's odds of holding a sprite: one in this many. */
    oneIn: number
    roll: number
    threshold: number
  }
  /** Its digest, hex: its genome (§3.5, §3.8). */
  digest: string
  /** The step it is following, or null while its block is not known. */
  step: SpriteStep | null
}

const FAMILY_NAME: Record<SpriteFamily, string> = { drifter: 'Drifter', nebula: 'Nebula flock', core: 'Core sprite', visitor: 'Visitor', swarm: 'Swarm', wall: 'Wall dweller', trail: 'Trail follower' }
const GROUND_NAME: readonly string[] = ['ordinary ground', 'ordinary ground', 'ordinary ground', 'ordinary ground', 'ordinary ground', 'a faint nebula', 'a soft nebula', 'a bright nebula', 'a nebula core']

/** The family's name (§3.5): Drifter, Nebula flock, Core sprite, Visitor. */
export const spriteFamilyName = (family: SpriteFamily): string => FAMILY_NAME[family]

/** A sprite's name: its kind's (kinds.ts), or its family's for a kind this app does not know. */
export const spriteKindName = (s: { kindId: string; family: SpriteFamily }): string => kindById(s.kindId)?.name ?? FAMILY_NAME[s.family]

/**
 * The class's name: a homebody keeps to its cube, a legend crosses 1,024 chunks. For classes 3 to 15, those nobody has
 * now among them: a sprite that is gone keeps its name (gone.ts).
 */
export function spriteClassName(n: number): string {
  if (n <= 3) return 'Homebody'
  if (n >= 15) return 'Legend'
  return n >= 8 ? 'Far ranger' : 'Ranger'
}

/** The DECK's words for a class's range (§3.1): 1 cube, 2 cubes, 1 chunk, 8 chunks, 1,024 chunks. */
export function spriteRangeWords(n: number): string {
  if (n === 3) return '1 cube'
  if (n === 4) return '2 cubes'
  if (n === 5) return '1 chunk'
  return `${(2 ** (n - 5)).toLocaleString('en-US')} chunks`
}

/** The ground a habitat hardness is (§3.4): ordinary, or a nebula's tier. */
export const spriteGroundName = (hardness: number): string => GROUND_NAME[Math.min(8, Math.max(0, hardness))]

/** A point of a sprite's (sprite units from its home's base) as the gibson it is in. */
export const gibsonOf = (s: Pick<Sprite, 'bx' | 'by' | 'bz'>, u: ArrayLike<number>): Position => ({
  x: s.bx + BigInt(Math.floor(u[0] / 65536)),
  y: s.by + BigInt(Math.floor(u[1] / 65536)),
  z: s.bz + BigInt(Math.floor(u[2] / 65536)),
})

const abs = (v: bigint): bigint => (v < 0n ? -v : v)

/**
 * Everything about the sprite `id` names, for a reader standing at `at`
 * (null: nobody), or null when the id is invalid or names an empty home
 * (§4). What needs a block (where it is, its home now, its step) is null
 * while the reader lacks the headers; the rest never depends on time.
 */
export function spriteDetail(id: string, at: SpriteFrom | null, ctx: SpriteDetailCtx): SpriteDetail | null {
  const s = spriteOfId(id, ctx.k)
  if (!s) return null
  // A trail follower has no card of its own (trailFollower.ts): the kind's card is SpriteModal's.
  if (s.kind === 'trail') return null
  // A swarm's id carries its place, so it is checked against its block once the block is known: only the landfall that
  // block names, and only a block that is a landfall, is a swarm (landfallSwarm.ts swarmIsReal).
  if (s.kind === 'swarm' && swarmIsReal(s, ctx.hash, ctx.landfall) === false) return null
  const travels = s.kind === 'traveller'
  // A landfall swarm's home is its landfall's one gibson.
  const homeSide = s.kind === 'swarm' ? 1 : s.kind === 'wall' ? 2 ** PATCH_BITS : 2 ** (travels ? HOME_BITS : s.n)
  const half = s.kind === 'swarm' ? 0n : BigInt(homeSide / 2)
  const habitat = s.kind === 'wall' || s.kind === 'swarm' ? 1 : (travels ? T_HABITAT : HABITAT)[s.hardness]
  // A wall dweller's home is its patch, on its wall's plane: the middle of the patch on the wall's other two axes.
  const wallMid = (b: [bigint, bigint, bigint]): { x: bigint; y: bigint; z: bigint } => {
    const m = b.map((v, a) => (s.kind === 'wall' && a === s.axis ? v : v + half))
    return { x: m[0], y: m[1], z: m[2] }
  }
  const visit = s.kind === 'traveller' ? s.visit : undefined
  const p = ctx.clock === null ? null : positionAt(s, ctx.wallMs, ctx.clock, ctx.time, ctx.hash, ctx.k)

  let now: SpriteNow | null = null
  let home: SpriteHome | null = null
  let step: SpriteStep | null = null
  let away: SpriteAway | null = null
  if (p) {
    const g = gibsonOf(s, p.P)
    now = { state: p.hold ? 'hold' : 'glide', block: p.k, units: [p.P[0], p.P[1], p.P[2]], at: g, along: p.e16 / 65536, outside: [g.x, g.y, g.z].some((v) => v < 0n || v > AXIS_MAX) }
    const mid = Number(half) * 65536
    const h: Units = s.kind === 'traveller' ? s.home : s.kind === 'swarm' ? [0, 0, 0] : s.kind === 'wall' ? [0, 1, 2].map((a) => (a === s.axis ? 0 : mid)) as Units : homeAt(s, p.k)
    home = { block: p.k, units: h, at: gibsonOf(s, h) }
    const hash = ctx.hash(p.k)
    if (hash !== undefined) {
      const w = s.kind === 'traveller' ? { T: targetAt(s, p.k, hash), step: currentStep(s.n, s.lane, hash), chosen: 0 } : s.kind === 'swarm' || s.kind === 'wall' ? { T: targetAt(s, p.k, hash), step: new Uint8Array(0), chosen: 0 } : targetWork(s, p.k, hash, ctx.k)
      step = { block: p.k, hash, digest: bytesToHex(w.step), chosen: w.chosen, target: w.T, at: gibsonOf(s, w.T) }
    }
    if (at && at.plane === s.plane && !now.outside) {
      const c = now.at
      const dx = abs(at.position.x - c.x), dy = abs(at.position.y - c.y), dz = abs(at.position.z - c.z)
      away = { gibsons: dx > dy ? (dx > dz ? dx : dz) : dy > dz ? dy : dz, inSight: hereAt(s, p.k) && (s.kind !== 'swarm' || (ctx.landfall !== undefined && swarmStateAt(s, p.k, ctx.landfall) === 'here')) && sightCheck(s, p.P, at.position, at.plane).inSight }
    }
  }

  const landfall: SpriteLandfall | null = s.kind !== 'swarm' ? null
    : { height: s.height, state: !p ? null : p.k < s.height ? 'before' : ctx.landfall ? swarmStateAt(s, p.k, ctx.landfall) : null }

  let season: SpriteSeason | null = null
  if (visit !== undefined) {
    const [from, to] = seasonBlocks(visit)
    const cur = p ? seasonAt(p.k) : null
    season = { visit, from, to, state: cur === null ? null : cur < visit ? 'before' : cur > visit ? 'left' : 'here' }
  }

  return {
    id: s.id,
    sprite: s,
    name: spriteKindName(s),
    familyName: FAMILY_NAME[s.family],
    family: s.family,
    season,
    landfall,
    kind: s.kind,
    lane: s.kind === 'traveller' ? s.lane : null,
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
    homeSide,
    middle: wallMid([s.bx, s.by, s.bz]),
    homePoint: s.kind === 'traveller' ? gibsonOf(s, s.home) : wallMid([s.bx, s.by, s.bz]),
    wall: s.kind === 'wall' ? { axis: s.axis, height: s.height } : null,
    coord: s.id.slice(0, 64),
    home,
    now,
    away,
    ground: {
      k: s.habitatK,
      hardness: s.hardness,
      name: spriteGroundName(s.hardness),
      multiplier: habitat,
      // A landfall swarm is never rolled: there is always one.
      oneIn: s.kind === 'swarm' ? 1 : s.kind === 'wall' ? 2 ** W_ODDS_SHIFT : 2 ** (visit !== undefined ? V_ODDS_SHIFT : travels ? T_ODDS_SHIFT : s.n + ODDS_SHIFT) / habitat,
      roll: s.roll,
      threshold: s.threshold,
    },
    digest: bytesToHex(s.digest),
    step,
  }
}
