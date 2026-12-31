/**
 * sprite-bodies-shots.mjs: every kind of sprite drawn with its designed body (scene/sprites/bodyDesigns.ts) by the
 * page's own renderer, in a line-up in front of the camera, a few close up, and a crowd of 48 timed with bodies on and
 * off. The sprites are made here and handed to the scene through its development hook (window.__sprites.source); none
 * is signed or sent. LOCAL, a throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 *   node scripts/sprite-bodies-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'sprite-bodies', TAG = process.argv[4] ?? 'bodies'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  const shaderErrors = []
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  page.on('console', (m) => { const t = m.text(); if (/Shader Error|WebGLProgram|ERROR: 0:/.test(t)) { shaderErrors.push(t.slice(0, 600)); } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (n) => { await page.screenshot({ path: `${OUT}/${TAG}-${n}-${s}.png` }); console.log(s, n) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)

  // The scene's own sprites, made here: `P.set(list)` with each { kind, ahead, px, py, sizePx } in front of the camera.
  await page.evaluate(async () => {
    await import('/src/scene/Sprites.tsx')
    const { KINDS } = await import('/src/lib/sprites/kinds.ts')
    const P = window.__bodies = { list: [], kinds: KINDS.map((k) => k.id) }
    const famOf = (id) => Object.keys(KINDS.find((k) => k.id === id).in)[0]
    const bytes = (seed, n) => { const out = new Uint8Array(n); let x = seed * 2654435761 >>> 0; for (let i = 0; i < n; i++) { x = (Math.imul(x ^ (x >>> 15), 2246822507) + 0x9e3779b9) >>> 0; out[i] = x >>> 24 } return out }
    const A = { x: 0, y: 1, z: 2 }
    const frame = { state: 'glide', block: 1, count: 0, sprites: [], centre: new Float64Array(0), units: new Float64Array(0), rho: new Float32Array(0) }
    P.set = (list) => {
      const st = window.__store.getState(), axes = st.axes()
      const outAxis = A[axes.out.axis]
      P.list = list.map((o, i) => {
        const f = famOf(o.kind), seed = o.seed ?? i + 1
        const side = o.side ?? (f === 'nebula' ? (i % 2 ? 'red' : 'blue') : f === 'core' ? 'blue' : 'pale')
        const hardness = f === 'nebula' ? 6 : f === 'core' ? 8 : 2
        const digest = bytes(seed * 97 + o.kind.length, 32)
        return { ...o, sprite: { id: `body-${o.kind}-${seed}`, idBytes: bytes(seed + 5, 33), lights: 5 + (seed % 17), reachQ: 200, boidSeed: digest.slice(20, 24), side, hardness, hue: digest[19], kindId: o.kind, family: f === 'traveller' ? 'drifter' : f, digest, axis: o.kind === 'tessel' ? outAxis : undefined } }
      })
      frame.sprites = P.list.map((o) => o.sprite)
      frame.centre = new Float64Array(P.list.length * 3); frame.units = new Float64Array(P.list.length * 3); frame.rho = new Float32Array(P.list.length)
      const c = window.__camera, h = innerHeight; c.updateMatrixWorld()
      const m = c.matrixWorld.elements, fpx = (h / 2) * c.projectionMatrix.elements[5]
      P.world = P.list.map((o) => { const x = (o.px / fpx) * o.ahead, y = (-o.py / fpx) * o.ahead; return [0, 1, 2].map((k) => m[12 + k] + m[k] * x + m[4 + k] * y - m[8 + k] * o.ahead) })
      P.size = P.list.map((o) => (o.sizePx / fpx) * o.ahead)
      P.t0 = performance.now()
    }
    window.__sprites.source = () => {
      const mesh = window.__scene.getObjectByName('sprite-lights')
      frame.count = mesh ? P.list.length : 0
      if (!frame.count) return frame
      const st = window.__store.getState(), axes = st.axes(), cell = 2 ** st.scaleExp
      mesh.updateWorldMatrix(true, false)
      const inv = mesh.matrixWorld.clone().invert().elements
      const t = (performance.now() - P.t0) / 1000
      P.list.forEach((o, i) => {
        // Each drifts a little along the view's right, so a heading shows.
        const w = P.world[i].map((v, k) => v + (o.drift ?? 0) * Math.sin(t * 0.4 + i) * (k === 0 ? 1 : 0))
        const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
        ;[axes.right, axes.up, axes.out].forEach((a, j) => { frame.centre[i * 3 + A[a.axis]] = (l[j] * a.dir + 0.5) * cell; frame.units[i * 3 + A[a.axis]] = (w[j] * a.dir * cell + 5000) * 65536 })
        frame.rho[i] = P.size[i] * cell
      })
      return frame
    }
  })
  const stats = async () => page.evaluate(() => { const st = window.__sprites?.stats; return st ? { count: st.count, sprites: st.sprites, lights: st.lights, bodies: st.bodies } : null })

  // The line-up: every kind, three rows of six, about 34 px of body radius on the phone.
  const wide = size.w > 800
  const kinds = await page.evaluate(() => window.__bodies.kinds)
  const cols = 6, rows = Math.ceil(kinds.length / cols)
  const gx = (wide ? 900 : 380) / cols, gy = (wide ? 640 : 560) / rows
  await page.evaluate(([kinds, cols, rows, gx, gy, r]) => window.__bodies.set(kinds.map((kind, i) => ({ kind, ahead: 30, px: (i % cols - (cols - 1) / 2) * gx, py: (Math.floor(i / cols) - (rows - 1) / 2) * gy, sizePx: r, drift: 0.3 }))), [kinds, cols, rows, gx, gy, wide ? 38 : 22])
  await page.waitForTimeout(5000)
  const cast = await stats()
  console.log(s, 'cast stats', JSON.stringify(cast))
  if (!cast || cast.bodies < kinds.length - 1) { wrong++; console.log(s, `WRONG: ${cast?.bodies} bodies drawn of ${kinds.length - 1} designed kinds`) }
  await shot('cast')

  // The line-up for a person to judge: the 17 designed kinds alone, the HUD hidden, each named, each about the same size
  // on screen (a larger kind drawn from further off), clear of the middle where your own cube stands.
  const designed = await page.evaluate(async () => {
    const { KINDS } = await import('/src/lib/sprites/kinds.ts')
    const { BODIES } = await import('/src/scene/sprites/bodies.ts')
    const { BODY_DESIGNS } = await import('/src/scene/sprites/bodyDesigns.ts')
    return KINDS.filter((k) => BODIES[k.body]?.design).map((k) => ({ kind: k.id, name: k.name, size: BODY_DESIGNS[BODIES[k.body].design].size }))
  })
  {
    // Rows above and below the middle, where your own cube stands.
    const lc = wide ? 6 : 4, lx = (wide ? 1160 : 392) / lc
    const rowsY = wide ? [-330, -170, 210] : [-390, -250, -115, 175, 325]
    const items = designed.map((d, i) => ({ kind: d.kind, name: d.name, ahead: 30, px: (i % lc - (lc - 1) / 2) * lx, py: rowsY[Math.floor(i / lc)], sizePx: (wide ? 46 : 26) / Math.max(1, d.size * 0.7), drift: 0 }))
    await page.evaluate((items) => window.__bodies.set(items), items)
    await page.evaluate(() => { const cs = [...document.querySelectorAll('canvas')].sort((x, y) => y.width * y.height - x.width * x.height); if (cs[0]) cs[0].dataset.lineup = '1' })
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas[data-lineup] { visibility: visible !important; } .lineup-name { visibility: visible !important; position: fixed; transform: translate(-50%, 0); font: 11px/1.2 ui-monospace, monospace; letter-spacing: 0.08em; color: #dff3ff; text-shadow: 0 0 4px #000; white-space: nowrap; pointer-events: none; z-index: 99999; }' })
    await page.evaluate(([items, off]) => { for (const o of items) { const d = document.createElement('div'); d.className = 'lineup-name'; d.textContent = o.name; d.style.left = `${innerWidth / 2 + o.px}px`; d.style.top = `${innerHeight / 2 + o.py + off}px`; document.body.appendChild(d) } }, [items, wide ? 62 : 46])
    await page.waitForTimeout(5000)
    await shot('lineup')
    await page.evaluate(() => { document.querySelectorAll('.lineup-name').forEach((d) => d.remove()) })
    await page.addStyleTag({ content: 'body * { visibility: visible !important; }' })
  }

  // The CODEX's still of each kind (hud/bodySnapshot.ts), saved as it would be shown.
  if (!wide) {
    const stills = await page.evaluate(async () => {
      const { bodySnapshot } = await import('/src/hud/bodySnapshot.ts')
      return window.__bodies.list.map((o) => [o.kind, bodySnapshot(o.sprite)])
    })
    let made = 0
    for (const [kind, url] of stills) { if (!url) continue; writeFileSync(`${OUT}/${TAG}-still-${kind}.png`, Buffer.from(url.split(',')[1], 'base64')); made++ }
    console.log(s, 'stills', made)
    if (made < kinds.length - 1) { wrong++; console.log(s, `WRONG: ${made} stills of ${kinds.length - 1}`) }
  }

  // Close up, one at a time.
  for (const kind of ['wire-jelly', 'shard-school', 'lattice', 'ray', 'seraph', 'lamp-grid', 'lifeship', 'tessel', 'knot', 'corona']) {
    await page.evaluate(([kind, wide]) => window.__bodies.set([{ kind, ahead: 20, px: 0, py: wide ? -170 : -250, sizePx: wide ? 110 : 80, seed: 3, drift: 0.2 }]), [kind, wide])
    await page.waitForTimeout(2500)
    await shot(`hero-${kind}`)
  }

  // A body passing in front of bright lights: what is behind it keeps its bloom (no dark hole where its lines cross).
  await page.evaluate((wide) => window.__bodies.set([
    { kind: 'lights', ahead: 34, px: 0, py: wide ? -170 : -250, sizePx: wide ? 150 : 110, seed: 5, drift: 0 },
    // Its lines across the bright ring of your own place in the middle too, at both sizes.
    { kind: 'wire-jelly', ahead: 16, px: wide ? 30 : 20, py: wide ? -170 : -70, sizePx: wide ? 120 : 90, seed: 3, drift: 0 },
  ]), wide)
  await page.waitForTimeout(2500)
  await shot('in-front')

  // A body's bright lines across another sprite's lights, near: the lights keep their glow where the lines cross them.
  await page.evaluate((wide) => window.__bodies.set([
    { kind: 'lights', ahead: 20, px: 0, py: wide ? -160 : -230, sizePx: wide ? 70 : 55, seed: 7, drift: 0 },
    { kind: 'lattice', ahead: 11, px: wide ? 10 : 6, py: wide ? -160 : -230, sizePx: wide ? 170 : 130, seed: 4, drift: 0 },
  ]), wide)
  await page.waitForTimeout(2500)
  await shot('over-lights')

  // One body's core close up, bloom on: its own crossing parts keep the core's share (no blown-out middle).
  await page.evaluate((wide) => window.__bodies.set([{ kind: 'seraph', ahead: 12, px: 0, py: wide ? -150 : -230, sizePx: wide ? 260 : 190, seed: 3, drift: 0 }]), wide)
  await page.waitForTimeout(2500)
  await shot('core-close')

  // A crowd of 48 bodies, the most drawn at once: frame time with them, and with every one its lights instead.
  await page.evaluate(([kinds]) => window.__bodies.set(Array.from({ length: 48 }, (_, i) => ({ kind: kinds[i % kinds.length], ahead: 18 + (i % 7) * 4, px: ((i * 53) % 360) - 180, py: ((i * 97) % 600) - 300, sizePx: 20 + (i % 5) * 6, seed: i + 11, drift: 0.4 }))), [kinds])
  await page.waitForTimeout(4000)
  const timed = async () => page.evaluate(() => new Promise((res) => { const ts = []; const tick = (t) => { ts.push(t); if (ts.length < 120) requestAnimationFrame(tick); else { const d = ts.slice(1).map((v, i) => v - ts[i]).sort((a, b) => a - b); res({ median: +d[d.length >> 1].toFixed(1), p90: +d[Math.floor(d.length * 0.9)].toFixed(1) }) } }; requestAnimationFrame(tick) }))
  const withBodies = await timed()
  const crowd = await stats()
  await shot('crowd')
  await page.evaluate(() => { window.__sprites.bodies = false })
  await page.waitForTimeout(2000)
  const withLights = await timed()
  await page.evaluate(() => { window.__sprites.bodies = true })
  console.log(s, 'crowd stats', JSON.stringify(crowd), 'frame ms with bodies', JSON.stringify(withBodies), 'with lights only', JSON.stringify(withLights))

  if (shaderErrors.length) { wrong++; console.log(s, 'WRONG: shader errors'); for (const e of shaderErrors.slice(0, 4)) console.log(e) }
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} WRONG` : 'every kind drawn with its body')
process.exit(wrong ? 1 : 0)
