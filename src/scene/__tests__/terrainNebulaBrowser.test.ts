/**
 * terrainNebulaBrowser.test.ts - the nebulas drawn for real (scene/nebulaDraw.ts), in Playwright's Chromium on a
 * software GPU: the puffs added into their quarter size buffer, then the frame drawn as the composer draws it, into a
 * float buffer cleared to transparent black, with an opaque shard's box in the middle of the cloud. Read back:
 *
 * - a red cloud (high K) is red, a blue one (low K) is blue, and a lone core cell far out is a small blue light;
 * - every pixel of cloud has alpha above 0 and under the bloom's 0.0005: never a shard face's tag (0), never bloomed;
 * - the box keeps its own colour exactly, cloud or no cloud: the cloud is drawn first and never in front of anything;
 * - outside the square round the volume's ball nothing is drawn at all;
 * - another camera (a portal's) sees none of it, and a volume with no extreme K draws nothing.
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
if (!HAVE_CHROMIUM) console.warn('terrainNebulaBrowser: Playwright Chromium is not installed here (set PLAYWRIGHT_BROWSERS_PATH to where it is); the nebula render test is skipped')

const ENTRY = `
import { BoxGeometry, FloatType, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import { buildNebulaPuffs, PUFF_STRIDE } from '../nebulaPuffs'
import { drawNebulaBuffer, newNebulaRig, NEBULA_LAYER, NEBULA_ORDER, QUAD } from '../nebulaDraw'
const W = 200, H = 300, R = 9, N = 19
const canvas = document.createElement('canvas')
document.body.appendChild(canvas)
const renderer = new WebGLRenderer({ canvas, antialias: false })
renderer.setPixelRatio(1)
renderer.setSize(W, H, false)
// The frame as the composer draws it: its own buffer, cleared to transparent black. Float, so the alpha reads back exactly.
const frame = new WebGLRenderTarget(W, H, { type: FloatType })
const camera = new PerspectiveCamera(55, W / H, 0.1, 1000)
camera.position.set(6, 4, 38)
camera.lookAt(0, 0, 0)
camera.updateMatrixWorld()
const portal = camera.clone()
portal.position.set(-30, 10, 20)
portal.lookAt(0, 0, 0)
portal.updateMatrixWorld()
const close = camera.clone()
close.position.set(0.8, 0.6, 1.4)
close.lookAt(0, 0, 0)
close.updateMatrixWorld()
const inside = camera.clone()
inside.position.set(0.3, 0.2, 0.4)
inside.lookAt(4, 0, -6)
inside.updateMatrixWorld()
const axes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
function volume(k) {
  const values = new Uint8Array(N * N * N)
  for (let d = 0; d < N; d++) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) values[(d * N + r) * N + c] = k(c - R, r - R, d - R)
  return { values, radius: R, centre: { x: 1000n, y: 2000n, z: 3000n }, axes, scaleExp: 0 }
}
function draw(vol, cam, bufCam = camera, walking = false, withBox = true) {
  const built = buildNebulaPuffs(vol, () => -10)
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', QUAD.getAttribute('position').clone())
  g.setIndex(QUAD.getIndex().clone())
  g.setAttribute('aPuff', new InstancedBufferAttribute(built.puff.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  g.setAttribute('aLook', new InstancedBufferAttribute(built.look.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  g.instanceCount = built.count
  const rig = newNebulaRig(R)
  const puffs = new Mesh(g)
  puffs.layers.set(NEBULA_LAYER)
  puffs.frustumCulled = false
  const composite = new Mesh(QUAD)
  composite.renderOrder = NEBULA_ORDER
  composite.frustumCulled = false
  composite.visible = false
  composite.onBeforeRender = (_r, _s, c) => { composite.material.uniforms.uOn.value = c === rig.drawnFor ? 1 : 0 }
  // An opaque shard face in the middle of the cloud, drawn at the usual order.
  const box = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial({ color: 0x00ff00 }))
  const group = new Group()
  group.add(puffs, composite)
  if (withBox) group.add(box)
  const scene = new Scene()
  scene.add(group)
  scene.updateMatrixWorld()
  drawNebulaBuffer(rig, renderer, bufCam, 1, puffs, composite, built.count, walking)
  renderer.setRenderTarget(frame)
  renderer.setClearColor(0x000000, 0)
  renderer.clear()
  renderer.render(scene, cam)
  const px = new Float32Array(W * H * 4)
  renderer.readRenderTargetPixels(frame, 0, 0, W, H, px)
  renderer.setRenderTarget(null)
  let peak = 0, lit = 0, red = 0, blue = 0, tagged = 0, bloomed = 0, boxPx = 0, boxWrong = 0, cornerDrawn = 0
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4
    const r = px[i], gg = px[i + 1], b = px[i + 2], a = px[i + 3]
    const isBox = a > 0.99
    if (isBox) { boxPx++; if (Math.abs(r) > 1e-6 || Math.abs(gg - 1) > 1e-6 || Math.abs(b) > 1e-6) boxWrong++; continue }
    const m = Math.max(r, gg, b)
    if (m > peak) peak = m
    if (m > 0.002) {
      lit++; red += r; blue += b
      if (a <= 0) tagged++
      if (a >= 0.0005) bloomed++
    }
    if ((x < 6 || x >= W - 6) && (y < 6 || y >= H - 6) && (m > 0 || a > 0)) cornerDrawn++
  }
  return { peak, count: built.count, lit, red, blue, tagged, bloomed, boxPx, boxWrong, cornerDrawn, shown: composite.visible }
}
const inBall = (c, r, d, rad) => c * c + r * r + d * d <= rad * rad
window.__nebula = {
  red: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 14 : 8)), camera),
  blue: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 2 : 8)), camera),
  spark: draw(volume((c, r, d) => (c === 4 && r === 0 && d === 0 ? 0 : 8)), camera),
  portal: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 14 : 8)), portal, camera),
  // A spark on the cursor (the volume's middle), from the usual orbit and from 1.7 cells (zoomed in to it).
  sparkAtCursor: draw(volume((c, r, d) => (c === 0 && r === 0 && d === 0 ? 0 : 8)), camera, camera, false, false),
  sparkClose: draw(volume((c, r, d) => (c === 0 && r === 0 && d === 0 ? 0 : 8)), close, close, false, false),
  // Inside a dense cloud: in VIEW a haze all round; in WALK clear at the eye.
  insideView: draw(volume((c, r, d) => (inBall(c, r, d, 8) ? 2 : 8)), inside, inside, false, false),
  insideWalk: draw(volume((c, r, d) => (inBall(c, r, d, 8) ? 2 : 8)), inside, inside, true, false),
  none: draw(volume(() => 8), camera),
  webgl2: renderer.capabilities.isWebGL2,
}
`

let browser: Browser | null = null
let script = ''

beforeAll(async () => {
  if (!HAVE_CHROMIUM) return
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: HERE, loader: 'ts', sourcefile: 'harness.ts' },
    bundle: true, write: false, format: 'iife', target: 'es2020', minify: true,
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
    logLevel: 'silent',
  })
  script = out.outputFiles[0].text
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
}, 120_000)

afterAll(async () => { await browser?.close() })

type Read = { peak: number; count: number; lit: number; red: number; blue: number; tagged: number; bloomed: number; boxPx: number; boxWrong: number; cornerDrawn: number; shown: boolean }

describe.skipIf(!HAVE_CHROMIUM)('the nebulas, drawn and read back', () => {
  it('red high, blue low, a lone spark lit; bloom blind and never a tag; the shard box untouched; nothing outside the ball; nothing for another camera or no K', async () => {
    const ctx = await browser!.newContext({ viewport: { width: 240, height: 340 } })
    const page = await ctx.newPage()
    await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#000"><script>${script.replace(/<\/script/g, '<\\/script')}</script></body></html>`)
    await page.waitForFunction(() => (window as unknown as { __nebula?: unknown }).__nebula !== undefined, null, { timeout: 60_000 })
    const n = await page.evaluate(() => (window as unknown as { __nebula: Record<string, Read> & { webgl2: boolean } }).__nebula)
    await ctx.close()
    expect(errors).toEqual([])
    expect(n.webgl2).toBe(true)

    // A dense red cloud: lit widely, red over blue; a blue one the other way.
    expect(n.red.count).toBeGreaterThan(0)
    expect(n.red.lit).toBeGreaterThan(2000)
    expect(n.red.red).toBeGreaterThan(n.red.blue * 2)
    expect(n.blue.lit).toBeGreaterThan(2000)
    expect(n.blue.blue).toBeGreaterThan(n.blue.red * 2)
    // One core cell alone: a small light, blue (K 0).
    expect(n.spark.lit).toBeGreaterThan(20)
    expect(n.spark.lit).toBeLessThan(n.blue.lit / 4)
    expect(n.spark.blue).toBeGreaterThan(n.spark.red)

    for (const k of ['red', 'blue', 'spark'] as const) {
      // Every cloud pixel carries the bloom-blind mark: alpha above 0 (not a face's tag) and under 0.0005 (not bloomed).
      expect(n[k].tagged, k).toBe(0)
      expect(n[k].bloomed, k).toBe(0)
      // The opaque box in the middle keeps its colour exactly: the cloud is behind everything.
      expect(n[k].boxPx, k).toBeGreaterThan(100)
      expect(n[k].boxWrong, k).toBe(0)
      // The frame's corners are outside the square round the ball: never drawn.
      expect(n[k].cornerDrawn, k).toBe(0)
      expect(n[k].shown, k).toBe(true)
    }

    // Steering in (owner, 2026-12-14): a spark the cursor is on stays, and stays nearly as bright from 1.7 cells as from the
    // orbit (a billboard's light per pixel does not fall with distance); it was a third and then near nothing.
    expect(n.sparkAtCursor.peak).toBeGreaterThan(0.02)
    expect(n.sparkClose.peak).toBeGreaterThan(n.sparkAtCursor.peak * 0.6)
    expect(n.sparkClose.lit).toBeGreaterThan(n.sparkAtCursor.lit)
    // Inside a dense cloud in VIEW it is still a cloud, most of the screen lit, and still under the bloom's line.
    expect(n.insideView.lit).toBeGreaterThan(200 * 300 * 0.5)
    expect(n.insideView.bloomed).toBe(0)
    // WALK in the same cloud: clear round the eye, so less of it, and fainter.
    expect(n.insideWalk.blue).toBeLessThan(n.insideView.blue)

    // A portal's camera, or a volume with no extreme K, sees no cloud at all.
    expect(n.portal.lit).toBe(0)
    expect(n.none.count).toBe(0)
    expect(n.none.lit).toBe(0)
    expect(n.none.shown).toBe(false)
  }, 90_000)
})
