/**
 * codexSprites.test.ts - the CODEX's SPRITES lists (lib/codexSprites.ts): the watched sprites newest first, and every
 * sprite seen under its family, by side and then by when it was first seen.
 */
import { describe, expect, it } from 'vitest'
import { spriteGroups, spriteTileName, watchRows } from '../codexSprites'
import { NO_SPRITES, withSeen, withWatch, type WatchMark } from '../sprites/watch'
import { spriteVectors as V } from '../sprites/__tests__/spritesFixture'

const ids: string[] = V.sprites.map((s: { id: string }) => s.id)
const mark = (at: number): WatchMark => ({ at, block: 970520, from: [0, 0, 0], upTo: -1, sum: 0 })

describe('the CODEX\'s sprites', () => {
  it('the three families are always there, in the DECK\'s order, empty until one is seen', () => {
    const g = spriteGroups(NO_SPRITES)
    expect(g.map((x) => x.word)).toEqual(['DRIFTERS', 'NEBULA FLOCKS', 'CORE SPRITES'])
    expect(g.every((x) => x.tiles.length === 0)).toBe(true)
  })

  it('a sprite seen is under its family, first seen first, and says whether it is watched', () => {
    let r = withSeen(NO_SPRITES, [ids[3]], 300)
    r = withSeen(r, [ids[0]], 100)
    r = withWatch(r, ids[5], mark(200_000))
    const drifters = spriteGroups(r)[0]
    expect(drifters.tiles.map((t) => t.id)).toEqual([ids[0], ids[5], ids[3]])
    expect(drifters.tiles.map((t) => t.watched)).toEqual([false, true, false])
    expect(drifters.tiles.map((t) => t.name)).toEqual(['Homebody', 'Legend', 'Far ranger'])
    expect(drifters.tiles[0].first).toBe(100)
  })

  it('an id that names no sprite is left out', () => {
    const empty = `${'0'.repeat(64)}:3`
    const r = { watched: { [empty]: mark(5) }, seen: { [empty]: 5 } }
    expect(spriteGroups(r).every((g) => g.tiles.length === 0)).toBe(true)
    expect(watchRows(r)).toEqual([])
  })

  it('the watched are listed newest watch first', () => {
    let r = withWatch(NO_SPRITES, ids[1], mark(1000))
    r = withWatch(r, ids[4], mark(3000))
    r = withWatch(r, ids[2], mark(2000))
    expect(watchRows(r).map((w) => w.id)).toEqual([ids[4], ids[2], ids[1]])
    expect(watchRows(r)[0].mark.at).toBe(3000)
  })

  it('a tile is named for its class, with its side in front when it has one', () => {
    expect(spriteTileName({ n: 3, side: 'pale' })).toBe('Homebody')
    expect(spriteTileName({ n: 6, side: 'blue' })).toBe('Blue ranger')
    expect(spriteTileName({ n: 9, side: 'red' })).toBe('Red far ranger')
    expect(spriteTileName({ n: 15, side: 'blue' })).toBe('Blue legend')
  })
})
