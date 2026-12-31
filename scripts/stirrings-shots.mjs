/**
 * stirrings-shots.mjs: Stirrings (lib/sprites/stirring.ts) drawn by the page's own renderer: three of them near, middling
 * and far in three colours (the lights smaller with distance, against the terrain's dots); one close and one far; a strip
 * of frames 50 ms apart (cells fading on and off along the route) and one 400 ms apart (the cluster crawling); then the
 * Stirring's card, other sprites' cards, and the CODEX's TRAIL FOLLOWERS. The Stirrings are made here from made-up hops
 * and handed to the scene through its development hook (window.__sprites.source); none is signed or sent. LOCAL, a
 * throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 *   node scripts/stirrings-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'stirrings', TAG = process.argv[4] ?? 'stir'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  const s = `${size.w}x${size.h}`
  const wide = size.w > 800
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
  page.on('console', (m) => { const t = m.text(); if (/Shader Error|WebGLProgram|ERROR: 0:/.test(t)) shaderErrors.push(t.slice(0, 600)) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (n, clip) => { await page.screenshot({ path: `${OUT}/${TAG}-${n}-${s}.png`, ...(clip ? { clip } : {}) }); console.log(s, n) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.waitForTimeout(4000)
  // The tutorial's reminder away, so the lights have the screen.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'LATER')?.click())
  await page.waitForTimeout(800)

  // Stirrings made here: `S.set(list)`, each { colour, ahead, px, py, len, at } with its leg's middle `ahead` cells in
  // front of the camera at (px, py) from the middle of the screen, running `len` gibsons along the view's right (and a
  // little up), `at` the share of its way out it has crawled at the frozen wall time S.wall.
  await page.evaluate(async () => {
    await import('/src/scene/Sprites.tsx')
    const { trailFollowerOf, trailPointAt } = await import('/src/lib/sprites/trailFollower.ts')
    const { stirColourOf } = await import('/src/lib/sprites/stirring.ts')
    const O = 1n << 40n
    const A = { x: 0, y: 1, z: 2 }
    const S = window.__stir = { list: [], wall: 1_800_000_000_000, made: 0 }
    const frame = { state: 'glide', block: 1, count: 0, sprites: [], centre: new Float64Array(0), units: new Float64Array(0), rho: new Float32Array(0) }
    const find = (colour, vec, skip) => {
      for (let i = 1 + skip * 977; i < 200000; i++) {
        const id = i.toString(16).padStart(64, '0')
        const f = trailFollowerOf({ id, pubkey: '', from: { x: O, y: O, z: O }, to: { x: O + BigInt(vec[0]), y: O + BigInt(vec[1]), z: O + BigInt(vec[2]) }, plane: 0, at: 0 }, () => 8)
        if (f && stirColourOf(f.digest[30]).id === colour) return f
      }
      throw new Error('no ' + colour)
    }
    S.set = (list) => {
      const st = window.__store.getState(), axes = st.axes()
      const mesh = window.__scene.getObjectByName('sprite-lights')
      mesh.updateWorldMatrix(true, false)
      const inv = mesh.matrixWorld.clone().invert().elements
      const c = window.__camera, h = innerHeight; c.updateMatrixWorld()
      const m = c.matrixWorld.elements, fpx = (h / 2) * c.projectionMatrix.elements[5]
      const views = [axes.right, axes.up, axes.out]
      S.list = list.map((o, k) => {
        // Its leg, in the world's axes: along the view's right, a little up.
        const vec = [0, 0, 0]
        vec[A[axes.right.axis]] += axes.right.dir * o.len
        vec[A[axes.up.axis]] += axes.up.dir * Math.round(o.len * (o.rise ?? 0.15))
        let f = find(o.colour, vec, k)
        // Its phase set so that at S.wall it is `at` of the way along its run out.
        const g = Math.floor(o.at * (f.stir.ticks - 1))
        // A new id each time: the field keeps a sprite's cells by its id, as one hop's follower is always the same.
        f = { ...f, id: `${f.id}#${++S.made}`, stir: { ...f.stir, phaseMs: g * f.stir.tickMs - S.wall + Math.round(f.stir.tickMs * 0.55) } }
        // The leg's middle (or `anchor` of it) at (px, py), `ahead` cells out: the field's own cells, then whole gibsons from the view's corner.
        const x = (o.px / fpx) * o.ahead, y = (-o.py / fpx) * o.ahead
        const w = [0, 1, 2].map((q) => m[12 + q] + m[q] * x + m[4 + q] * y - m[8 + q] * o.ahead)
        const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
        const off = [0, 0, 0]
        views.forEach((a, j) => { off[A[a.axis]] = Math.round(l[j] * a.dir) })
        // `anchor`: the share of the leg placed there (half, its middle, unless asked).
        for (let q = 0; q < 3; q++) off[q] -= Math.round(vec[q] * (o.anchor ?? 0.5))
        return { f, off }
      })
      frame.sprites = S.list.map((e) => e.f)
      frame.centre = new Float64Array(S.list.length * 3); frame.units = new Float64Array(S.list.length * 3); frame.rho = new Float32Array(S.list.length).fill(2)
    }
    window.__sprites.wallMs = () => S.wall
    window.__sprites.source = () => {
      frame.count = S.list.length
      S.list.forEach((e, i) => {
        const P = trailPointAt(e.f, S.wall)
        for (let q = 0; q < 3; q++) { frame.units[i * 3 + q] = P[q]; frame.centre[i * 3 + q] = e.off[q] + P[q] / 65536 }
      })
      return frame
    }
  })
  const stats = () => page.evaluate(() => { const st = window.__sprites?.stats; return st ? { count: st.count, sprites: st.sprites, lights: st.lights, instances: st.instances } : null })
  const at = (ms) => page.evaluate((ms) => { window.__stir.wall = 1_800_000_000_000 + ms }, ms)

  await shot('plain')
  // Near, middling and far, three colours: the same lights, smaller further off.
  await page.evaluate((wide) => window.__stir.set(wide ? [
    { colour: 'white', ahead: 20, px: -300, py: -190, len: 40, at: 0.5 },
    { colour: 'cyan', ahead: 40, px: 330, py: -90, len: 60, at: 0.45 },
    { colour: 'magenta', ahead: 85, px: 110, py: 230, len: 60, at: 0.55 },
  ] : [
    { colour: 'white', ahead: 24, px: 0, py: -150, len: 40, at: 0.5 },
    { colour: 'cyan', ahead: 45, px: -70, py: 150, len: 60, at: 0.45 },
    { colour: 'magenta', ahead: 90, px: 100, py: 110, len: 60, at: 0.55 },
  ]), wide)
  await at(0)
  await page.waitForTimeout(2500)
  const three = await stats()
  console.log(s, 'three', JSON.stringify(three))
  if (!three || three.lights < 20 || three.sprites !== 3) { wrong++; console.log(s, 'WRONG: three Stirrings not drawn') }
  await shot('near-mid-far')

  // One close, one far.
  await page.evaluate((wide) => window.__stir.set([{ colour: 'white', ahead: wide ? 10 : 12, px: 0, py: wide ? -210 : -150, len: 30, at: 0.5, rise: 0.1 }]), wide)
  await page.waitForTimeout(2000)
  await shot('close')
  await page.evaluate((wide) => window.__stir.set([{ colour: 'violet', ahead: 60, px: 0, py: wide ? -210 : -150, len: 60, at: 0.5 }]), wide)
  await page.waitForTimeout(2000)
  await shot('far')

  // The strips: one Stirring, its cells fading on and off along the route (every 50 ms), then crawling (every 400 ms).
  const sx = 0, sy = wide ? -220 : -150
  await page.evaluate(([sx, sy]) => window.__stir.set([{ colour: 'cyan', ahead: 18, px: sx, py: sy, len: 40, at: 0.4, rise: 0.05 }]), [sx, sy])
  await page.waitForTimeout(2000)
  const cw = wide ? 560 : 400, ch = wide ? 240 : 200
  const clip = { x: Math.round(size.w / 2 + sx - cw / 2), y: Math.round(size.h / 2 + sy - ch / 2), width: Math.min(cw, size.w), height: ch }
  clip.x = Math.max(0, Math.min(size.w - clip.width, clip.x))
  for (let k = 0; k < 10; k++) { await at(k * 50); await page.waitForTimeout(350); await shot(`fade-${String(k).padStart(2, '0')}`, clip) }
  for (let k = 0; k < 8; k++) { await at(k * 400); await page.waitForTimeout(350); await shot(`crawl-${String(k).padStart(2, '0')}`, clip) }
  // The same strips with prefers-reduced-motion: the Stirring holds still and lit, nothing coming or going.
  // Placed with the busy end of its leg (where it holds) in the strip.
  await page.evaluate(([sx, sy]) => window.__stir.set([{ colour: 'cyan', ahead: 18, px: sx, py: sy, len: 40, at: 1, rise: 0.05, anchor: 1 }]), [sx, sy])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(2000)
  for (let k = 0; k < 10; k++) { await at(k * 50); await page.waitForTimeout(350); await shot(`reduced-fade-${String(k).padStart(2, '0')}`, clip) }
  for (let k = 0; k < 8; k++) { await at(k * 400); await page.waitForTimeout(350); await shot(`reduced-crawl-${String(k).padStart(2, '0')}`, clip) }
  await shot('reduced')
  const held = await stats()
  console.log(s, 'reduced', JSON.stringify(held))
  if (!held || held.lights < 3) { wrong++; console.log(s, 'WRONG: no Stirring held under reduced motion') }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForTimeout(500)

  // The cards: the Stirring's, then other kinds'.
  await page.evaluate(() => { window.__stir.set([]) })
  await page.evaluate(async () => (await import('/src/hud/spriteOffer.ts')).openSpriteCard('trail'))
  await page.waitForTimeout(1500)
  await shot('card')
  const card = await page.evaluate(() => document.querySelector('.spritecard')?.textContent ?? '')
  if (!/Stirring/.test(card) || !/Trail follower/.test(card) || /Lifeship/i.test(card)) { wrong++; console.log(s, 'WRONG: the card does not say Stirring and Trail follower') }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  const ids = await page.evaluate(async () => {
    const out = { drifter: '0000000000000000000000000000000000000000000000000824104920108000:3' }
    try {
      const { visitorOf, seasonAt } = await import('/src/lib/sprites/visitor.ts')
      const p = seasonAt(980000)
      let v = null
      for (let i = 0; i < 400000 && !v; i++) v = visitorOf(0, p, 1152921504606852480n + BigInt(i) * 128n, 2305843009213698944n, 1729382256910270464n, 0)
      if (v) out.visitor = v.id
    } catch { /* none */ }
    return out
  })
  for (const [name, id] of Object.entries(ids)) {
    await page.evaluate(async (id) => (await import('/src/hud/spriteOffer.ts')).openSpriteCard(id), id)
    await page.waitForTimeout(2500)
    await shot(`card-${name}`)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
  }
  // A gone sprite's card: an id from before the rules of 2026-12-21, watched.
  // The CODEX: the Stirring seen, under TRAIL FOLLOWERS.
  await page.evaluate(async (ids) => (await import('/src/store/spriteWatch.ts')).noteSpritesSeen(['trail', ...Object.values(ids)], Math.floor(Date.now() / 1000)), ids)
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SPRITES')?.click())
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('TRAIL'))?.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(800)
  await shot('codex')
  const codex = await page.evaluate(() => [...document.querySelectorAll('.codex__head')].map((e) => e.textContent).join('|') + ' ' + [...document.querySelectorAll('.codex__tile')].map((t) => t.textContent).join('|'))
  console.log(s, 'codex', codex.slice(0, 400))
  if (!/TRAIL FOLLOWERS/.test(codex) || !/Stirring/.test(codex)) { wrong++; console.log(s, 'WRONG: the CODEX has no Stirring under TRAIL FOLLOWERS') }
  if (shaderErrors.length) { wrong++; console.log(s, 'WRONG: shader errors'); for (const e of shaderErrors.slice(0, 4)) console.log(e) }
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} WRONG` : 'Stirrings drawn')
process.exit(wrong ? 1 : 0)
