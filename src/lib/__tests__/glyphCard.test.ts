/**
 * glyphCard.test.ts: a cairn's glyphs as a picture (lib/glyphCard.ts; owner,
 * 2026-12-19: "the image should show the glyphes, the bytes, and have the
 * ONOSENDAI logo in one corner and glyphbyte.dev in another corner and the
 * onosendai/G/ link in another place").
 *
 * The drawing is read from a context that writes down what it is asked to
 * draw; the press from a browser of stubs. The picture itself, drawn by a
 * real Chromium, is terrain/__tests__/savedRowsLayout.test.tsx's.
 */

import { describe, expect, it, vi } from 'vitest'
import { CARD_H, CARD_W, GLYPHBYTE_SITE, drawGlyphCard, glyphCardBytes, glyphCardHex, glyphCardLink, glyphCardName, saveGlyphCard, type CardEnv } from '../glyphCard'
import { CAIRN_ORIGIN } from '../cairn'

const ID = '50e4e5e0ec93' + '7f'.repeat(26)

interface Call { fn: string; args: unknown[] }
/** A 2d context that records every call, and the style in force at each text. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[]; texts: Array<{ text: string; x: number; y: number; align: string }> } {
  const calls: Call[] = []
  const texts: Array<{ text: string; x: number; y: number; align: string }> = []
  const state: Record<string, unknown> = {}
  const gradient = { addColorStop: () => {} }
  const ctx = new Proxy(state, {
    get: (t, k: string) => {
      if (k in t) return t[k]
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => gradient
      if (k === 'measureText') return (s: string) => ({ width: s.length * 30 })
      return (...args: unknown[]) => {
        calls.push({ fn: k, args })
        if (k === 'fillText') texts.push({ text: String(args[0]), x: Number(args[1]), y: Number(args[2]), align: String(t.textAlign) })
      }
    },
    set: (t, k: string, v) => { t[k] = v; return true },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls, texts }
}

describe('the names a card goes by', () => {
  it('the file, the link and the bytes all come from the cairn\'s first 6 bytes', () => {
    expect(glyphCardHex(ID)).toBe('50e4e5e0ec93')
    expect(glyphCardName(ID)).toBe('onosendai-glyph-50e4e5e0ec93.png')
    expect(glyphCardLink(ID)).toBe('onosendai.tech/G/50e4e5e0ec93')
    // The printed link is the canonical site's, whatever origin serves the app.
    expect(`https://www.${glyphCardLink(ID)}`).toBe(`${CAIRN_ORIGIN}/G/50e4e5e0ec93`)
    expect(glyphCardBytes(ID)).toEqual(['50', 'e4', 'e5', 'e0', 'ec', '93'])
    expect(glyphCardName(ID.toUpperCase())).toBe('onosendai-glyph-50e4e5e0ec93.png')
  })
})

describe('drawGlyphCard', () => {
  it('writes each byte under its glyph, the /G/ link, and glyphbyte.dev, and draws the wordmark and six framed glyphs', () => {
    const { ctx, calls, texts } = recorder()
    const logo = { the: 'logo' } as unknown as CanvasImageSource
    drawGlyphCard(ctx, ID, logo)
    const said = texts.map((t) => t.text)
    for (const b of ['50', 'e4', 'e5', 'e0', 'ec', '93']) expect(said).toContain(b)
    expect(said).toContain('onosendai.tech/G/50e4e5e0ec93')
    expect(said).toContain(GLYPHBYTE_SITE)
    // Nothing else is written: no name, no coordinate.
    expect(said).toHaveLength(8)
    // The bytes left to right in the cairn's order, on one line, each inside the picture.
    const bytes = texts.filter((t) => /^[0-9a-f]{2}$/.test(t.text))
    expect(bytes.map((t) => t.text)).toEqual(['50', 'e4', 'e5', 'e0', 'ec', '93'])
    for (let i = 1; i < bytes.length; i++) { expect(bytes[i].x).toBeGreaterThan(bytes[i - 1].x); expect(bytes[i].y).toBe(bytes[0].y) }
    // The wordmark in the top left corner, glyphbyte.dev in the top right, the link along the bottom, in the middle.
    const img = calls.find((c) => c.fn === 'drawImage')!
    expect(img.args[0]).toBe(logo)
    expect(Number(img.args[1])).toBeLessThan(CARD_W / 4)
    expect(Number(img.args[2])).toBeLessThan(CARD_H / 4)
    const site = texts.find((t) => t.text === GLYPHBYTE_SITE)!
    expect(site.align).toBe('right')
    expect(site.x).toBeGreaterThan(CARD_W * 0.75)
    expect(site.y).toBeLessThan(CARD_H / 4)
    const link = texts.find((t) => t.text.startsWith('onosendai.tech/G/'))!
    expect(link.x).toBe(CARD_W / 2)
    expect(link.y).toBeGreaterThan(CARD_H * 0.75)
    // Six frames, one a glyph, all inside the picture; then the whole background.
    const frames = calls.filter((c) => c.fn === 'strokeRect')
    expect(frames).toHaveLength(6)
    for (const f of frames) {
      const [x, y, w, h] = f.args as number[]
      expect(x).toBeGreaterThan(60)
      expect(x + w).toBeLessThan(CARD_W - 60)
      expect(y + h).toBeLessThan(bytes[0].y)
    }
    expect(calls.find((c) => c.fn === 'fillRect')!.args).toEqual([0, 0, CARD_W, CARD_H])
  })

  it('without the wordmark\'s picture the word is written in its corner', () => {
    const { ctx, calls, texts } = recorder()
    drawGlyphCard(ctx, ID, null)
    expect(calls.some((c) => c.fn === 'drawImage')).toBe(false)
    const word = texts.find((t) => t.text === 'ONOSENDAI')!
    expect(word.x).toBeLessThan(CARD_W / 4)
    expect(word.y).toBeLessThan(CARD_H / 4)
  })
})

describe('saveGlyphCard', () => {
  function env(over: Partial<CardEnv> = {}): { env: CardEnv; followed: Array<[string, string | null]>; canvas: { width: number; height: number }; drawn: Call[]; sizes: number[][] } {
    const rec = recorder()
    const canvas = { width: 0, height: 0, getContext: () => rec.ctx }
    const followed: Array<[string, string | null]> = []
    const sizes: number[][] = []
    const e: CardEnv = {
      canvas: () => canvas as unknown as HTMLCanvasElement,
      logo: async () => null,
      fonts: async () => {},
      toBlob: async (c) => { sizes.push([c.width, c.height]); return ({ size: 1 }) as unknown as Blob },
      objectUrl: () => 'blob:card',
      revoke: vi.fn(),
      canDownload: () => true,
      follow: (href, name) => { followed.push([href, name]) },
      ...over,
    }
    return { env: e, followed, canvas, drawn: rec.calls, sizes }
  }

  it('draws 1600 by 900 and downloads it as onosendai-glyph-<12 hex>.png', async () => {
    const w = env()
    expect(await saveGlyphCard(ID, w.env)).toBe('saved')
    // Drawn at 1600 by 900, and the canvas let go (0 by 0) once the PNG is made.
    expect(w.sizes).toEqual([[1600, 900]])
    expect([w.canvas.width, w.canvas.height]).toEqual([0, 0])
    expect(w.drawn.some((c) => c.fn === 'fillText' && c.args[0] === 'onosendai.tech/G/50e4e5e0ec93')).toBe(true)
    expect(w.followed).toEqual([['blob:card', 'onosendai-glyph-50e4e5e0ec93.png']])
    expect(w.env.revoke).toHaveBeenCalledWith('blob:card')
  })

  it('where a link cannot download (an old iOS Safari) the picture opens instead', async () => {
    const w = env({ canDownload: () => false })
    expect(await saveGlyphCard(ID, w.env)).toBe('opened')
    expect(w.followed).toEqual([['blob:card', null]])
  })

  it('says so when no picture can be made, and follows nothing', async () => {
    for (const over of [{ canvas: () => null }, { toBlob: async () => null }, { logo: async () => { throw new Error('offline') } }] as Array<Partial<CardEnv>>) {
      const w = env(over)
      expect(await saveGlyphCard(ID, w.env)).toBe('failed')
      expect(w.followed).toEqual([])
    }
  })
})
