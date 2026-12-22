/**
 * tilePictures.test.ts: the blocks' tiles as the HUD's pictures (tiles.ts tileUrl). The first block of a new kind draws
 * its tile while the player is walking, so making one never reads a canvas back: that waited for the graphics card, and
 * four new kinds held a slow phone's page for two seconds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TILE_KINDS, makeIconTile, tileUrl } from '../tiles'
import { readPng } from '../../../test/readPng'

afterEach(() => vi.unstubAllGlobals())

/** The kinds drawn from a tile: a made one (ids 64 to 191) may have a picture of its own. */
const TILED = TILE_KINDS.filter((k) => k.id < 64 || k.id > 191)

describe('the HUD pictures of the tiles', () => {
  it('are made with no canvas, every kind and face, pixel for pixel its icon tile', () => {
    vi.stubGlobal('document', { createElement: (tag: string) => { throw new Error(`made a ${tag}`) } })
    for (const kind of TILED) for (const face of [0, 1, 2]) {
      const { width, height, rgb } = readPng(tileUrl(kind, face))
      expect([width, height], kind.name).toEqual([16, 16])
      const want = Uint8ClampedArray.from(makeIconTile(kind, face).flatMap((p) => [0, 1, 2].map((c) => p[c] * (1 + p[3] * 0.6))))
      expect(Array.from(rgb), `${kind.name}, face ${face}`).toEqual(Array.from(want))
    }
  })

  it('are made once each', () => {
    expect(tileUrl(TILE_KINDS[0])).toBe(tileUrl(TILE_KINDS[0]))
  })
})
