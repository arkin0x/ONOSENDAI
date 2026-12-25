/**
 * codexSprites.test.ts - the CODEX's SPRITES lists (lib/codexSprites.ts): the watched sprites newest first, and every
 * sprite seen under its family, by side and then by when it was first seen.
 */
import { describe, expect, it } from 'vitest'
import { goneTravel, spriteGroups, spriteTileName, watchRows } from '../codexSprites'
import { NO_SPRITES, withSeen, withWatch, type WatchMark } from '../sprites/watch'
import { MOVERS, spriteVectors as V } from '../sprites/__tests__/spritesFixture'

// 3 blue, 3 pale, 4 blue, 4 pale, then the travellers 10 to 15 and a blue 10.
const ids: string[] = MOVERS.map((s) => s.id)
const mark = (at: number): WatchMark => ({ at, block: 970520, from: [0, 0, 0], upTo: -1, sum: 0 })

describe('the CODEX\'s sprites', () => {
  it('every family is always there, in the DECK\'s order, empty until one is seen', () => {
    const g = spriteGroups(NO_SPRITES)
    expect(g.map((x) => x.word)).toEqual(['DRIFTERS', 'NEBULA FLOCKS', 'CORE SPRITES', 'VISITORS', 'SWARMS', 'WALL DWELLERS', 'TRAIL FOLLOWERS'])
    expect(g.every((x) => x.tiles.length === 0)).toBe(true)
  })

  it('a sprite seen is under its family, first seen first, and says whether it is watched', () => {
    let r = withSeen(NO_SPRITES, [ids[4]], 300)
    r = withSeen(r, [ids[1]], 100)
    r = withWatch(r, ids[9], mark(200_000))
    r = withSeen(r, [ids[10]], 5)
    const [drifters, nebula] = spriteGroups(r)
    expect(drifters.tiles.map((t) => t.id)).toEqual([ids[1], ids[9], ids[4]])
    expect(drifters.tiles.map((t) => t.watched)).toEqual([false, true, false])
    expect(drifters.tiles.map((t) => t.name)).toEqual(['Homebody', 'Legend', 'Far ranger'])
    expect(drifters.tiles[0].first).toBe(100)
    // A traveller born in a nebula is one of its flock, wherever it is.
    expect(nebula.tiles.map((t) => [t.name, t.gone])).toEqual([['Blue far ranger', false]])
  })

  it('one that is gone stays, marked, after those still there, as it looked, with the distance it had got to', () => {
    const [homebody, legend] = V.gone.map((g: { id: string }) => g.id) as string[]
    const r = {
      watched: { [legend]: { ...mark(9000), upTo: 970600, sum: 65536 * 1234 }, [homebody]: mark(8000), [ids[1]]: mark(5) },
      seen: { [legend]: 1, [homebody]: 2, [ids[1]]: 300 },
    }
    const rows = watchRows(r)
    expect(rows.map((w) => [w.id, w.gone])).toEqual([[ids[1], false], [legend, true], [homebody, true]])
    expect(rows.map((w) => goneTravel(w.mark))).toEqual([null, 1234, null])
    const tiles = spriteGroups(r)[0].tiles
    expect(tiles.map((t) => [t.id, t.gone])).toEqual([[ids[1], false], [legend, true], [homebody, true]])
    // The first draft's homebody at (312, 24, 0): 3 lights, pale, as its vectors had it.
    expect(tiles[2].sprite).toMatchObject({ kind: 'gone', n: 3, side: 'pale', lights: 3, size: 130 })
    expect(tiles[1].name).toBe('Legend')
  })

  it('a text that never was a sprite\'s id is left out', () => {
    const r = { watched: { nope: mark(5) }, seen: { nope: 5 } }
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
