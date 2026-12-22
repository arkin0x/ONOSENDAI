/**
 * messagePicture.bake.test.tsx - the message's row picture (hud/MessageThumb.tsx) made into image files once, so it
 * looks the same on every device (review of #1156: no glyphs set as text in whatever fonts a device has).
 *
 * The world draws a message as a sealed letter with a ring of glyphs turning round it (scene/LetterField.tsx, under the
 * shared rulebook lib/hiddenLook.ts). The picture is that look held still: the folded sheet one wide and 98/150 of that
 * tall (LETTER_ASPECT), hanging at the letter's -6 degree tilt, in the shared face colour with the bright unread
 * outline and the flap's fold; the hexagonal wax seal at the flap's point (one colour for every message, since it
 * stands for none in particular); and the ring at the shared radius, 24 glyphs set on the circle foot to the letter as
 * the shader sets them, in the HUD's cyan, brighter where the idle wave's two crests stand. Lines and glyphs glow a
 * little, as the scene's do; the face does not. The small picture (the 48px menu grid, a hotbar slot) has no ring and a
 * larger letter, so it still reads that small.
 *
 * With BAKE_MESSAGE_PICTURE=1 (and Playwright's Chromium) this draws both in Chromium, the letters and digits in the
 * HUD's own Monaspace Krypton (public/fonts) and the katakana in the machine's Japanese face, at three times their
 * size, and writes src/assets/message-picture.png (80px) and message-picture-small.png (48px). Otherwise it checks the
 * files are there, PNGs of those sizes. Nothing is fetched.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { chromium } from 'playwright'
import { HIDDEN_FACE, OUTLINE_UNREAD, RING_COLOUR, RING_OPACITY, RING_RADIUS } from '../../lib/hiddenLook'

/** The letter's height for a width of 1 (scene/LetterField.tsx LETTER_ASPECT; not imported, so three stays out). */
const ASPECT = 98 / 150
/** The tilt it hangs at, degrees (scene/LetterField.tsx TILT). */
const TILT_DEG = -6
/** A glyph's size for a letter 1 wide (scene/LetterField.tsx GLYPH_SIZE). */
const GLYPH = 0.18
/** The ring's glyphs, one fixed set (lib/glyphRing RING_CHARS: katakana, capitals and digits, a block now and then). */
const GLYPHS = Array.from('オノセ7KンダイR▒4アZ0ウエX3カキ9ク▓M')
/** The ring drawn this much smaller than the world's, so its glyphs stand clear of the frame's edge. */
const RING_INSET = 0.95
/** The seal's wax: one warm colour for every message. */
const WAX = '#ffb85c'
/** The ink pressed into the wax (lib/hiddenLook SEAL_INK). */
const INK = '#140d03'

/** The picture's side, in its own units (the frame's pixels at THUMB_PX). */
const SIDE = 80
/** The letter's width in the picture: the ring, at RING_RADIUS of it, then fills the frame with a little air. */
const W_FULL = 44
/** The letter's width in the small picture, which has no ring: it fills the frame. */
const W_SMALL = 62

/** The picture as an SVG: the full one (letter, seal and ring), or the small one (letter and seal, larger). */
export function messageSvg(small: boolean): string {
  const W = small ? W_SMALL : W_FULL
  const c = SIDE / 2
  const h = W * ASPECT
  // The sheet in a W by h box, corners cut as the HUD's letter has them (hud/LetterSeal.tsx PAPER, scaled).
  const sx = W / 150
  const sy = h / 98
  const pt = (x: number, y: number): string => `${(x * sx - W / 2).toFixed(2)},${(y * sy - h / 2).toFixed(2)}`
  const paper = [[12, 0], [150, 0], [150, 86], [138, 98], [0, 98], [0, 12]].map(([x, y]) => pt(x, y)).join(' ')
  const flap = [[0, 12], [75, 58], [150, 0]].map(([x, y]) => pt(x, y)).join(' ')
  // The seal at the flap's point: the hexagon, pointed top and bottom.
  const [fx, fy] = pt(75, 58).split(',').map(Number)
  const sr = W * 0.12
  const hex = [-90, -30, 30, 90, 150, 210].map((d) => `${(fx + sr * Math.cos((d * Math.PI) / 180)).toFixed(2)},${(fy + sr * Math.sin((d * Math.PI) / 180)).toFixed(2)}`).join(' ')
  const inner = [-90, -30, 30, 90, 150, 210].map((d) => `${(fx + sr * 0.55 * Math.cos((d * Math.PI) / 180)).toFixed(2)},${(fy + sr * 0.55 * Math.sin((d * Math.PI) / 180)).toFixed(2)}`).join(' ')
  // The ring: each glyph on the circle, its foot to the letter; the idle wave's two crests a little brighter.
  // A touch inside the world's radius (RING_INSET), so the ring has air inside the frame (review of #1156).
  const r = RING_RADIUS * W * RING_INSET
  const size = GLYPH * W * RING_INSET
  const glyphs = GLYPHS.map((g, i) => {
    const a = (i / GLYPHS.length) * Math.PI * 2 - Math.PI / 2
    const x = c + Math.cos(a) * r
    const y = c + Math.sin(a) * r
    const wave = 0.5 + 0.5 * Math.sin(2 * a + 0.6)
    const o = (RING_OPACITY.unread * (0.62 + 0.38 * wave)).toFixed(2)
    const turn = ((a * 180) / Math.PI + 90).toFixed(1)
    return `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" transform="rotate(${turn} ${x.toFixed(2)} ${y.toFixed(2)})" fill-opacity="${o}">${g}</text>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIDE} ${SIDE}" width="${SIDE}" height="${SIDE}">`
    + '<defs><filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>'
    + (small ? '' : `<g filter="url(#g)" fill="${RING_COLOUR}" font-family="'Monaspace Krypton', ui-monospace, 'Hiragino Sans', 'Noto Sans JP', 'Noto Sans CJK JP', 'Unifont-JP', sans-serif" font-size="${size.toFixed(2)}" font-weight="700" text-anchor="middle" dominant-baseline="central">${glyphs}</g>`)
    + `<g transform="translate(${c} ${c + 1}) rotate(${TILT_DEG})">`
    + `<polygon points="${paper}" fill="${HIDDEN_FACE}"/>`
    + `<g filter="url(#g)" fill="none" stroke="${OUTLINE_UNREAD}" stroke-width="${small ? 2 : 1.4}" stroke-linejoin="round"><polygon points="${paper}"/><polyline points="${flap}"/></g>`
    + `<polygon points="${hex}" fill="${WAX}" stroke="rgba(255,255,255,0.75)" stroke-width="0.7"/>`
    + `<polygon points="${inner}" fill="none" stroke="${INK}" stroke-opacity="0.55" stroke-width="0.8"/>`
    + '</g></svg>'
}


/** The files, and the CSS size each is drawn at (written at three times that). */
const FILES: Array<{ path: string; small: boolean; px: number }> = [
  { path: fileURLToPath(new URL('../../assets/message-picture.png', import.meta.url)), small: false, px: 80 },
  { path: fileURLToPath(new URL('../../assets/message-picture-small.png', import.meta.url)), small: true, px: 48 },
]
const SCALE = 3
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
const BAKE = process.env.BAKE_MESSAGE_PICTURE === '1'

/** A PNG's width and height, from its header. */
const pngSize = (b: Buffer): [number, number] => [b.readUInt32BE(16), b.readUInt32BE(20)]

describe('the message picture', () => {
  it.skipIf(!BAKE || !HAVE_CHROMIUM)('is drawn in Chromium and written as PNGs', async () => {
    const font = readFileSync(fileURLToPath(new URL('../../../public/fonts/MonaspaceKrypton-Regular.woff', import.meta.url))).toString('base64')
    const browser = await chromium.launch()
    try {
      for (const f of FILES) {
        const ctx = await browser.newContext({ viewport: { width: f.px, height: f.px }, deviceScaleFactor: SCALE })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><style>'
          + `@font-face { font-family: 'Monaspace Krypton'; src: url(data:font/woff;base64,${font}) format('woff'); }`
          + `html, body { margin: 0; background: transparent; } svg { display: block; width: ${f.px}px; height: ${f.px}px; }`
          + `</style></head><body>${messageSvg(f.small)}</body></html>`)
        await tab.evaluate(async () => { await document.fonts.ready })
        writeFileSync(f.path, await tab.locator('svg').screenshot({ omitBackground: true }))
        await ctx.close()
      }
    } finally { await browser.close() }
  }, 60_000)

  it('is there as PNGs of three times their size', () => {
    for (const f of FILES) {
      const b = readFileSync(f.path)
      expect(b.subarray(1, 4).toString('latin1')).toBe('PNG')
      expect(pngSize(b)).toEqual([f.px * SCALE, f.px * SCALE])
    }
  })
})
