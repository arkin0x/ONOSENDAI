/**
 * prizePictures.test.ts - a material's prize pictures are the real piece's: every made kind has its three views, each
 * small enough for a blueprint's record, and the isometric one is cut to what is drawn.
 */
import { describe, expect, it } from 'vitest'
import { VIEW_MAX_CHARS } from '../../blueprint/format'
import { KINDS, isMade } from '../../terrain/blocks'
import { PIECE_PRIZE } from '../piecePrize.gen'
import { inkBox, materialPrizeViews } from '../prizePictures'

describe('the prize pictures of a material', () => {
  it('has the three views of every made kind and of no other, each within a record\'s limit', () => {
    for (const k of KINDS) {
      expect(k.id in PIECE_PRIZE, k.name).toBe(isMade(k.id))
      if (!isMade(k.id)) continue
      for (const v of ['x', 'y', 'z'] as const) {
        expect(PIECE_PRIZE[k.id][v], `${k.name} ${v}`).toMatch(/^data:image\/webp;base64,/)
        expect(PIECE_PRIZE[k.id][v].length, `${k.name} ${v}`).toBeLessThanOrEqual(VIEW_MAX_CHARS)
      }
    }
  })
  it('finds what is drawn in a picture', () => {
    // 4 by 3, drawn at (1,1) and (2,2).
    const data = new Uint8Array(4 * 3 * 4)
    data[4 * (1 + 4 * 1) + 3] = 255
    data[4 * (2 + 4 * 2) + 3] = 200
    expect(inkBox(data, 4, 3)).toEqual([1, 1, 2, 2])
    expect(inkBox(new Uint8Array(4 * 3 * 4), 4, 3)).toBeNull()
  })
  it('draws nothing where there is no page', async () => {
    expect(await materialPrizeViews(64)).toEqual({})
  })
})
