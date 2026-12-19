/**
 * codexSprites.ts - the CODEX's SPRITES section, as lists (owner, 2026-12-19: "We need sprites section in the codex.
 * keep the codex moving"; terrain/BagCodexSprites.tsx draws them).
 *
 * WATCHING: the sprites you WATCH (store/spriteWatch.ts), the newest watch first. Then every sprite you have seen,
 * by family (DECK-0011 §3.5: drifters on ordinary ground, nebula flocks in nebulas, core sprites in the cores), and
 * within a family by side (blue, then red; a drifter is always pale), then by when you first saw it.
 *
 * "First seen" is this device's own record, ordered by its own clock: a codex record, never a game verdict (the
 * DECK's §12: no rule, cost or ranking reads it). The world's first sighting of a sprite (§8.3) is derived from the
 * chains and is not this.
 */

import { FAMILIES, SIDES, type SpriteFamily } from './sprites/constants'
import { spriteClassName } from './sprites/detail'
import { spriteOfId } from './sprites/id'
import type { Sprite } from './sprites/resident'
import type { SpriteRecord, WatchMark } from './sprites/watch'

/** One sprite seen: itself, its name on a tile, when first seen (Unix seconds) and whether it is watched. */
export interface SpriteTile { id: string; sprite: Sprite; name: string; first: number; watched: boolean }

/** A family's group: its heading and its sprites. */
export interface SpriteGroup { family: SpriteFamily; word: string; tiles: SpriteTile[] }

/** One watched sprite: itself and its mark. */
export interface WatchRow { id: string; sprite: Sprite; mark: WatchMark }

const GROUP_WORD: Record<SpriteFamily, string> = { drifter: 'DRIFTERS', nebula: 'NEBULA FLOCKS', core: 'CORE SPRITES' }

/** The sprites ids name, kept for the page: a region's resident never changes (§3.2). */
const known = new Map<string, Sprite | null>()
function spriteOf(id: string): Sprite | null {
  let s = known.get(id)
  if (s === undefined) {
    s = spriteOfId(id)
    if (known.size > 2000) known.clear()
    known.set(id, s)
  }
  return s
}

/** A sprite's name on its tile: its class's name (§3.1), with its side in front when it has one. The family is the group's heading. */
export function spriteTileName(s: Pick<Sprite, 'n' | 'side'>): string {
  const cls = spriteClassName(s.n)
  return s.side === 'pale' ? cls : `${s.side === 'blue' ? 'Blue' : 'Red'} ${cls.toLowerCase()}`
}

/** The watched sprites, newest watch first. An id that names no sprite (never from WATCH) is left out. */
export function watchRows(record: SpriteRecord): WatchRow[] {
  const rows: WatchRow[] = []
  for (const [id, mark] of Object.entries(record.watched)) {
    const sprite = spriteOf(id)
    if (sprite) rows.push({ id, sprite, mark })
  }
  return rows.sort((a, b) => b.mark.at - a.mark.at || (a.id < b.id ? -1 : 1))
}

/** Every family's group, in the DECK's order, each with the sprites seen of it (none: the heading alone). */
export function spriteGroups(record: SpriteRecord): SpriteGroup[] {
  const groups: SpriteGroup[] = FAMILIES.map((family) => ({ family, word: GROUP_WORD[family], tiles: [] }))
  for (const [id, first] of Object.entries(record.seen)) {
    const sprite = spriteOf(id)
    if (!sprite) continue
    groups[FAMILIES.indexOf(sprite.family)].tiles.push({ id, sprite, name: spriteTileName(sprite), first, watched: record.watched[id] !== undefined })
  }
  for (const g of groups) g.tiles.sort((a, b) => SIDES.indexOf(a.sprite.side) - SIDES.indexOf(b.sprite.side) || a.first - b.first || (a.id < b.id ? -1 : 1))
  return groups
}
