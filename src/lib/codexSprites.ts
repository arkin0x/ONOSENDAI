/**
 * codexSprites.ts - the CODEX's SPRITES section, as lists (owner, 2026-12-19: "We need sprites section in the codex.
 * keep the codex moving"; terrain/BagCodexSprites.tsx draws them).
 *
 * WATCHING: the sprites you WATCH (store/spriteWatch.ts), the newest watch first. Then every sprite you have seen,
 * by family (DECK-0011 §3.5: drifters on ordinary ground, nebula flocks in nebulas, core sprites in the cores), and
 * within a family by side (blue, then red; a drifter is always pale), then by when you first saw it.
 *
 * GONE. The rules of 2026-12-21 (DECK-0011 §4.3) left nearly every sprite watched or seen before them without a home.
 * They stay in both lists, marked, as they looked (lib/sprites/gone.ts), after those still there: a row keeps the
 * distance its sprite had reached, and only the player takes it off.
 *
 * KINDS: every kind there is (lib/sprites/kinds.ts), each its own entry, lit once you have seen one of it and a dark
 * silhouette until then, as every CODEX entry not yet found (owner, 2026-12-25: "and having different kinds to find").
 *
 * "First seen" is this device's own record, ordered by its own clock: a codex record, never a game verdict (the
 * DECK's §12: no rule, cost or ranking reads it). The world's first sighting of a sprite (§8.3) is derived from the
 * chains and is not this.
 */

import { FAMILIES, SIDES, type SpriteFamily } from './sprites/constants'
import { spriteClassName, spriteKindName } from './sprites/detail'
import { goneSprite, type GoneSprite } from './sprites/gone'
import { knownSprite } from './sprites/id'
import { familiesOf, KINDS, type SpriteKind } from './sprites/kinds'
import type { Sprite } from './sprites/resident'
import { gibsonsOf, type SpriteRecord, type WatchMark } from './sprites/watch'

/** One sprite seen: itself (or what is left of it, `gone`), its name on a tile, when first seen (Unix seconds) and whether it is watched. */
export interface SpriteTile { id: string; sprite: Sprite | GoneSprite; gone: boolean; name: string; first: number; watched: boolean }

/** A family's group: its heading and its sprites. */
export interface SpriteGroup { family: SpriteFamily; word: string; tiles: SpriteTile[] }

/** One watched sprite: itself (or what is left of it, `gone`) and its mark. */
export interface WatchRow { id: string; sprite: Sprite | GoneSprite; gone: boolean; mark: WatchMark }

const GROUP_WORD: Record<SpriteFamily, string> = { drifter: 'DRIFTERS', nebula: 'NEBULA FLOCKS', core: 'CORE SPRITES', visitor: 'VISITORS', swarm: 'SWARMS', wall: 'WALL DWELLERS', trail: 'TRAIL FOLLOWERS' }

/** One kind's entry: the kind, how many of it you have seen, when you first saw one (Unix seconds) and that one, or none. */
export interface KindTile { kind: SpriteKind; count: number; first: number | null; id: string | null; sprite: Sprite | GoneSprite | null }

/** Every kind in the table's order, each with what you have seen of it. A kind this app does not know is not listed. */
export function kindTiles(record: Pick<SpriteRecord, 'seen'>, table: readonly SpriteKind[] = KINDS): KindTile[] {
  // Only a family of two kinds or more is listed (coordinator, 12-25): a family's one kind would only say its heading again.
  const per = new Map<string, number>()
  for (const k of table) for (const f of familiesOf(k)) per.set(f, (per.get(f) ?? 0) + 1)
  const tiles = table.filter((k) => familiesOf(k).some((f) => (per.get(f) ?? 0) >= 2)).map((kind): KindTile => ({ kind, count: 0, first: null, id: null, sprite: null }))
  const at = new Map(tiles.map((t, i) => [t.kind.id, i]))
  for (const [id, first] of Object.entries(record.seen)) {
    const sprite = spriteOf(id)
    const i = sprite ? at.get(sprite.kindId) : undefined
    if (i === undefined) continue
    const t = tiles[i]
    t.count++
    if (t.first === null || first < t.first || (first === t.first && t.id !== null && id < t.id)) { t.first = first; t.id = id; t.sprite = sprite }
  }
  return tiles
}

/** The sprite an id names, or what is left of the one it named; null for a text that never was a sprite's id. */
const spriteOf = (id: string): Sprite | GoneSprite | null => knownSprite(id) ?? goneSprite(id)

/** How far a gone sprite had travelled when it was last worked out, gibsons, or null when it never was. */
export const goneTravel = (mark: WatchMark): number | null => (mark.upTo >= 0 ? gibsonsOf(mark.sum) : null)

/** A sprite's name on its tile: its class's name (§3.1), with its side in front when it has one. The family is the group's heading. */
export function spriteTileName(s: Pick<Sprite, 'n' | 'side'> & { kind?: string }): string {
  // A wall dweller is named for where it lives, not its size (wallDweller.ts).
  // A trail follower's tile is the kind's, a Stirring (trailFollower.ts): they have no ids of their own.
  if (s.kind === 'trail') return 'Stirring'
  const cls = s.kind === 'wall' ? 'Wall dweller' : spriteClassName(s.n)
  return s.side === 'pale' ? cls : `${s.side === 'blue' ? 'Blue' : 'Red'} ${cls.toLowerCase()}`
}

/** The watched sprites, newest watch first, then those that are gone in the same order. */
export function watchRows(record: SpriteRecord): WatchRow[] {
  const rows: WatchRow[] = []
  for (const [id, mark] of Object.entries(record.watched)) {
    const sprite = spriteOf(id)
    if (sprite) rows.push({ id, sprite, gone: sprite.kind === 'gone', mark })
  }
  return rows.sort((a, b) => Number(a.gone) - Number(b.gone) || b.mark.at - a.mark.at || (a.id < b.id ? -1 : 1))
}

/** Every family's group, in the DECK's order, each with the sprites seen of it (none: the heading alone). */
export function spriteGroups(record: SpriteRecord): SpriteGroup[] {
  const groups: SpriteGroup[] = FAMILIES.map((family) => ({ family, word: GROUP_WORD[family], tiles: [] }))
  // The landfall swarm is one sprite whatever landfall it was seen at (landfallSwarm.ts): one tile, from the first time
  // it was seen, that opens the newest landfall it was seen at. The landfalls themselves are LANDMARKS'.
  let swarmFirst = Infinity
  let swarmNewest: { id: string; sprite: Sprite & { kind: 'swarm' } } | null = null
  for (const [id, first] of Object.entries(record.seen)) {
    const sprite = spriteOf(id)
    if (!sprite) continue
    if (sprite.kind === 'swarm') {
      if (first < swarmFirst) swarmFirst = first
      if (!swarmNewest || sprite.height > swarmNewest.sprite.height) swarmNewest = { id, sprite }
      continue
    }
    groups[FAMILIES.indexOf(sprite.family)].tiles.push({ id, sprite, gone: sprite.kind === 'gone', name: spriteTileName(sprite), first, watched: record.watched[id] !== undefined })
  }
  if (swarmNewest) groups[FAMILIES.indexOf('swarm')].tiles.push({ id: swarmNewest.id, sprite: swarmNewest.sprite, gone: false, name: spriteKindName(swarmNewest.sprite), first: swarmFirst, watched: false })
  for (const g of groups) g.tiles.sort((a, b) => Number(a.gone) - Number(b.gone) || SIDES.indexOf(a.sprite.side) - SIDES.indexOf(b.sprite.side) || a.first - b.first || (a.id < b.id ? -1 : 1))
  return groups
}
