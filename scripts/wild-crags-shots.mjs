/**
 * wild-crags-shots.mjs - a wild gravity well's cracked surface (src/scene/wellCrags.ts): the pictures, and the checks
 * that only a real drawing can make (the shader compiles, the same well draws the same twice, two wells differ, every
 * pixel is a number). It draws the core alone, by the app's own mesh and shader, on scripts/well-surface/harness.html.
 * LOCAL: no app, no key, no socket, every other host blocked.
 *
 * Usage: start the dev server, then
 *   node scripts/wild-crags-shots.mjs [http://127.0.0.1:5173/] [out dir] [part ...]
 * Parts (all when none is named): near, far, beside, pattern, checks, cost.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'wild-crags-shots', ...PARTS] = process.argv
const part = (p) => PARTS.length === 0 || PARTS.includes(p)
mkdirSync(OUT, { recursive: true })
const W = 412, H = 915
const FOV = (Math.atan(Math.tan((55 * Math.PI) / 360) / (W / H)) * 360) / Math.PI
const EYE = 0.875
const A = 'wild:12:3,7,-2:xy', B = 'wild:12:-9,4,11:yz', C = 'wild:14:1,-6,2:xz'
let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { console.log('page error', e.message); failed++ })
  page.on('console', (m) => { if (m.type() === 'error' || /shader|GLSL/i.test(m.text())) { console.log('console', m.text().slice(0, 3000)); if (/shader|GLSL/i.test(m.text())) failed++ } })
  await page.goto(`${URL.replace(/\/?$/, '/')}scripts/well-surface/harness.html`, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.well, null, { timeout: 40000 })

  const sheet = async (name, shots, { w = W, h = H, cols = shots.length, dpr = 1 } = {}) => {
    const url = await page.evaluate(({ shots, w, h, cols, dpr }) => {
      window.well.size(w, h, dpr)
      const rows = Math.ceil(shots.length / cols)
      const c = document.createElement('canvas'); c.width = cols * w * dpr + (cols - 1) * 4; c.height = rows * h * dpr + (rows - 1) * 4
      const g = c.getContext('2d'); g.fillStyle = '#3a3f4a'; g.fillRect(0, 0, c.width, c.height)
      shots.forEach((s, i) => { window.well.draw(s); g.drawImage(document.querySelector('canvas'), (i % cols) * (w * dpr + 4), Math.floor(i / cols) * (h * dpr + 4)) })
      return c.toDataURL('image/png')
    }, { shots, w, h, cols, dpr })
    writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'))
    console.log('drew', `${name}.png`)
  }
  const wild = (well, rc, more = {}) => ({ look: 'crags', well, rc, eye: EYE, down: 10, fov: FOV, walked: 12, ...more })
  const placed = (rc, more = {}) => ({ look: 'inlays', rc, eye: EYE, down: 10, fov: FOV, walked: 12, ...more })
  // The whole ball in view, about `share` of the picture's width across.
  const whole = (rc, share = 0.8) => ({ eye: rc / Math.sin(Math.atan(share * Math.tan((55 * Math.PI) / 360) * (W / H) * 1.9)) - rc, down: 90, fov: FOV })

  if (part('near')) {
    // Standing on a wild core of 32 gibsons: ahead and at the feet, two wells.
    for (const [tag, well] of [['a', A], ['b', B]]) {
      await sheet(`near-standing-${tag}`, [wild(well, 32)], { dpr: 2 })
      await sheet(`near-feet-${tag}`, [wild(well, 32, { down: 50 })], { dpr: 2 })
      await sheet(`near-up-6-${tag}`, [wild(well, 32, { eye: 6, down: 45 })], { dpr: 2 })
      await sheet(`near-up-20-${tag}`, [wild(well, 32, { eye: 20, down: 60 })], { dpr: 2 })
    }
    // Leaving a core of 32: the finer crags give way to the rifts.
    await sheet('near-leaving-12-22-30-38-50', [12, 22, 30, 38, 50].map((eye) => wild(A, 32, { eye, down: 75 })), { cols: 5 })
    await sheet('near-giant-standing', [wild(C, 256, { walked: 40 })], { dpr: 2 })
    await sheet('near-giant-up-12', [wild(C, 256, { walked: 40, eye: 12, down: 40 })], { dpr: 2 })
  }
  if (part('far')) {
    // The whole ball: a small well, a large one and a giant, two wells of each, and smaller still.
    for (const rc of [8, 32, 256]) for (const [tag, well] of [['a', A], ['b', B]]) await sheet(`far-whole-r${rc}-${tag}`, [wild(well, rc, whole(rc))], { dpr: 2 })
    await sheet('far-smaller-r32', [0.8, 0.4, 0.2, 0.1].map((share) => wild(A, 32, whole(32, share))), { cols: 4 })
    await sheet('far-sizes-4-8-16-64-128', [4, 8, 16, 64, 128].map((rc) => wild(C, rc, whole(rc, 0.9))), { cols: 5 })
  }
  if (part('beside')) {
    // A wild well and a placed one, the same size from the same place.
    await sheet('beside-standing-wild-placed', [wild(A, 32), placed(32)], { dpr: 2 })
    await sheet('beside-up-6-wild-placed', [wild(A, 32, { eye: 6, down: 45 }), placed(32, { eye: 6, down: 45 })], { dpr: 2 })
    await sheet('beside-whole-wild-placed', [wild(A, 32, whole(32)), placed(32, whole(32))], { dpr: 2 })
  }
  if (part('pattern')) {
    // The marks alone, white on black: every way out of the ball (the cube's faces, edges and corners), and from above.
    const ways = []
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) ways.push([x, y, z])
    await sheet('pattern-every-way-r32', ways.map((from) => ({ look: 'crags:mask', well: A, rc: 32, eye: 60, down: 90, fov: 60, from, toward: [0.3, 0.5, 0.81], detail: 1 })), { w: 300, h: 300, cols: 9 })
    await sheet('pattern-close-r32', [A, B].flatMap((well) => [12, 30].map((eye) => ({ look: 'crags:mask', well, rc: 32, eye, down: 90, fov: 70, detail: 1 }))), { w: 700, h: 700, cols: 2 })
  }
  if (part('checks')) {
    check((await page.evaluate(() => window.well.problems())).length === 0, 'the shader compiled')
    const r = await page.evaluate(({ a, b }) => {
      window.well.size(206, 458, 1)
      const grab = (s) => { window.well.draw(s); return window.well.pixels().data.slice() }
      const apart = (x, y) => { let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) > 13 || Math.abs(x[i + 1] - y[i + 1]) > 13 || Math.abs(x[i + 2] - y[i + 2]) > 13) n++; return n / (x.length / 4) }
      const a1 = grab(a), b1 = grab(b), a2 = grab(a)
      // Ember: pixels far redder than blue.
      let warm = 0; for (let i = 0; i < a1.length; i += 4) if (a1[i] - a1[i + 2] > 40) warm++
      return { same: apart(a1, a2), differ: apart(a1, b1), warm: warm / (a1.length / 4) }
    }, { a: wild(A, 32, whole(32)), b: wild(B, 32, whole(32)) })
    check(r.same === 0, 'the same well draws the same twice')
    check(r.differ > 0.003, `two wells differ (${(r.differ * 100).toFixed(2)}% of pixels by more than a twentieth)`)
    check(r.warm > 0.001, `its glow is ember, not cyan (${(r.warm * 100).toFixed(2)}% of pixels warm)`)
    const shots = []
    for (const rc of [4, 8, 16, 32, 64, 128, 256]) for (const well of [A, B, C]) for (const v of [{}, { down: 55 }, { eye: 6, down: 45 }, whole(rc), whole(rc, 0.15), { eye: 0.05, down: 80 }, { eye: 26, down: 70 }, { eye: 34, down: 90 }]) shots.push(wild(well, rc, v))
    const bad = await page.evaluate((shots) => { window.well.size(103, 229, 1); return shots.map((s) => window.well.notNumbers(s)).reduce((a, b) => a + b, 0) }, shots)
    check(bad === 0, `every pixel a number from 0 to 1, ${shots.length} views (${bad} are not)`)
  }
  if (part('cost')) {
    for (const [name, v] of [['standing', {}], ['at the feet', { down: 55 }], ['six up', { eye: 6, down: 45 }]]) {
      const ms = await page.evaluate(({ a, b }) => { window.well.size(412, 915, 1); const one = () => [window.well.cost(a, 8), window.well.cost(b, 8)]; one(); return one() }, { a: wild(A, 32, v), b: placed(32, v) })
      console.log(`cost, ${name}, core of 32 (software drawing): wild ${ms[0].toFixed(1)} ms, placed ${ms[1].toFixed(1)} ms a frame`)
    }
  }
} finally { await browser.close() }
if (failed) { console.log(`${failed} FAILED`); process.exit(1) }
console.log('all ok')
