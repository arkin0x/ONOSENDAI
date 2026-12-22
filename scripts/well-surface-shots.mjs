/**
 * well-surface-shots.mjs - a gravity well's surface marks (src/scene/wellSurface.ts): the pictures, and the
 * measurements that they are what they must be. It draws the core alone, by the app's own mesh and shader, on the
 * page scripts/well-surface/harness.html. LOCAL: no app, no key, no socket, every other host blocked.
 *
 * Usage: start the dev server, then
 *   node scripts/well-surface-shots.mjs [http://127.0.0.1:5173/] [out dir] [part ...]
 * Parts (all when none is named): strips, sizes, ways, beside, speed, far, finite, cost, film. LOOKS=today,inlays picks the looks.
 * The first argument may be the page itself (a file: address of a bundled copy).
 */
import { chromium } from 'playwright'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-surface-shots', ...PARTS] = process.argv
const part = (p) => PARTS.length === 0 || PARTS.includes(p)
const LOOKS = (process.env.LOOKS ?? 'today,arcs,inlays,brushed').split(',')
const PICK = process.env.PICK ?? 'inlays'
mkdirSync(OUT, { recursive: true })
const W = 390, H = 844
// The app's own field of view on a portrait screen (lib/tv/broadcast.ts portraitFov of scene/camera.ts FOV 55).
const FOV = (Math.atan(Math.tan((55 * Math.PI) / 360) / (W / H)) * 360) / Math.PI
const WALK = 9.5 // gibsons a second (lib/fluidWalk.ts FLUID_WALK_SPEED)
// The WALK camera's height over a core you stand on, gibsons, as the app has it (scripts/well-surface-walk-shots.mjs reads 0.875).
const EYE = Number(process.env.EYE ?? 0.875)
let failed = 0
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

/** The browser's drawing process (its child of type gpu-process): where software drawing spends its time. 0 if not found. */
function drawingProcess() {
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue
    try {
      if (!readFileSync(`/proc/${d}/cmdline`, 'utf8').includes('--type=gpu-process')) continue
      let p = Number(d)
      for (let k = 0; k < 6 && p > 1; k++) { p = Number(readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' ')[1]); if (p === process.pid) return Number(d) }
    } catch { /* gone */ }
  }
  return 0
}
/** Processor time a process has used so far, all threads, ms (ticks of a hundredth of a second). */
function processorMs(pid) {
  const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')
  return (Number(f[11]) + Number(f[12])) * 10
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] })
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:|file:)/.test(u.toString()), (r) => r.abort())
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { console.log('page error', e.message); failed++ })
  page.on('console', (m) => { if (m.type() === 'error' || /shader|GLSL/i.test(m.text())) { console.log('console', m.text().slice(0, 1500)); if (/shader|GLSL/i.test(m.text())) failed++ } })
  await page.goto(/\.html$/.test(URL) ? URL : `${URL.replace(/\/?$/, '/')}scripts/well-surface/harness.html`, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.well, null, { timeout: 120000 })

  /** Several pictures side by side in one file: each drawn W by H, then set on one wide sheet. */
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
  const walk = (look, rc, more = {}) => ({ look, rc, eye: EYE, down: 10, fov: FOV, ...more })

  if (part('strips')) for (const look of LOOKS) {
    // Walking on a core of 32: five frames a tenth of a second apart.
    await sheet(`${look}-walk-r32`, [0, 1, 2, 3, 4].map((i) => walk(look, 32, { walked: 40 + i * WALK * 0.1 })))
    // Looking at your feet, then ahead, then to the side, on the same spot.
    await sheet(`${look}-look-r32`, [walk(look, 32, { walked: 40, down: 55 }), walk(look, 32, { walked: 40, down: 25 }), walk(look, 32, { walked: 40, down: 0, turn: 70 })])
    // From ten and from sixty gibsons off, looking at it.
    await sheet(`${look}-off-10-60`, [walk(look, 32, { eye: 10, down: 60 }), walk(look, 32, { eye: 60, down: 90, fov: 55 })])
    // A core of two gibsons: standing on it, and from six gibsons off.
    await sheet(`${look}-r2`, [walk(look, 2, { down: 35 }), walk(look, 2, { eye: 6, down: 90, fov: 55 })])
  }

  if (part('beside')) {
    // The pick as first built beside the lighter one that ships: the same marks in the same places (the roses are set
    // elsewhere: their place no longer comes from a hash). Walking, looking down at the feet, and from above.
    for (const [name, more] of [['walk', { walked: 6 }], ['feet', { walked: 6, down: 60 }], ['above', { walked: 6, eye: 5, down: 90 }]]) {
      await sheet(`first-beside-lighter-${name}-r32`, [walk('inlays-first', 32, more), walk('inlays', 32, more)])
    }
    // How far apart the two pictures are, away from any rose: the share of pixels that differ by more than a twentieth.
    const apart = await page.evaluate(({ a, b }) => {
      window.well.size(390, 844, 1)
      window.well.draw(a); const x = window.well.pixels().data.slice()
      window.well.draw(b); const y = window.well.pixels().data
      let n = 0
      for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) > 13 || Math.abs(x[i + 1] - y[i + 1]) > 13 || Math.abs(x[i + 2] - y[i + 2]) > 13) n++
      return n / (x.length / 4)
    }, { a: walk('inlays-first', 32, { walked: 6, down: 60 }), b: walk('inlays', 32, { walked: 6, down: 60 }) })
    console.log(`first beside lighter, at the feet: ${(apart * 100).toFixed(2)}% of pixels differ by more than a twentieth`)
  }

  if (part('sizes')) {
    // The same walk on cores of 1, 4, 32 and 128 gibsons, and in VIEW's third person (the eye six gibsons up and back).
    for (const look of ['today', PICK]) await sheet(`${look}-sizes-1-2-4-32-128`, [1, 2, 4, 32, 128].map((rc) => walk(look, rc, { walked: 3, down: rc < 4 ? 50 : rc < 32 ? 25 : 10 })))
    await sheet(`${PICK}-third-person-r32`, [walk(PICK, 32, { eye: 6, down: 40, fov: 55 }), walk(PICK, 4, { eye: 6, down: 60, fov: 55 })])
    // Today's 40 by 20 mesh against the new one, at the horizon of a 32 and a 128: the outline.
    await sheet(`mesh-horizon-r32-r128`, [walk('none', 32, { mesh: 'old', down: 12 }), walk('none', 32, { down: 12 }), walk('none', 128, { mesh: 'old', down: 8 }), walk('none', 128, { down: 8 })])
  }

  if (part('ways')) {
    // Every way out of the ball: the six faces of the lattice's cube, the middles of its edges, its corners; from 9 gibsons up, straight down, marks only and as drawn.
    const ways = []
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) ways.push([x, y, z])
    for (const rc of [4, 32, 128]) {
      await sheet(`${PICK}-every-way-marks-r${rc}`, ways.map((from) => ({ look: `${PICK}:mask`, rc, eye: 9, down: 90, fov: 70, from, toward: [0.3, 0.5, 0.81] })), { w: 260, h: 260, cols: 9 })
    }
    await sheet(`${PICK}-every-way-r32`, ways.map((from) => ({ look: PICK, rc: 32, eye: 9, down: 90, fov: 70, from, toward: [0.3, 0.5, 0.81] })), { w: 260, h: 260, cols: 9 })
  }

  if (part('speed')) {
    // A mark is fixed to the ball: walk `s` gibsons and it is still at the same place of the ball, so it has fallen
    // exactly `s` gibsons behind you. Measured on the drawn picture, straight down from 4 gibsons, marks only.
    for (const rc of [4, 32, 128]) for (const unit of [1, 0.125]) for (const s of [0.5, 1, 1.5]) {
      const r = await page.evaluate(({ rc, unit, s, look }) => {
        const shot = { look: `${look}:mask`, rc, eye: 4, down: 90, fov: 70, unit, centre: [3 * unit, -7 * unit, 11 * unit], detail: 1, walked: 20 }
        window.well.size(600, 600, 1)
        const blobs = (sh) => {
          window.well.draw(sh)
          const { w, h, data } = window.well.pixels()
          const seen = new Uint8Array(w * h); const out = []
          for (let i = 0; i < w * h; i++) {
            if (seen[i] || data[i * 4] < 50) continue
            let n = 0, sx = 0, sy = 0; const todo = [i]; seen[i] = 1
            while (todo.length) { const k = todo.pop(); const x = k % w, y = (k - x) / w; const v = data[k * 4]; n += v; sx += x * v; sy += y * v
              for (const j of [k - 1, k + 1, k - w, k + w]) if (j >= 0 && j < w * h && !seen[j] && data[j * 4] >= 50 && Math.abs((j % w) - x) <= 1) { seen[j] = 1; todo.push(j) } }
            const x = sx / n + 0.5, y = h - (sy / n + 0.5)
            out.push({ x, y, n, way: window.well.onBall(x, y) })
          }
          return out
        }
        const perGibson = 300 / Math.tan((70 * Math.PI) / 360) / 4
        // The inlays near the middle of the picture, which are still in it after the walk.
        const a = blobs(shot).filter((b) => b.way && b.n > 2500 && b.n < 400000 && Math.hypot(b.x - 300, b.y - 300) < 130)
        const b = blobs({ ...shot, walked: 20 + s }).filter((m) => m.way)
        let worst = 0, slid = 0
        for (const m of a) {
          let best = Infinity, by = 0
          for (const o of b) { const d = Math.hypot(o.way[0] - m.way[0], o.way[1] - m.way[1], o.way[2] - m.way[2]) * rc; if (d < best) { best = d; by = o.y - m.y } }
          worst = Math.max(worst, best)
          slid += by / perGibson / a.length
        }
        return { marks: a.length, worst, slid }
      }, { rc, unit, s, look: PICK })
      check(r.marks >= 3 && r.worst < 0.01, `core ${rc}, ${1 / unit} gibsons to a drawing unit, walked ${s}: ${r.marks} marks, each still within ${r.worst.toFixed(4)} gibsons of its place on the ball (down the picture by ${r.slid.toFixed(3)} gibsons as seen flat from 4 up)`)
    }
  }

  if (part('far')) {
    // Where a core far off changes to a coarser mesh (scene/wellCore.ts coreQuadsSeen): the same view with the one mesh and
    // with the other, and how far apart the two pictures are. Beside it, the same mesh with the whole ball a tenth and a
    // half of a pixel further along, as any turn of your head moves it. A phone's screen (three drawn pixels to one) and a
    // desk's, by their middle pixel: drawn as a square round the ball. DEEP tries other limits.
    const base = await page.evaluate((look) => { window.well.size(64, 64, 1); window.well.draw({ look: `${look}:mask`, rc: 1, eye: 500, down: 90, fov: 20 }); return window.well.pixels().data[0] }, PICK)
    for (const deep of (process.env.DEEP ?? '').split(',').map((v) => (v ? Number(v) : undefined))) for (const [screen, high, fov] of [['phone', 2532, FOV], ['desk', 900, 55]]) for (const rc of [4, 8, 16, 32]) {
      const focal = high / 2 / Math.tan((fov * Math.PI) / 360)
      const list = await page.evaluate(({ rc, focal, deep }) => window.well.changes(rc, focal, deep), { rc, focal, deep })
      for (const { off, px, from, to } of list) for (const over of ['a face', 'a corner']) {
        const side = Math.ceil(px * 1.2) * 2
        const shot = { look: PICK, rc, eye: off, down: 90, fov: (Math.atan(side / 2 / focal) * 360) / Math.PI, ...(over === 'a face' ? { walked: 5 } : { from: [1, 1, 1], toward: [1, -1, 0] }) }
        const r = await page.evaluate(({ shot, side, from, to, focal, base }) => {
          window.well.size(side, side, 1)
          const take = (s) => { window.well.draw(s); return window.well.pixels().data.slice() }
          const apart = (x, y) => {
            let most = 0, n = 0, sum = 0, on = 0
            for (let i = 0; i < x.length; i += 4) { const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])); if (d > most) most = d; if (d > 13) n++; sum += d; if (x[i] > base + 4) on++ }
            return { most, n, mean: sum / Math.max(1, on) }
          }
          const a = take({ ...shot, quads: from })
          let marks = 0
          const m = take({ ...shot, look: `${shot.look}:mask`, quads: from })
          // On the ball alone, short of its rim: beside it are the page's own stars.
          for (let i = 0; i < m.length; i += 4) if (Math.hypot((i / 4) % side - side / 2, Math.floor(i / 4 / side) - side / 2) < side / 2.4 - 2) marks = Math.max(marks, m[i] - base)
          const moved = (px) => apart(a, take({ ...shot, down: 90 - (Math.atan(px / focal) * 180) / Math.PI, quads: from }))
          return { mesh: apart(a, take({ ...shot, quads: to })), tenth: moved(0.1), half: moved(0.5), marks }
        }, { shot, side, from, to, focal, base })
        const say = (o) => `${o.n} pixels by over a twentieth, ${o.mean.toFixed(2)} of 255 on the ball's average pixel`
        check(r.mesh.mean < Math.max(r.tenth.mean, r.half.mean / 4) && r.marks <= 0, `${deep ?? 'as set'}: ${screen}, core ${rc}, ${off.toFixed(0)} gibsons off over ${over}, ${px.toFixed(0)} pixels from middle to rim: ${from} to ${to} quads a side: ${say(r.mesh)}; moved a tenth of a pixel: ${say(r.tenth)}; half a pixel: ${say(r.half)}; marks ${r.marks}`)
        // Before and after, for a core of 32 on a phone as it goes away.
        if (!deep && screen === 'phone' && rc === 32 && over === 'a face') await sheet(`far-r32-${from}-to-${to}-quads`, [{ ...shot, quads: from }, { ...shot, quads: to }], { w: side, h: side })
      }
    }
  }

  if (part('finite')) {
    // Every pixel a number: drawn into a float picture and read back, from on the surface out to far off, every size.
    const shots = []
    for (const look of [PICK, 'none']) for (const rc of [1, 2, 4, 32, 128]) {
      for (const eye of [0.0005, 0.02, 0.3, 1.6, 10, 60, 600]) for (const down of [-30, 0, 20, 90]) shots.push({ look, rc, eye, down, fov: FOV, walked: 5, detail: 1 })
      for (const from of [[1, 0, 0], [0, -1, 0], [0, 0, 1], [1, 1, 0], [1, 1, 1], [-1, 1, -1], [1e-9, 1, 0]]) shots.push({ look, rc, eye: 1.6, down: 30, from, toward: [0.2, 0.3, 0.9], fov: FOV, detail: 1 })
    }
    const bad = await page.evaluate((shots) => { window.well.size(195, 422, 1); return shots.map((s) => window.well.notNumbers(s)).reduce((a, b) => a + b, 0) }, shots)
    check(bad === 0, `${shots.length} views in a float picture: ${bad} pixels that are not a number or out of 0..1`)
    check((await page.evaluate(() => window.well.problems())).length === 0, 'every shader compiled')
  }

  if (part('cost')) {
    // What a frame costs with the ball over the lower half of a phone's screen at three drawn pixels to one. Drawn in
    // software here, on a busy server: the clock on the wall is the least of many short turns, and beside it the
    // processor time the drawing process itself used (all its threads), which other work on the server does not move.
    // The share of today's is what counts.
    const looks = [...new Set(['today', 'none', ...LOOKS.filter((l) => l !== 'today')])]
    const shot = walk('today', 32, { walked: 40, down: 25 })
    await page.evaluate(() => window.well.size(390, 844, 3))
    const drawer = drawingProcess()
    const wall = {}, used = {}
    const ROUNDS = 24, EACH = 3
    for (const look of looks) if (look !== 'none-old-mesh') await page.evaluate(({ shot, look }) => window.well.cost({ ...shot, look }, 1), { shot, look })
    for (let round = 0; round < ROUNDS; round++) for (const look of looks) {
      const before = drawer ? processorMs(drawer) : 0
      // "none-old-mesh": the new shader with no marks on today's mesh, which tells the mesh's share from the shader's.
      const t = await page.evaluate(({ shot, look, n }) => window.well.cost(look === 'none-old-mesh' ? { ...shot, look: 'none', mesh: 'old' } : { ...shot, look }, n), { shot, look, n: EACH })
      used[look] = (used[look] ?? 0) + (drawer ? processorMs(drawer) - before : 0) / (ROUNDS * (EACH + 1))
      wall[look] = Math.min(wall[look] ?? Infinity, t)
    }
    const round1 = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(1)])))
    console.log('frame cost, 1170 x 2532, ms on the wall (least):', round1(wall))
    console.log('frame cost, 1170 x 2532, ms of processor (mean):', round1(used))
    for (const k of looks) if (k !== 'today') console.log(`  ${k}: ${(wall[k] / wall.today).toFixed(2)} x today on the wall, ${drawer ? (used[k] / used.today).toFixed(2) : '?'} x today by processor`)
    if (wall['no-tests'] && wall.between) {
      // A chip that skips what a branch rules out: every pixel pays `between`, and those in reach of a mark the rest.
      const [ball, reach] = await page.evaluate(({ shot }) => {
        window.well.draw({ ...shot, look: 'reach:mask' })
        const { data } = window.well.pixels()
        let ball = 0, reach = 0
        for (let i = 0; i < data.length; i += 4) { if (data[i] > 50) ball++; if (data[i] > 240) reach++ }
        return [ball, reach]
      }, { shot })
      const share = reach / Math.max(1, ball)
      const skipping = (o) => (o.between + share * (o['no-tests'] - o.between)) / o.today
      console.log(`  pixels of the ball in reach of a mark: ${(share * 100).toFixed(1)}% of ${ball}`)
      console.log(`  a chip that skips, worked out from the parts: ${skipping(wall).toFixed(2)} x today on the wall, ${drawer ? skipping(used).toFixed(2) : '?'} x today by processor`)
    }
  }

  if (part('film')) {
    // Eight seconds of walking on a core of 32, today beside the pick: frames for ffmpeg (30 a second).
    mkdirSync(`${OUT}/film`, { recursive: true })
    const FPS = 30, N = FPS * 8
    for (let i = 0; i < N; i++) {
      const t = i / FPS
      // A slow look round as you go: ahead, down at your feet, a little to the side.
      const down = 12 + 16 * Math.sin(t * 0.9) ** 2
      const turn = 18 * Math.sin(t * 0.55)
      const url = await page.evaluate(({ shots, w, h }) => {
        window.well.size(w, h, 1)
        const c = window.__film ?? (window.__film = Object.assign(document.createElement('canvas'), { width: w * 2 + 4, height: h }))
        const g = c.getContext('2d'); g.fillStyle = '#3a3f4a'; g.fillRect(0, 0, c.width, c.height)
        shots.forEach((s, k) => { window.well.draw(s); g.drawImage(document.querySelector('canvas'), k * (w + 4), 0) })
        return c.toDataURL('image/png')
      }, { shots: ['today', PICK].map((look) => walk(look, 32, { walked: 30 + t * WALK, down, turn })), w: W, h: H })
      writeFileSync(`${OUT}/film/${String(i).padStart(4, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'))
    }
    console.log('drew', N, 'film frames')
  }
} finally { await browser.close() }
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
