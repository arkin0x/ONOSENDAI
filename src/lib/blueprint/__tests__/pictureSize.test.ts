/**
 * pictureSize.test.ts: a blueprint's picture is shown up to 1024 pixels a side, by its own first bytes (PNG, JPEG,
 * WebP, moving ones too); any other reads as absent, for every place that shows one.
 */
import { describe, expect, it } from 'vitest'
import { PICTURE_MOST, pictureFits, pictureSides } from '../pictureSize'
import { readRecord, recordTemplate, sheetShape, type Sheet } from '../format'
import { PIC, anmf, be32, chunk, jpeg, le24, png, riff, uriOf, vp8, vp8l, vp8x } from '../../../test/pictures'
import { UNKNOWN_FACE, shownFace } from '../../../terrain/PrizeIcon'

const FORMATS: Array<[string, string, (w: number, h: number) => number[]]> = [
  ['PNG', 'png', (w, h) => png(w, h)],
  ['a moving PNG', 'png', (w, h) => png(16, 16, chunk('fcTL', [...be32(0), ...be32(w), ...be32(h), ...new Array<number>(14).fill(0)]))],
  ['JPEG', 'jpeg', (w, h) => jpeg(w, h)],
  ['a stepped JPEG', 'jpeg', (w, h) => jpeg(w, h, [], 0xc2)],
  ['WebP', 'webp', (w, h) => riff(vp8(w, h))],
  ['a lossless WebP', 'webp', (w, h) => riff(vp8l(w, h))],
  ['a WebP by its canvas', 'webp', (w, h) => riff(vp8x(w, h), vp8(16, 16))],
  ['a WebP by the picture in it', 'webp', (w, h) => riff(vp8x(16, 16), vp8l(w, h))],
  ['a moving WebP by its frame', 'webp', (w, h) => riff(vp8x(16, 16), anmf(w, h, vp8(16, 16)))],
  ['a moving WebP by the picture in a frame', 'webp', (w, h) => riff(vp8x(16, 16), anmf(16, 16, vp8(w, h)))],
]

describe('a picture\'s size, by its own bytes', () => {
  for (const [name, kind, make] of FORMATS) {
    it(`${name}: up to ${PICTURE_MOST} a side it is shown, past that on either side it is not`, () => {
      for (const [w, h] of [[256, 256], [1024, 1024], [40, 1024]]) expect(pictureFits(uriOf(make(w!, h!), kind)), `${w}x${h}`).toBe(true)
      for (const [w, h] of [[1025, 16], [16, 1025], [10_000, 10_000]]) expect(pictureFits(uriOf(make(w!, h!), kind)), `${w}x${h}`).toBe(false)
    })
  }

  it('what it is comes from its bytes, never from what its address calls it', () => {
    for (const kind of ['png', 'jpeg', 'webp']) {
      expect(pictureFits(uriOf(jpeg(5000, 5000), kind))).toBe(false)
      expect(pictureFits(uriOf(png(5000, 5000), kind))).toBe(false)
      expect(pictureFits(uriOf(png(256, 256), kind))).toBe(true)
    }
  })

  it('a small picture carried inside a JPEG is not taken for it', () => {
    const inside = jpeg(16, 16), n = inside.length + 2
    expect(pictureSides(Uint8Array.from(jpeg(5000, 4000, [0xff, 0xe1, n >> 8, n & 255, ...inside])))).toEqual([5000, 4000])
  })

  it('a JPEG has one frame header, before its scans or between them; its data and what follows its end are not read as one', () => {
    const head = (w: number, h: number): number[] => jpeg(w, h).slice(20), scan = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]
    const data = [1, 2, 0xff, 0, 0xff, 0xd0, 3, 0xff, 0], end = [0xff, 0xd9], table = [0xff, 0xc4, 0, 4, 0, 0]
    const one = [...jpeg(256, 256), ...table, ...scan, ...data]
    expect(pictureSides(Uint8Array.from([...one, ...table, ...scan, ...data, ...end, ...head(5000, 5000)]))).toEqual([256, 256])
    for (const again of [head(5000, 5000), head(256, 256), [0xff, 0xff, ...head(5000, 5000)], [0xff, 0xdc, 0, 4, 0x20, 0], [0xff, 0xde, ...head(256, 256).slice(2)]]) {
      expect(pictureFits(uriOf([...jpeg(256, 256), ...again, ...scan, ...data, ...end], 'jpeg'))).toBe(false)
      expect(pictureFits(uriOf([...one, ...again, ...scan, ...data, ...end], 'jpeg'))).toBe(false)
    }
  })

  it('one that cannot be read is not shown', () => {
    const gif = [...'GIF89a'].map((c) => c.charCodeAt(0)).concat([16, 0, 16, 0, 0, 0, 0, 0, 0, 0])
    const parts: number[][] = [[], [1, 2, 3], gif, png(256, 256).slice(0, 20), png(0, 16), jpeg(256, 0), jpeg(256, 256).slice(0, 8), [0xff, 0xd8, 0x00, ...jpeg(16, 16).slice(2)],
      riff(vp8x(256, 256)), riff(vp8(256, 256)).slice(0, 24), riff([...'VP8 '].map((c) => c.charCodeAt(0)).concat([10, 0, 0, 0, 0, 0, 0, 1, 2, 3, 0, 1, 0, 1])), png(16, 16, chunk('IHDR', [...be32(16), ...be32(16), 8, 6, 0, 0, 0]))]
    parts.forEach((b, i) => expect(pictureFits(uriOf(b, 'png')), String(i)).toBe(false))
    expect(le24(0x010203)).toEqual([3, 2, 1])
  })
})

describe('a record\'s pictures', () => {
  const read = (views: Record<string, string>, reveal: 'render' | 'silhouette'): ReturnType<typeof readRecord> => {
    const sheet = { ...sheetShape({ size: [1, 1, 1], cells: Uint16Array.from([1]) }, () => true), lock: 'standard', prize: { reveal, views } } as Sheet
    return readRecord({ ...recordTemplate({ lookup: '5'.repeat(64), sheet, sealed: 'AAAA', title: 'Sky Shrine', createdAt: 1 }), id: 'c'.repeat(64), pubkey: 'b'.repeat(64), sig: '' })
  }

  it('a usual one is read unchanged; one past the size is absent, the record itself still reads, and its slot has the question mark', () => {
    for (const reveal of ['render', 'silhouette'] as const) {
      const usual = read({ iso: PIC, z: PIC }, reveal)!
      expect(usual.views).toEqual({ iso: PIC, z: PIC })
      expect(shownFace(reveal, usual.views)).toEqual({ kind: 'picture', src: PIC, outline: reveal === 'silhouette' })
      for (const [name, kind, make] of FORMATS) {
        const large = read({ iso: uriOf(make(4000, 3000), kind) }, reveal)!
        expect(large.title, name).toBe('Sky Shrine')
        expect(large.views, name).toEqual({})
        expect(shownFace(reveal, large.views), name).toBe(UNKNOWN_FACE)
      }
    }
  })
})
