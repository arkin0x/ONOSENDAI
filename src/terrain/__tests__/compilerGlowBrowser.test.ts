/**
 * compilerGlowBrowser.test.ts - the held Compiler's light writes pixels any browser shows (terrain/compilerGlow.ts).
 *
 * Owner, 2026-12-11: "when pressing F to swing the Compiler just for fun, it used to spray sparks around the
 * compiler in a wide area, but now the sparks seem to disappear as soon as they don't occlude the compiler." The glow
 * wrote its light with an alpha of 0 into a premultiplied canvas that lies over the page. WebGL leaves such a pixel
 * undefined: a browser that blends the canvas into the page itself adds it, one that hands the canvas to the system's
 * compositor drops it, so the sparks showed only over the hammer's body, where its alpha was under them.
 *
 * In a real WebGL canvas (Playwright's Chromium, a software GPU) each of the glow's materials is drawn as
 * HeldCompiler.tsx draws it, on a transparent canvas with nothing else in it, the way a spark flies out past the
 * hammer: sparks new, middling and dying; the halo, the flash and its rays; a ring's bar, overlapping; the streak.
 * Every pixel read back must be a valid premultiplied colour (alpha at least its brightest channel), and every pixel
 * with light in it must have alpha. Before the fix each lit pixel read alpha 0.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { chromium, type Browser } from 'playwright'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('compilerGlowBrowser: Playwright Chromium is not installed here (set PLAYWRIGHT_BROWSERS_PATH to where it is); the glow test is skipped')

/** The page's script: each glow material drawn alone on a clear, transparent canvas, and its pixels read back. */
const ENTRY = `
import { BufferAttribute, BufferGeometry, Mesh, OrthographicCamera, PlaneGeometry, Points, Scene, Vector3, WebGLRenderer } from 'three'
import { BAR_FRAGMENT, BAR_VERTEX, HALO_FRAGMENT, QUAD_VERTEX, SPARK_FRAGMENT, SPARK_VERTEX, TRAIL_FRAGMENT, TRAIL_VERTEX, addMaterial } from '../compilerGlow'
const W = 96, H = 96
const canvas = document.createElement('canvas')
document.body.appendChild(canvas)
// As HeldCompiler.tsx's Canvas: alpha, premultiplied. The drawing kept, to be read back.
const renderer = new WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(W, H, false)
renderer.setClearColor(0x000000, 0)
const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10)
camera.position.set(0, 0, 1)
const orange = new Vector3(1, 0.2, 0.01), cyan = new Vector3(0.2, 0.8, 1)
function read() {
  const gl = renderer.getContext()
  const px = new Uint8Array(W * H * 4)
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px)
  let lit = 0, dark = 0, invalid = 0, worst = 0
  for (let i = 0; i < px.length; i += 4) {
    const c = Math.max(px[i], px[i + 1], px[i + 2]), a = px[i + 3]
    if (c > 8) lit++
    if (c > 8 && a === 0) dark++
    // A premultiplied colour never has a channel above its alpha (a step of rounding allowed).
    if (c > a + 1) { invalid++; worst = Math.max(worst, c - a) }
  }
  return { lit, dark, invalid, worst }
}
function draw(make) {
  const scene = new Scene()
  for (const o of make()) scene.add(o)
  renderer.clear()
  renderer.render(scene, camera)
  return read()
}
function sparks() {
  // Sparks new, middling and dying, out in the open: no body under them.
  const fades = [1, 0.8, 0.5, 0.3, 0.15, 0.05]
  const g = new BufferGeometry()
  const P = new Float32Array(fades.length * 3)
  fades.forEach((_, i) => { P[i * 3] = -0.8 + i * 0.3; P[i * 3 + 1] = (i % 2) * 0.3 - 0.15; P[i * 3 + 2] = 0 })
  g.setAttribute('position', new BufferAttribute(P, 3))
  g.setAttribute('aFade', new BufferAttribute(new Float32Array(fades), 1))
  g.setAttribute('aSize', new BufferAttribute(new Float32Array(fades.map(() => 0.1)), 1))
  const m = addMaterial(SPARK_VERTEX, SPARK_FRAGMENT, { uPx: { value: 120 } })
  const p = new Points(g, m)
  p.frustumCulled = false
  return [p]
}
function halo(star) {
  const m = addMaterial(QUAD_VERTEX, HALO_FRAGMENT, { uColor: { value: orange }, uLevel: { value: 1.6 }, uStar: { value: star } })
  const q = new Mesh(new PlaneGeometry(2, 2), m)
  q.scale.setScalar(0.8)
  return [q]
}
function bars() {
  // Two of a ring's bars over each other at their brightest (uLevel 1.9 and 2.4): light past 1, summed.
  const a = new Mesh(new PlaneGeometry(1.2, 0.3), addMaterial(BAR_VERTEX, BAR_FRAGMENT, { uColor: { value: orange }, uLevel: { value: 1.9 } }))
  const b = new Mesh(new PlaneGeometry(0.3, 1.2), addMaterial(BAR_VERTEX, BAR_FRAGMENT, { uColor: { value: cyan }, uLevel: { value: 2.4 } }))
  return [a, b]
}
function streak() {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([-0.8, -0.1, 0, -0.8, 0.1, 0, 0.8, -0.1, 0, 0.8, 0.1, 0]), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 0, 1, 0]), 2))
  g.setAttribute('aFade', new BufferAttribute(new Float32Array([1, 1, 0.5, 0.5]), 1))
  g.setIndex([0, 1, 2, 1, 3, 2])
  const m = addMaterial(TRAIL_VERTEX, TRAIL_FRAGMENT, { uLevel: { value: 0.5 } })
  const s = new Mesh(g, m)
  s.frustumCulled = false
  return [s]
}
window.__glow = {
  sparks: draw(sparks),
  halo: draw(() => halo(0)),
  flash: draw(() => halo(1)),
  bars: draw(bars),
  streak: draw(streak),
  webgl: !!renderer.getContext(),
}
`

let browser: Browser | null = null
let script = ''

beforeAll(async () => {
  if (!HAVE_CHROMIUM) return
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: HERE, loader: 'ts', sourcefile: 'harness.ts' },
    bundle: true, write: false, format: 'iife', target: 'es2020', minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  script = out.outputFiles[0].text
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
}, 120_000)

afterAll(async () => { await browser?.close() })

type Read = { lit: number; dark: number; invalid: number; worst: number }

describe.skipIf(!HAVE_CHROMIUM)('the held Compiler\'s light, read back from its canvas', () => {
  it('sparks, halo, flash, ring bars and streak: lit where drawn, every lit pixel has alpha, every pixel a valid premultiplied colour', async () => {
    const ctx = await browser!.newContext({ viewport: { width: 200, height: 200 } })
    const page = await ctx.newPage()
    await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#000"><script>${script.replace(/<\/script/g, '<\\/script')}</script></body></html>`)
    await page.waitForFunction(() => (window as unknown as { __glow?: unknown }).__glow !== undefined, null, { timeout: 30_000 })
    const glow = await page.evaluate(() => (window as unknown as { __glow: Record<string, Read> & { webgl: boolean } }).__glow)
    await ctx.close()
    expect(errors).toEqual([])
    expect(glow.webgl).toBe(true)
    for (const name of ['sparks', 'halo', 'flash', 'bars', 'streak'] as const) {
      const r = glow[name]
      // Drawn: light on the canvas.
      expect(r.lit, `${name} drew no light`).toBeGreaterThan(name === 'sparks' ? 20 : 100)
      // No light at alpha 0: a compositor that respects premultiplied alpha would drop it (the owner's vanishing sparks).
      expect(r.dark, `${name}: ${r.dark} of ${r.lit} lit pixels at alpha 0`).toBe(0)
      // Every pixel valid premultiplied: no channel above its alpha.
      expect(r.invalid, `${name}: ${r.invalid} pixels brighter than their alpha (by up to ${r.worst})`).toBe(0)
    }
  }, 60_000)
})
