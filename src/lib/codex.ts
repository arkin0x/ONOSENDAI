/**
 * codex.ts - the CODEX's entries, and what your own chain proves you found (owner, 2026-12-14: "codex sounds
 * amazing"; living cyberspace, the codex section; rulings of 2026-12-14: a tab in the Bag, private by default with
 * pin-to-profile, firsts DERIVED from the chains that already exist, no claim event).
 *
 * THE ENTRIES. Geology only: what follows from the coordinates and the Bitcoin blocks, the same for everyone.
 * - GROUND: the nebula tiers (scene/nebulaPuffs.ts NEBULA_TIERS, #1276), blue and red, by hardness |K - 8|; and the
 *   rare band (lib/sfxFiles.ts RARE_TIERS), Glowcore to Genesis shard.
 * - LANDMARKS: the famous blocks (Bitcoin's genesis block, the halvings, the Cyber City at 500,000), and every
 *   Bitcoin landfall you have arrived at.
 * - SPRITES (owner, 2026-12-19: "We need sprites section in the codex"): the sprites you WATCH and those you have
 *   seen. Theirs is a record of this device (lib/codexSprites.ts, store/spriteWatch.ts), not read from the chain, and
 *   never pinned.
 *
 * WHAT COUNTS AS FOUND, and when first.
 * - A nebula tier: you stood in it. Every action of your chain stands somewhere (ActionEvent.coordHex); the terrain K
 *   there (cyberspace-core terrainK, the K every hop proof reads) gives its tier and side. First found is the
 *   created_at of the first action that stood there.
 * - A landmark: a hyperjump of your chain arrived at that block (its `B` tag). First found is that ride's created_at.
 *   An arrival in dataspace (plane 0) is a landfall; in ideaspace, a port.
 * - A rare block: you mined one (your MINING record, store/miningStats.ts; its date is the record's first of that
 *   kind, `rare<id>`, kept from the first one mined after the codex shipped).
 * - A material, shown under GROUND after the blocks it is made from: you crafted one (its date, `made<id>`).
 * Only the chain up to its first break counts (events.ts: a verifier treats the chain as invalid from there).
 * EVERY chain of yours counts, not only the one you are on: a derezz keeps what you found (owner, 2026-12-21;
 * store/codexPast.ts keeps the earlier chains' finds).
 * Nothing here is published: the chain is already public and the MINING record is yours, encrypted.
 *
 * PINS. An entry pinned shows on your profile (store/codexPins.ts): a list of entry ids in your kind 0 under
 * PIN_FIELD. Anyone can read them; what they name is not checked here.
 */

import { terrainK } from 'cyberspace-core'
import { xyzOfHex } from './coordFast'
import type { ActionEvent } from './events'
import { RARE_TIERS } from './sfxFiles'
import { KINDS, isMade } from './terrain/blocks'

export type CodexSection = 'ground' | 'sprites' | 'wells' | 'stats' | 'landmarks'

/** The sections, in the tab's order. */
export const CODEX_SECTIONS: ReadonlyArray<{ id: CodexSection; word: string }> = [
  { id: 'ground', word: 'GROUND' },
  { id: 'sprites', word: 'SPRITES' },
  // The wild gravity wells you WATCH (terrain/BagCodexWells.tsx; owner, 2026-12-26).
  { id: 'wells', word: 'WELLS' },
  { id: 'stats', word: 'STATS' },
  { id: 'landmarks', word: 'LANDMARKS' },
]

export type NebulaSide = 'blue' | 'red'

/** One thing the codex can hold. `id` is what a pin names. */
export type CodexEntry =
  | { kind: 'nebula'; id: string; name: string; side: NebulaSide; tier: 1 | 2 | 3 | 4 }
  | { kind: 'rare'; id: string; name: string; block: number; tier: number }
  | { kind: 'made'; id: string; name: string; block: number }
  | { kind: 'famous'; id: string; name: string; height: number }
  | { kind: 'landfall'; id: string; name: string; height: number }

/**
 * The tiers' words, by how they look since nebula pass 2 (#1326; owner, 2026-12-16: "A light blue to a full blue. A
 * light red or pink to a full red"; 2026-12-19: no whitish "bright" one): a light tint, the hue, a deep one, the full
 * colour at the core. The ids stay as they were (nebulaId), so finds already recorded and pins still match.
 */
const NEBULA_NAMES: Record<NebulaSide, readonly [string, string, string, string]> = {
  blue: ['Light blue haze', 'Blue nebula', 'Deep blue nebula', 'Blue nebula core'],
  red: ['Light red haze', 'Red nebula', 'Deep red nebula', 'Red nebula core'],
}

export const nebulaId = (side: NebulaSide, tier: number): string => `nebula:${side}:${tier}`

/** The nebula tiers, blue then red, faintest first. */
export const NEBULA_ENTRIES: ReadonlyArray<Extract<CodexEntry, { kind: 'nebula' }>> = (['blue', 'red'] as const).flatMap((side) =>
  ([1, 2, 3, 4] as const).map((tier) => ({ kind: 'nebula' as const, id: nebulaId(side, tier), name: NEBULA_NAMES[side][tier - 1], side, tier })))

export const rareId = (block: number): string => `rare:${block}`

/** The rare band, commonest first. */
export const RARE_ENTRIES: ReadonlyArray<Extract<CodexEntry, { kind: 'rare' }>> = RARE_TIERS.map((t, i) => ({ kind: 'rare' as const, id: rareId(t.id), name: t.name, block: t.id, tier: i }))

/** The MINING record's first (store/miningStats.ts) for a rare block kind: when the first one was mined. */
export const rareFirstKey = (block: number): string => `rare${block}`

/** The materials (DECK-0009's made blocks), found when crafted. */
export const MADE_ENTRIES: ReadonlyArray<Extract<CodexEntry, { kind: 'made' }>> = KINDS.filter((k) => isMade(k.id)).map((k) => ({ kind: 'made', id: `made:${k.id}`, name: k.name, block: k.id }))

/** The MINING record's first for a material: when it was first crafted. */
export const madeFirstKey = (block: number): string => `made${block}`

export const blockId = (height: number): string => `block:${height}`

/**
 * The famous blocks (living cyberspace, the codex: genesis, the halvings, 500,000; owner, 2026-12-19: "add the
 * Hearthlight Christmas Village to the landmarks, and block 101"), by height. The village stands at block 525,100's
 * landfall, the one nearest the North Pole.
 */
export const FAMOUS_BLOCKS: ReadonlyArray<Extract<CodexEntry, { kind: 'famous' }>> = ([
  [0, 'Genesis block'],
  [101, 'Block 101'],
  [210_000, 'First halving'],
  [420_000, 'Second halving'],
  [500_000, 'Cyber City'],
  [525_100, 'Hearthlight Christmas Village'],
  [630_000, 'Third halving'],
  [840_000, 'Fourth halving'],
] as const).map(([height, name]) => ({ kind: 'famous' as const, id: blockId(height), name, height }))

const FAMOUS_BY_HEIGHT: ReadonlyMap<number, Extract<CodexEntry, { kind: 'famous' }>> = new Map(FAMOUS_BLOCKS.map((e) => [e.height, e]))

/** A block height as people read it. */
export const heightWords = (h: number): string => h.toLocaleString('en-US')

/** A landfall's entry (any height that is not a famous block). */
export function landfallEntry(height: number): Extract<CodexEntry, { kind: 'landfall' }> {
  return { kind: 'landfall', id: blockId(height), name: `Block ${heightWords(height)}`, height }
}

/** The entry a pin names, or null when this client has none by that id. */
export function entryById(id: string): CodexEntry | null {
  const fixed = [...NEBULA_ENTRIES, ...RARE_ENTRIES, ...MADE_ENTRIES].find((e) => e.id === id)
  if (fixed) return fixed
  const m = /^block:(\d{1,9})$/.exec(id)
  if (!m) return null
  const h = Number(m[1])
  return FAMOUS_BY_HEIGHT.get(h) ?? landfallEntry(h)
}

/** The nebula tier and side of terrain K (0 to 16): tier 0 for none (K 4 to 12). As scene/nebulaPuffs.ts nebulaTier. */
export function nebulaOfK(k: number): { side: NebulaSide; tier: 1 | 2 | 3 | 4 } | null {
  if (!(k >= 0 && k <= 16)) return null
  const tier = Math.abs(k - 8) - 4
  if (tier < 1) return null
  return { side: k < 8 ? 'blue' : 'red', tier: tier as 1 | 2 | 3 | 4 }
}

/** A block your chain arrived at: when first, and whether it was a landfall (plane 0) or a port. */
/**
 * A block arrived at: the first time, whether any arrival there was a landfall (plane 0; an arrival in ideaspace at
 * the same height first does not hide a later landfall), and where: the landfall's place when there was one.
 */
export interface Arrival { height: number; first: number; landfall: boolean; coordHex: string }

/**
 * What your chain proves, as far as it has been read: firsts by entry id (unix seconds) and every block arrived at.
 * `count` actions read, the last of them `lastId`; `stopped` once the chain's first break was met (nothing after it
 * counts, so nothing more is read).
 */
export interface ChainFinds {
  count: number
  lastId: string | null
  stopped: boolean
  firsts: Record<string, number>
  arrivals: Record<number, Arrival>
}

export function emptyFinds(): ChainFinds {
  return { count: 0, lastId: null, stopped: false, firsts: {}, arrivals: {} }
}

/** The terrain K at a coordinate (hex), or null when it is not one. */
export function kAtHex(coordHex: string): number | null {
  const p = xyzOfHex(coordHex)
  return p ? terrainK(p.x, p.y, p.z, p.plane) : null
}

/**
 * `finds` with `actions[from..to)` read into it (a new object; `finds` is left as it was). `kOf` gives the terrain K at
 * a coordinate (kAtHex; a test's own), asked once per coordinate per call. A chain is read oldest first, so the first
 * seen is the first found; an earlier one is kept all the same.
 */
export function readFinds(finds: ChainFinds, actions: readonly ActionEvent[], from: number, to: number, kOf: (coordHex: string) => number | null = kAtHex): ChainFinds {
  const out: ChainFinds = { ...finds, firsts: { ...finds.firsts }, arrivals: { ...finds.arrivals } }
  if (out.stopped) return out
  const seen = new Map<string, number | null>()
  const note = (id: string, at: number): void => {
    const had = out.firsts[id]
    if (had === undefined || at < had) out.firsts[id] = at
  }
  const end = Math.min(to, actions.length)
  for (let i = from; i < end; i++) {
    const a = actions[i]!
    out.count = i + 1
    out.lastId = a.id
    if (a.breaks) { out.stopped = true; break }
    let k = seen.get(a.coordHex)
    if (k === undefined) { k = kOf(a.coordHex); seen.set(a.coordHex, k) }
    const neb = k === null ? null : nebulaOfK(k)
    if (neb) note(nebulaId(neb.side, neb.tier), a.createdAt)
    if (a.type === 'hyperjump' && a.toHeight !== undefined) {
      const here: Arrival = { height: a.toHeight, first: a.createdAt, landfall: a.plane === 0, coordHex: a.coordHex }
      const was = out.arrivals[a.toHeight]
      out.arrivals[a.toHeight] = was ? joinArrival(was, here) : here
      note(blockId(a.toHeight), a.createdAt)
    }
  }
  return out
}

/** Two arrivals at one block as one: the earlier time, and the landfall's place; between two of a kind, the earlier's. */
function joinArrival(was: Arrival, here: Arrival): Arrival {
  const takeHere = (here.landfall && !was.landfall) || (here.landfall === was.landfall && here.first < was.first)
  return { height: was.height, first: Math.min(was.first, here.first), landfall: was.landfall || here.landfall, coordHex: takeHere ? here.coordHex : was.coordHex }
}

/** `finds` with what other chains of the same identity proved (store/codexPast.ts): the earliest first of each. How far `finds` was read stays its own. */
export function joinFinds(finds: ChainFinds, others: Pick<ChainFinds, 'firsts' | 'arrivals'>): ChainFinds {
  const firsts = { ...finds.firsts }
  for (const [id, at] of Object.entries(others.firsts)) firsts[id] = Math.min(firsts[id] ?? at, at)
  const arrivals = { ...finds.arrivals }
  for (const a of Object.values(others.arrivals)) arrivals[a.height] = arrivals[a.height] ? joinArrival(arrivals[a.height]!, a) : a
  return { ...finds, firsts, arrivals }
}

/** Whether `finds` were read from this chain (its first `count` actions end with `lastId`), so only the rest is new. */
export function findsFit(finds: ChainFinds, actions: readonly ActionEvent[]): boolean {
  if (finds.count === 0) return true
  return finds.count <= actions.length && actions[finds.count - 1]?.id === finds.lastId
}

/** The landfalls arrived at (not the famous blocks, which have entries of their own), first visit first. */
export function landfallsOf(finds: ChainFinds): Arrival[] {
  return Object.values(finds.arrivals).filter((a) => a.landfall && !FAMOUS_BY_HEIGHT.has(a.height)).sort((a, b) => a.first - b.first || a.height - b.height)
}

// -- pins ---------------------------------------------------------------------

/** The kind 0 field that holds the pinned entries' ids (store/codexPins.ts). */
export const PIN_FIELD = 'onosendai_codex'
/** The most entries pinned at once. */
export const MAX_PINS = 12
const PIN_ID = /^(?:nebula:(?:blue|red):[1-4]|(?:rare|made):\d{1,3}|block:\d{1,9})$/

/** The pinned ids a kind 0's content names, known ones only, each once, at most MAX_PINS. */
export function pinsOf(content: Record<string, unknown> | null): string[] {
  const raw = content?.[PIN_FIELD]
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const id of raw) {
    if (typeof id !== 'string' || !PIN_ID.test(id) || out.includes(id) || !entryById(id)) continue
    out.push(id)
    if (out.length >= MAX_PINS) break
  }
  return out
}

/**
 * The pinned list in a kind 0's content exactly as it is: every entry, strings this version knows or not, anything
 * else, repeats, and past MAX_PINS, untouched (a later version's or another client's), so a pin or an unpin here
 * changes nothing but the one id it adds or takes. No field: empty. A field that is not a list: null, and the caller
 * refuses to pin, so what another client wrote there is never replaced.
 */
export function pinListOf(content: Record<string, unknown> | null): unknown[] | null {
  if (!content || !(PIN_FIELD in content)) return []
  const raw = content[PIN_FIELD]
  return Array.isArray(raw) ? [...raw] : null
}

/** `list` with `id` added at its end, or every copy of it taken off when it is there (MAX_PINS is the caller's). */
export function togglePinIn(list: readonly unknown[], id: string): unknown[] {
  return list.includes(id) ? list.filter((p) => p !== id) : [...list, id]
}

/** The content with `pins` as its pinned ids (the field removed when none), everything else as it was. */
export function withPins(content: Record<string, unknown>, pins: readonly unknown[]): Record<string, unknown> {
  const next = { ...content }
  if (pins.length) next[PIN_FIELD] = [...pins]
  else delete next[PIN_FIELD]
  return next
}
