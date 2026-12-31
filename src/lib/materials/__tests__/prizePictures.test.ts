/**
 * prizePictures.test.ts - a material's prize pictures are the real piece's: every made kind has its four views, each
 * small enough for a blueprint's record on any browser (none is made or shrunk in the page), and the record made of
 * them gives all four back when it is read.
 */
import { describe, expect, it } from 'vitest'
import { PRIZE_VIEWS, VIEW_MAX_CHARS, readRecord } from '../../blueprint/format'
import { giftRecord } from '../../blueprint/gameBlueprint'
import { KINDS, isMade } from '../../terrain/blocks'
import { MATERIAL_GIFTS, WELL_CORE_GIFTS, WELL_GIFT } from '../materialGifts'
import { WELL_8, isWellItem } from '../../gravityWell/wellItem'
import { PIECE_PRIZE } from '../piecePrize.gen'
import { materialPrizeViews, wholeViews } from '../prizePictures'

describe('the prize pictures of a material', () => {
  it('has the four views of every made kind and of no other, each well within a record\'s limit', () => {
    for (const k of KINDS) {
      expect(k.id in PIECE_PRIZE, k.name).toBe(isMade(k.id))
      if (!isMade(k.id)) continue
      for (const v of PRIZE_VIEWS) {
        expect(PIECE_PRIZE[k.id][v], `${k.name} ${v}`).toMatch(/^data:image\/webp;base64,/)
        expect(PIECE_PRIZE[k.id][v].length, `${k.name} ${v}`).toBeLessThanOrEqual(VIEW_MAX_CHARS / 2)
      }
    }
  })
  it('gives a material its four views and any other block none', async () => {
    expect(Object.keys(await materialPrizeViews(64)).sort()).toEqual(['iso', 'x', 'y', 'z'])
    expect(await materialPrizeViews(1)).toEqual({})
  })
  it('makes of every material\'s gift a record that gives all four pictures back when read', async () => {
    // Every made kind is some gift's prize (a kind may have two recipes).
    // The Well Cores' are theirs (lib/gravityWell/wellCore.ts), listed with the materials where they are open.
    // The Wells have one blueprint for the six (lib/gravityWell/wellItem.ts), drawn as a Well 8; each Well's own pictures are checked below.
    const gifts = [...MATERIAL_GIFTS, ...WELL_CORE_GIFTS, WELL_GIFT]
    expect([...new Set(gifts.map((g) => (g.prize as { block: number }).block))].sort()).toEqual(KINDS.filter((k) => isMade(k.id) && (!isWellItem(k.id) || k.id === WELL_8)).map((k) => k.id).sort())
    for (const k of KINDS.filter((x) => isWellItem(x.id))) expect(Object.keys(await materialPrizeViews(k.id)).sort(), k.name).toEqual(['iso', 'x', 'y', 'z'])
    for (const gift of gifts) {
      const views = await gift.draw()
      const read = readRecord(await giftRecord(gift, views))
      expect(read, gift.title).not.toBeNull()
      for (const v of PRIZE_VIEWS) {
        expect(views[v]?.length, `${gift.title} ${v}`).toBeGreaterThan(0)
        expect(read!.views[v], `${gift.title} ${v}`).toBe(views[v])
      }
    }
  })
  it('never hands over a set a record would drop a picture of', () => {
    const ok = { iso: 'data:a', x: 'data:b', y: 'data:c', z: 'data:d' }
    expect(wholeViews(ok)).toBe(ok)
    expect(wholeViews({ ...ok, iso: 'x'.repeat(VIEW_MAX_CHARS + 1) })).toEqual({})
    expect(wholeViews({ x: 'data:b', y: 'data:c', z: 'data:d' })).toEqual({})
    expect(wholeViews(undefined)).toEqual({})
  })
})
