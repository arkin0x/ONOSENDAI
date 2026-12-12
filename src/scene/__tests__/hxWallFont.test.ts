/**
 * hxWallFont.test.ts - the hX wall's label glyphs (scene/HxWall.tsx
 * glyphTexture) never stay hidden: drawn in a monospace stand-in when the
 * in-world typeface fails to load or is slow, and drawn again, once, in the
 * typeface when it comes later.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

type Load = { resolve: (v: unknown[]) => void; reject: (e: unknown) => void }

/** A document with a canvas that records the fonts it drew in, and a font set whose load the test settles. */
function fakeDocument(): { fontsDrawn: string[]; load: Load } {
  const fontsDrawn: string[] = []
  const load = {} as Load
  const g = {
    font: '', fillStyle: '', shadowColor: '', shadowBlur: 0, globalCompositeOperation: '', textAlign: '', textBaseline: '',
    fillRect: () => {}, fillText() { fontsDrawn.push(this.font) },
  }
  const canvas = { width: 0, height: 0, getContext: () => g }
  const fonts = {
    check: () => false,
    load: () => new Promise((resolve, reject) => { load.resolve = resolve; load.reject = reject }),
    [Symbol.iterator]: function* () {},
  }
  ;(globalThis as { document?: unknown }).document = { createElement: () => canvas, fonts }
  return { fontsDrawn, load }
}

afterEach(() => {
  vi.useRealTimers()
  delete (globalThis as { document?: unknown }).document
  vi.resetModules()
})

describe('the hX wall label glyphs', () => {
  it('a typeface that fails to load: drawn in the monospace stand-in at once', async () => {
    // The module first (the app's own imports read no fake document), then the document the texture is drawn on.
    const m = await import('../HxWall')
    const d = fakeDocument()
    expect(m.glyphTexture()).not.toBeNull()
    expect(m.glyphsDrawn()).toBe(false)
    d.load.reject(new Error('offline'))
    await new Promise((r) => setTimeout(r, 0))
    expect(m.glyphsDrawn()).toBe(true)
    expect(d.fontsDrawn.every((f) => f.includes('monospace'))).toBe(true)
  }, 60_000)

  it('a slow typeface: the stand-in after FONT_WAIT_MS, then the typeface once when it comes', async () => {
    const m = await import('../HxWall')
    vi.useFakeTimers()
    const d = fakeDocument()
    m.glyphTexture()
    expect(m.glyphsDrawn()).toBe(false)
    vi.advanceTimersByTime(m.FONT_WAIT_MS + 10)
    expect(m.glyphsDrawn()).toBe(true)
    const before = d.fontsDrawn.length
    expect(d.fontsDrawn.every((f) => f.includes('monospace'))).toBe(true)
    d.load.resolve([{}])
    await vi.runAllTimersAsync()
    const after = d.fontsDrawn.slice(before)
    expect(after.length).toBeGreaterThan(0)
    expect(after.every((f) => f.includes('Monaspace Krypton'))).toBe(true)
    // Once: nothing more is drawn after.
    const n = d.fontsDrawn.length
    vi.advanceTimersByTime(m.FONT_WAIT_MS * 2)
    expect(d.fontsDrawn.length).toBe(n)
  }, 60_000)
})
