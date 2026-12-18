/**
 * terrainNebulaBrowser.test.ts - the nebulas drawn for real (scene/nebulaDraw.ts), in Playwright's Chromium on a
 * software GPU: the puffs added into their quarter size buffer, then the frame drawn as the composer draws it, into a
 * float buffer cleared to transparent black, with an opaque shard's box in the cloud, behind it or in front of it. Read
 * back:
 *
 * - a red cloud (high K) is red, a blue one (low K) is blue, and a lone core cell far out is a small blue light;
 * - every pixel of cloud has alpha above 0 and under the bloom's 0.0005: never a shard face's tag (0), never bloomed;
 * - over a wall behind the cloud, a share of the cloud (NEBULA_FRONT); a wall in front of it keeps its own colour
 *   exactly; in the open the two composites add to the whole cloud (owner, 2026-12-16: dimmed, not hidden);
 * - a strong cloud is the deep hue and a weak one a faint tint of it, never white, and darkened by the fog each keeps its own;
 * - a far level draws a cloud past the volume;
 * - outside the square round the ball nothing is drawn at all;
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
import { drawNebulaBuffer, newNebulaRig, NEBULA_FRONT_ORDER, NEBULA_LAYER, NEBULA_ORDER, QUAD } from '../nebulaDraw'
import { farOptions } from '../TerrainNebula'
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
function puffMesh(vol, opts, level) {
  const built = buildNebulaPuffs(vol, () => -10, opts)
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', QUAD.getAttribute('position').clone())
  g.setIndex(QUAD.getIndex().clone())
  g.setAttribute('aPuff', new InstancedBufferAttribute(built.puff.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  g.setAttribute('aLook', new InstancedBufferAttribute(built.look.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  g.instanceCount = built.count
  const m = new Mesh(g)
  m.layers.set(NEBULA_LAYER)
  m.frustumCulled = false
  m.userData.nebulaLevel = level
  return { mesh: m, count: built.count }
}
// A shard's opaque box: by default in the middle of the cloud; or a wall far behind it, or a wall between it and the camera.
const BOXES = {
  middle: () => new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial({ color: 0x00ff00 })),
  behind: () => { const m = new Mesh(new BoxGeometry(30, 30, 1), new MeshBasicMaterial({ color: 0x00ff00 })); m.position.set(0, 0, -14); return m },
  // The same wall drawn as a city's faces sorted with see-through ones are: in the transparent pass, after anything
  // at a lower order, writing depth.
  behindSorted: () => {
    const m = new Mesh(new BoxGeometry(30, 30, 1), new MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 1, depthWrite: true }))
    m.position.set(0, 0, -14)
    return m
  },
  before: () => { const m = new Mesh(new BoxGeometry(6, 6, 1), new MeshBasicMaterial({ color: 0x00ff00 })); m.position.set(3, 2, 20); return m },
}
function draw(vol, cam, o = {}) {
  const bufCam = o.bufCam ?? camera
  const inner = puffMesh(vol, undefined, 0)
  const meshes = [inner.mesh]
  let count = inner.count
  if (o.far) { const f = puffMesh(o.far.volume, farOptions(o.far.level), o.far.level); meshes.push(f.mesh); count += f.count }
  const rig = newNebulaRig(R)
  const composite = new Mesh(QUAD)
  composite.renderOrder = NEBULA_ORDER
  composite.frustumCulled = false
  composite.visible = false
  const onBefore = (_r, _s, c, _g, mat) => { mat.uniforms.uOn.value = c === rig.drawnFor ? 1 : 0 }
  composite.onBeforeRender = onBefore
  const front = o.front === false ? null : new Mesh(QUAD)
  if (front) { front.renderOrder = NEBULA_FRONT_ORDER; front.frustumCulled = false; front.visible = false; front.onBeforeRender = onBefore }
  const box = o.box === null ? null : BOXES[o.box ?? 'middle']()
  const group = new Group()
  group.add(composite)
  if (front) group.add(front)
  if (box) group.add(box)
  const scene = new Scene()
  scene.add(group, ...meshes)
  scene.updateMatrixWorld()
  drawNebulaBuffer(rig, renderer, bufCam, 1, meshes.length > 1 ? meshes : meshes[0], composite, count, o.walk ?? 0, front, o.fog ?? null)
  renderer.setRenderTarget(frame)
  renderer.setClearColor(0x000000, 0)
  renderer.clear()
  renderer.render(scene, cam)
  const px = new Float32Array(W * H * 4)
  renderer.readRenderTargetPixels(frame, 0, 0, W, H, px)
  renderer.setRenderTarget(null)
  let peak = 0, lit = 0, red = 0, green = 0, blue = 0, tagged = 0, bloomed = 0, boxPx = 0, boxWrong = 0, boxAdded = 0, cornerDrawn = 0, whitish = 0
  const light = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4
    const r = px[i], gg = px[i + 1], b = px[i + 2], a = px[i + 3]
    const isBox = a > 0.99
    if (isBox) {
      boxPx++
      // The box's own green, and whatever of the cloud was laid over it.
      const added = Math.max(r, Math.abs(gg - 1), b)
      if (added > 1e-6) boxWrong++
      boxAdded += r + b
      light[y * W + x] = -1 - (r + b)
      continue
    }
    const m = Math.max(r, gg, b)
    // Red and blue only, so the light here and over the green box compare.
    light[y * W + x] = r + b
    if (m > peak) peak = m
    if (m > 0.002) {
      lit++; red += r; green += gg; blue += b
      if (a <= 0) tagged++
      if (a >= 0.0005) bloomed++
      // Never toward white: its weakest channel well under its strongest.
      if (m > 0.02 && Math.min(r, gg, b) > 0.75 * m) whitish++
    }
    if ((x < 6 || x >= W - 6) && (y < 6 || y >= H - 6) && (m > 0 || a > 0)) cornerDrawn++
  }
  return { peak, count, lit, red, green, blue, tagged, bloomed, boxPx, boxWrong, boxAdded, cornerDrawn, whitish, shown: composite.visible, frontShown: !!front && front.visible, light: Array.from(light) }
}
const inBall = (c, r, d, rad) => c * c + r * r + d * d <= rad * rad
const redCloud = volume((c, r, d) => (inBall(c, r, d, 5) ? 14 : 8))
const out = {
  red: draw(redCloud, camera),
  blue: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 2 : 8)), camera),
  spark: draw(volume((c, r, d) => (c === 4 && r === 0 && d === 0 ? 0 : 8)), camera),
  portal: draw(redCloud, portal, { bufCam: camera }),
  // A spark on the cursor (the volume's middle), from the usual orbit and from 1.7 cells (zoomed in to it).
  sparkAtCursor: draw(volume((c, r, d) => (c === 0 && r === 0 && d === 0 ? 0 : 8)), camera, { box: null }),
  sparkClose: draw(volume((c, r, d) => (c === 0 && r === 0 && d === 0 ? 0 : 8)), close, { bufCam: close, box: null }),
  // Inside a dense cloud: in VIEW a haze all round; in WALK clear at the eye.
  insideView: draw(volume((c, r, d) => (inBall(c, r, d, 8) ? 2 : 8)), inside, { bufCam: inside, box: null }),
  insideWalk: draw(volume((c, r, d) => (inBall(c, r, d, 8) ? 2 : 8)), inside, { bufCam: inside, walk: 1, box: null }),
  none: draw(volume(() => 8), camera),
  // In front of a wall, behind one, and in the open with and without the front composite.
  open: draw(redCloud, camera, { box: null }),
  openAlone: draw(redCloud, camera, { box: null, front: false }),
  behind: draw(redCloud, camera, { box: 'behind' }),
  behindSorted: draw(redCloud, camera, { box: 'behindSorted' }),
  before: draw(redCloud, camera, { box: 'before' }),
  // Strong and weak, near and darkened by the scene's fog (the cloud is 34 to 44 from the camera).
  strong: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 0 : 8)), camera, { box: null }),
  weak: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 3 : 8)), camera, { box: null }),
  strongFog: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 0 : 8)), camera, { box: null, fog: { near: 10, far: 75 } }),
  weakFog: draw(volume((c, r, d) => (inBall(c, r, d, 5) ? 3 : 8)), camera, { box: null, fog: { near: 10, far: 75 } }),
  // A cloud 20 cells behind the cursor, past the volume: only a far level (2: cells 4 apart) can draw it.
  farOnly: draw(volume(() => 8), camera, { box: null, far: { level: 2, volume: volume((c, r, d) => (inBall(c, r, d + 5, 2) ? 1 : 8)) } }),
  webgl2: renderer.capabilities.isWebGL2,
}
window.__nebula = out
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

type Read = {
  peak: number; count: number; lit: number; red: number; green: number; blue: number; tagged: number; bloomed: number; boxPx: number; boxWrong: number; boxAdded: number
  cornerDrawn: number; whitish: number; shown: boolean; frontShown: boolean; light: number[]
}
type Reads = Record<string, Read> & { webgl2: boolean }

/** How much of its hue the cloud's summed light is on the screen (its weakest channel against its strongest, through sRGB's curve): 1 the pure hue, 0 grey or white. */
const srgb = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const purity = (n: Read): number => 1 - srgb(Math.min(n.red, n.green, n.blue) / Math.max(n.red, n.green, n.blue))
const total = (n: Read): number => n.red + n.green + n.blue

describe.skipIf(!HAVE_CHROMIUM)('the nebulas, drawn and read back', () => {
  it('red high, blue low, a lone spark lit; bloom blind and never a tag; nothing outside the ball; nothing for another camera or no K; dimmed over a wall behind, hidden by one in front; strong deep and weak a tint at any distance; a far level reaches past the volume', async () => {
    const ctx = await browser!.newContext({ viewport: { width: 240, height: 340 } })
    const page = await ctx.newPage()
    await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#000"><script>${script.replace(/<\/script/g, '<\\/script')}</script></body></html>`)
    await page.waitForFunction(() => (window as unknown as { __nebula?: unknown }).__nebula !== undefined, null, { timeout: 60_000 })
    const n = await page.evaluate(() => (window as unknown as { __nebula: Reads }).__nebula)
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

    for (const k of ['red', 'blue', 'spark', 'behind', 'before', 'strong', 'weak', 'strongFog', 'weakFog', 'farOnly'] as const) {
      // Every cloud pixel carries the bloom-blind mark: alpha above 0 (not a face's tag) and under 0.0005 (not bloomed).
      expect(n[k].tagged, k).toBe(0)
      expect(n[k].bloomed, k).toBe(0)
      // The frame's corners are outside the square round the ball: never drawn.
      expect(n[k].cornerDrawn, k).toBe(0)
      expect(n[k].shown, k).toBe(true)
      expect(n[k].frontShown, k).toBe(true)
      // Never toward white.
      expect(n[k].whitish, k).toBe(0)
    }
    for (const k of ['red', 'blue', 'spark'] as const) expect(n[k].boxPx, k).toBeGreaterThan(100)

    // Dimmed, not hidden (owner, 2026-12-16): over a wall behind the cloud, a share of the cloud, NEBULA_FRONT (0.4) of
    // what the open shows at the same pixel; a wall between the cloud and the camera keeps its own colour exactly.
    for (const wall of [n.behind, n.behindSorted]) {
      expect(wall.boxPx).toBeGreaterThan(5000)
      let over = 0, ratio = 0
      for (let i = 0; i < n.open.light.length; i++) {
        const b = wall.light[i], o = n.open.light[i]
        if (b < 0 && o > 0.02) { over++; ratio += (-1 - b) / o }
      }
      expect(over).toBeGreaterThan(1000)
      expect(ratio / over).toBeGreaterThan(0.3)
      expect(ratio / over).toBeLessThan(0.45)
    }
    expect(n.before.boxPx).toBeGreaterThan(500)
    expect(n.before.boxWrong).toBe(0)
    // In the open the two lays add to the whole cloud, as one did before.
    expect(n.open.frontShown).toBe(true)
    expect(n.openAlone.frontShown).toBe(false)
    expect(Math.abs(total(n.open) / total(n.openAlone) - 1)).toBeLessThan(0.01)

    // Strong is the deep hue; weak is faint (owner, 2026-12-18: "they should be faint, in terms of opacity, not
    // saturation"): a clear tint of its hue, far less light; darkened by distance each keeps its own.
    expect(n.strong.blue).toBeGreaterThan(n.strong.red * 5)
    expect(n.weak.blue).toBeGreaterThan(n.weak.red * 2)
    expect(purity(n.strong)).toBeGreaterThan(0.9)
    expect(purity(n.weak)).toBeGreaterThan(0.6)
    expect(total(n.weak)).toBeGreaterThan(0)
    expect(total(n.weak)).toBeLessThan(total(n.strong) * 0.25)
    expect(total(n.strongFog)).toBeLessThan(total(n.strong) * 0.75)
    expect(total(n.weakFog)).toBeLessThan(total(n.weak) * 0.75)
    expect(Math.abs(purity(n.strongFog) - purity(n.strong))).toBeLessThan(0.03)
    expect(Math.abs(purity(n.weakFog) - purity(n.weak))).toBeLessThan(0.05)

    // Past the volume a far level draws the cloud; the volume alone draws nothing there.
    expect(n.farOnly.count).toBeGreaterThan(0)
    expect(n.farOnly.lit).toBeGreaterThan(100)
    expect(n.farOnly.blue).toBeGreaterThan(n.farOnly.red)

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
