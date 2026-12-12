/**
 * starredChunk.ts - a saved chunk's words and numbers (owner, 2026-11-28:
 * "you can star a survey card and keep it in the mining panel ... then you
 * can view the chunk and it'll show you where it's at").
 *
 * - snapshotOf and cardOfSnapshot: a survey card kept with the star
 *   (lib/starredChunksRecord.ts ChunkSnapshot) and drawn again from it, so
 *   the saved card reads exactly as the live one did.
 * - promptFinds and promptLine: the rare finds that make the survey card ask
 *   you to star the chunk ("Glowcore here. Star this chunk to find it again.").
 * - autoLabel and chunkName: what a saved chunk is called, your note or its
 *   best finds ("Glowcore ×2, Cinderrock ×40").
 * - whereIs: how far, which way and how high a saved chunk is from where you
 *   are. The way is told from where you look (owner, 2026-12-01: "the 'behind
 *   you' arrow totally doesnt work - it seems to be assuming I'm facing the
 *   black sun and doesnt account for where im actually looking"): given the
 *   view (`Facing`: its axes and the live camera's heading on the level,
 *   lib/direction.ts viewHeading), the arrow is a compass with the way you
 *   look at the top, 0 degrees ahead and 90 to your right, and the height is
 *   along the view's up. Without one it is told as if you faced the sun: the
 *   black sun sits at +Z (CYBERSPACE_V2 §11.2, scene/BlackSun.tsx), and the
 *   axes are left-handed, so facing it +X is on your right.
 *
 * Pure: nothing here reads a store or the clock.
 */

import { blockName } from './blocks'
import { COMMON, GROUND_LOOK, PRIZED, type CardRow, type SurveyCardData } from './assay'
import { N, chunkKey, chunkOf, parseChunkKey, type ChunkBase } from './coords'
import { MAX_ROWS, type ChunkSnapshot, type SnapRow, type StarEntry } from '../starredChunksRecord'
import type { AxisName, Position, ViewAxes } from '../space'
import { levelBearing } from '../direction'

/** A saved chunk's gold: its star, its beacon, its outline and its HUD marker. */
export const STAR_GOLD = '#ffcf4a'

/** Cinderrock: not in the prized band, but the owner names it with Glowcore and Voidpearl as a find worth starring. */
export const CINDERROCK = 7
/** The kinds that make the card ask you to star the chunk: the rare band, Glowcore and Cinderrock. */
export const PROMPT_KINDS: ReadonlySet<number> = new Set([...PRIZED, CINDERROCK])

// -- the snapshot --------------------------------------------------------------

const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
function fromHex(h: string): Uint8Array {
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16) || 0
  return out
}

/** A survey card as kept with the star: every kind's counts, the ground, the hardness and the core. `at` is the first survey's date (ms) or null. */
export function snapshotOf(card: SurveyCardData, at: number | null): ChunkSnapshot {
  // Rarest first, MAX_ROWS at most: a chunk's finds are always kept; only the commonest rock of a crowded chunk is left off.
  const rows: SnapRow[] = [...card.finds, ...card.common].slice(0, MAX_ROWS).map((r) => [r.id, r.count, r.mined, Math.min(r.visible, r.count)])
  return {
    g: card.ground?.family ?? null,
    k: card.hardness?.max ?? null,
    m: card.hardness ? Math.round(card.hardness.mean * 100) / 100 : null,
    ...(card.hardness?.folded ? { h: 1 as const } : {}),
    r: rows,
    d: toHex(card.strata.length === 32 ? card.strata : new Uint8Array(32)),
    v: at && at > 0 ? Math.floor(at / 1000) : 0,
  }
}

/** Whether two snapshots say the same (the date it was taken aside). */
export function sameSnapshot(a: ChunkSnapshot | undefined, b: ChunkSnapshot | undefined): boolean {
  const text = (s: ChunkSnapshot | undefined): string => (s ? JSON.stringify([s.g, s.k, s.m, s.h ?? 0, s.r, s.d, s.v]) : '')
  return text(a) === text(b)
}

/** The ground's name and signature rock, as the card shows it. */
export function groundOf(family: string | null): { family: string; name: string; rock: number } | null {
  if (!family) return null
  const look = GROUND_LOOK[family]
  return { family, name: look?.name ?? family.charAt(0).toUpperCase() + family.slice(1), rock: look?.rock ?? 1 }
}

/** A saved card, ready to draw with the survey card's own parts (terrain/SurveyCard.tsx). */
export function cardOfSnapshot(s: ChunkSnapshot): SurveyCardData {
  const rows: CardRow[] = s.r.map(([id, count, mined, seen]) => {
    const visible = Math.min(seen, count)
    return { id, name: blockName(id), count, mined, visible, buried: count - visible, prized: PRIZED.has(id) }
  })
  return {
    ground: groundOf(s.g),
    hardness: s.k === null ? null : { max: s.k, mean: s.m ?? s.k, ...(s.h === 1 ? { folded: true } : {}) },
    finds: rows.filter((r) => !COMMON.has(r.id)),
    common: rows.filter((r) => COMMON.has(r.id)),
    notes: [],
    strata: fromHex(s.d),
    total: rows.reduce((n, r) => n + r.count, 0),
    minedTotal: rows.reduce((n, r) => n + r.mined, 0),
  }
}

// -- the prompt and the names ----------------------------------------------------

/**
 * The finds on a card that make it ask you to star the chunk, rarest first.
 * Every row the card lists counts, even one mined down to 0 while it is open,
 * so the prompt's line never comes and goes under your finger.
 */
export function promptFinds(card: Pick<SurveyCardData, 'finds'>): CardRow[] {
  return card.finds.filter((r) => PROMPT_KINDS.has(r.id))
}

/** "Glowcore here." or "Glowcore and Cinderrock here.": the two rarest finds, named. */
export function findsHere(rows: ReadonlyArray<Pick<CardRow, 'name'>>): string {
  const names = rows.slice(0, 2).map((r) => r.name)
  return `${names.join(' and ')} here.`
}

/** The survey card's prompt for a chunk not starred yet, or null when it holds nothing rare. */
export function promptLine(card: Pick<SurveyCardData, 'finds'>): string | null {
  const rows = promptFinds(card)
  return rows.length ? `${findsHere(rows)} Star this chunk to find it again.` : null
}

const count = (n: number): string => n.toLocaleString('en-US')

/** A saved chunk's best finds left, rarest first: [id, how many]. */
export function topFinds(s: ChunkSnapshot | undefined, n = 2): Array<[number, number]> {
  if (!s) return []
  return s.r.filter(([id, left]) => left > 0 && !COMMON.has(id)).slice(0, n).map(([id, left]) => [id, left])
}

/** "Glowcore ×2, Cinderrock ×40": its best finds; the ground's name when it holds nothing rare. */
export function autoLabel(s: ChunkSnapshot | undefined): string {
  const top = topFinds(s, 2)
  if (top.length) return top.map(([id, n]) => `${blockName(id)} ×${count(n)}`).join(', ')
  const g = groundOf(s?.g ?? null)
  return g ? `${g.name} ground` : 'Saved chunk'
}

/** What a saved chunk is called: your note, else its best finds. */
export function chunkName(e: Pick<StarEntry, 'n' | 's'>): string {
  return e.n && e.n.trim() ? e.n : autoLabel(e.s)
}

/** A saved date as the list shows it: "28 Nov 2026". */
export function savedDate(unixS: number): string {
  if (!(unixS > 0)) return ''
  return new Date(unixS * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// -- where it is ---------------------------------------------------------------

/** A chunk's centre gibson: its corner plus half a side. */
export function chunkCentre(c: ChunkBase): Position {
  const h = BigInt(N / 2)
  return { x: c.x + h, y: c.y + h, z: c.z + h }
}

/** The chunk key a gibson is in. */
export function chunkKeyAt(p: Position, plane: number): string {
  return chunkKey(chunkOf(p.x, p.y, p.z, plane))
}

const abs = (n: bigint): bigint => (n < 0n ? -n : n)
const big = (a: bigint, b: bigint): bigint => (a > b ? a : b)

/** How far, which way and how high a saved chunk is. */
export interface Where {
  /** The chunk is in the plane you are in. */
  samePlane: boolean
  /** You are in it. */
  inside: boolean
  /** How many chunks away: the largest of the three axes' chunk steps. */
  chunks: bigint
  /** How many gibsons from you to its centre: the largest axis gap, as every distance in cyberspace is read. */
  gibsons: bigint
  /** From you to its centre, gibsons, on each axis. */
  dx: bigint
  dy: bigint
  dz: bigint
  /** The arrow on a compass with the way you look at the top (the sun without a Facing): 0 ahead, 90 to your right, clockwise. */
  deg: number
  /** How far it is on the level (across your up), gibsons; 0 when it is straight above or below you. */
  level: number
  /** The way from where you look: "Ahead and to the right", "Behind you". */
  way: string
  /** The height: "12 gibsons above you", "Level with you". */
  height: string
}

/** Nearer than this share of the level distance off an axis counts as straight along it. */
const SIDE = 0.38

/**
 * The way on the level from how far to your right and ahead of you it is
 * (any units, only their proportion counts): the compass arrow, 0 ahead and
 * 90 to your right, and the words, as lib/direction.ts says them.
 */
export function wayOf(right: number, ahead: number): { deg: number; way: string } {
  const len = Math.hypot(right, ahead)
  if (!(len > 0)) return { deg: 0, way: 'Straight up or down' }
  const x = right / len, z = ahead / len
  const deg = Math.round(((Math.atan2(x, z) * 180) / Math.PI + 360) % 360) % 360
  const side = x > SIDE ? 'right' : x < -SIDE ? 'left' : null
  const fore = z > SIDE ? 'ahead' : z < -SIDE ? 'behind' : null
  const way = fore === 'ahead'
    ? (side ? `Ahead and to the ${side}` : 'Ahead')
    : fore === 'behind'
      ? (side ? `Behind you to the ${side}` : 'Behind you')
      : `To the ${side === 'right' ? 'right' : 'left'}`
  return { deg, way }
}

/** The way on the level, facing the sun, from the offsets along +X (right) and +Z (toward the sun). */
export function wayWords(dx: bigint, dz: bigint): { deg: number; way: string } {
  const m = big(abs(dx), abs(dz))
  if (m === 0n) return { deg: 0, way: 'Straight up or down' }
  // Proportions survive the narrowing: each axis as a millionth of the larger.
  return wayOf(Number((dx * 1_000_000n) / m) / 1_000_000, Number((dz * 1_000_000n) / m) / 1_000_000)
}

/** The camera's heading at rest, looking down render -Z. */
const REST_HEADING: readonly [number, number] = [0, -1]

/**
 * The view a saved chunk's way is told from: the view's axes (which
 * cyberspace axis is right, up and out on screen) and the live camera's
 * heading on the level in render space (lib/direction.ts viewHeading), or
 * null when it cannot be told.
 */
export interface Facing {
  axes: ViewAxes
  heading: readonly [number, number] | null
}

/**
 * A cyberspace offset in render space (right, up, out: the mapping the scene
 * draws with, lib/space.ts pointCentre), each axis a share of the largest so
 * a long way off keeps its proportions.
 */
export function renderOffset(d: Readonly<Record<AxisName, bigint>>, axes: ViewAxes): [number, number, number] {
  const m = big(big(abs(d.x), abs(d.y)), abs(d.z))
  if (m === 0n) return [0, 0, 0]
  const part = (a: { axis: AxisName; dir: 1 | -1 }): number => (Number((d[a.axis] * 1_000_000n) / m) / 1_000_000) * a.dir
  return [part(axes.right), part(axes.up), part(axes.out)]
}

/**
 * Where the black sun (the direction +Z, everywhere the same) is on the
 * compass from where you look, 0 ahead and 90 to your right; null when it is
 * straight above or below you. Without a
 * Facing the compass is the sun's own, so 0.
 */
export function sunBearing(facing?: Facing): number | null {
  if (!facing) return 0
  const b = levelBearing(renderOffset({ x: 0n, y: 0n, z: 1n }, facing.axes), facing.heading ?? REST_HEADING)
  return b ? b.deg : null
}

/**
 * The largest count written out in full; past it, a power of 2 (owner,
 * 2026-12-10: "You should just display the chunk distance as a power of 2
 * once it's above 2**17", a far chunk's 25 digits squeezed its name to one
 * letter in SAVED).
 */
export const PLAIN_COUNT_MAX = 1n << 17n

/**
 * log2 of `n` (n > 0) rounded to the nearest whole number, exact for any
 * size: the bit length gives the whole part and the top 53 bits the fraction,
 * so a BigInt never goes to a Number whole.
 */
export function roundedLog2(n: bigint): number {
  const bits = n.toString(2).length
  if (bits <= 53) return Math.round(Math.log2(Number(n)))
  const shift = bits - 53
  return Math.round(Math.log2(Number(n >> BigInt(shift))) + shift)
}

/** A count for reading: in full up to PLAIN_COUNT_MAX ("131,072"), else as a power of 2 ("2^80"), the way the app writes scales. */
export function countWords(n: bigint, one: string, many: string): string {
  if (n > PLAIN_COUNT_MAX) return `2^${roundedLog2(n)} ${many}`
  return `${n.toLocaleString('en-US')} ${n === 1n ? one : many}`
}

/** "1 gibson", "96 gibsons", "2^90 gibsons". */
export function gibsonWords(n: bigint): string {
  return countWords(n, 'gibson', 'gibsons')
}

/** "1 chunk", "3 chunks", "2^80 chunks". */
export function chunkWords(n: bigint): string {
  return countWords(n, 'chunk', 'chunks')
}

/**
 * How far, which way and how high the chunk `key` is from `head` in
 * `headPlane`; null when the key is not a chunk. With `facing`, the way is
 * told from where the camera looks and the height is along the view's up;
 * without it, as if you faced the sun with +Y up.
 */
export function whereIs(head: Position, headPlane: number, key: string, facing?: Facing): Where | null {
  const c = parseChunkKey(key)
  if (!c) return null
  return whereAt(head, headPlane, chunkCentre(c), c, facing)
}

/**
 * Where a point is from you, as whereIs tells a saved chunk: `c` is the chunk
 * holding it, which says how many chunks away and whether you are in it. A
 * saved place (a starred coordinate) is told this way too, from its own point
 * (terrain/SavedPlaces.tsx).
 */
export function whereAt(head: Position, headPlane: number, centre: Position, c: ChunkBase, facing?: Facing): Where {
  const dx = centre.x - head.x, dy = centre.y - head.y, dz = centre.z - head.z
  const here = chunkOf(head.x, head.y, head.z, headPlane)
  const shift = 5n
  const chunks = big(big(abs((c.x - here.x) >> shift), abs((c.y - here.y) >> shift)), abs((c.z - here.z) >> shift))
  const samePlane = c.plane === headPlane
  const inside = samePlane && chunks === 0n
  const gibsons = big(big(abs(dx), abs(dy)), abs(dz))
  let deg: number, way: string, up: bigint, level: number
  if (facing) {
    const d = { x: dx, y: dy, z: dz }
    up = d[facing.axes.up.axis] * BigInt(facing.axes.up.dir)
    const r = renderOffset(d, facing.axes)
    // The level length, from the render offset's shares and the largest gap they are shares of.
    level = Math.hypot(r[0], r[2]) * Number(gibsons)
    // A heading that cannot be told (the camera on its side, looking straight up or down) reads as render -Z, the camera's rest.
    const b = levelBearing(r, facing.heading ?? REST_HEADING)
    ;({ deg, way } = b ? wayOf(b.right, b.ahead) : { deg: 0, way: 'Straight up or down' })
    if (!b) level = 0
  } else {
    up = dy
    ;({ deg, way } = wayWords(dx, dz))
    level = Math.hypot(Number(dx), Number(dz))
  }
  // Inside the chunk a gibson's height off its centre says nothing: you are there.
  const height = inside ? 'You are in it' : up > 0n ? `${gibsonWords(up)} above you` : up < 0n ? `${gibsonWords(-up)} below you` : 'Level with you'
  return { samePlane, inside, chunks, gibsons, dx, dy, dz, deg, level, way: inside ? 'You are in it' : way, height }
}

/**
 * The saved chunk on the locator, a small top-down map with the way you look
 * at the top (Where's compass) and you in the middle: its place as a share
 * of the map's radius (x to the right, y down the screen, so ahead is up),
 * and whether it is past the map's edge (drawn at the rim, pointing out).
 * The map spans `span` chunks from you to its rim: the chunk's own distance,
 * rounded up to 2, 4, 8 ... so a near chunk is drawn near and a far one at
 * the rim.
 */
export function locatorPoint(w: Pick<Where, 'deg' | 'level' | 'chunks'>, maxSpan = 16): { x: number; y: number; span: number; past: boolean } {
  let span = 2
  while (BigInt(span) < w.chunks && span < maxSpan) span *= 2
  const r = span * N
  if (!(w.level > 0)) return { x: 0, y: 0, span, past: false }
  const past = w.level > r
  const share = past ? 1 : w.level / r
  const a = (w.deg * Math.PI) / 180
  return { x: share * Math.sin(a), y: -share * Math.cos(a), span, past }
}

/** A point on the locator's rim at compass bearing `deg` (0 at the top, clockwise), as shares of its radius. */
export function rimPoint(deg: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180
  return { x: Math.sin(a), y: -Math.cos(a) }
}
