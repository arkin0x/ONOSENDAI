/**
 * sprite-reactions-shots.mjs: sprites reacting to you (lib/sprites/reactions.ts), drawn by the page's own renderer: a
 * shy one and a curious one placed near your avatar, as they are first drawn and after a while of you standing near
 * them; the shy one drifts off and dims, the curious one comes nearer and brightens. Then one fed by your hops comes
 * to follow you, scatters at the afterburner and comes back, and a curious traveller falls in beside you. The sprites are made here and
 * handed to the scene through its development hook (window.__sprites.source, reactions asked for); none is signed or
 * sent. LOCAL, a throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 *   node scripts/sprite-reactions-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'sprite-reactions', TAG = process.argv[4] ?? 'reactions'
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
    const P = window.__bodies = { list: [], kinds: KINDS.map((k) => k.id), avatar: (await import('/src/lib/avatarDrawn.ts')).avatarDrawn }
    P.presence = () => {
      const c = window.__camera, a = P.avatar.at, e = c.matrixWorld.elements
      const eye = { x: e[12], y: e[13], z: e[14] }
      if (Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z) >= 1) return { x: a.x, y: a.y, z: a.z }
      const l = Math.hypot(e[8], e[9], e[10]) || 1
      return { x: eye.x - (e[8] / l) * 2.5, y: eye.y - (e[9] / l) * 2.5, z: eye.z - (e[10] / l) * 2.5 }
    }
    const famOf = (id) => Object.keys(KINDS.find((k) => k.id === id).in)[0]
    const bytes = (seed, n) => { const out = new Uint8Array(n); let x = seed * 2654435761 >>> 0; for (let i = 0; i < n; i++) { x = (Math.imul(x ^ (x >>> 15), 2246822507) + 0x9e3779b9) >>> 0; out[i] = x >>> 24 } return out }
    const A = { x: 0, y: 1, z: 2 }
    const frame = { state: 'glide', block: 1, count: 0, sprites: [], centre: new Float64Array(0), units: new Float64Array(0), rho: new Float32Array(0), cls: new Uint8Array(0) }
    P.frame = frame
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
      frame.centre = new Float64Array(P.list.length * 3); frame.units = new Float64Array(P.list.length * 3); frame.rho = new Float32Array(P.list.length); frame.cls = Uint8Array.from(P.list.map((o) => o.cls ?? 3))
      const c = window.__camera, h = innerHeight; c.updateMatrixWorld()
      const m = c.matrixWorld.elements, fpx = (h / 2) * c.projectionMatrix.elements[5]
      // `nearMe: [right, up]` in render units from where your avatar is drawn, `r` its radius in them; else in front of the camera.
      // Where what reacts to you gathers (reactionInputs.ts presence): your avatar, or a little ahead of your eye when the camera is at it.
      const me = P.presence()
      P.world = P.list.map((o) => {
        if (o.nearMe && me) return [0, 1, 2].map((k) => [me.x, me.y, me.z][k] + m[k] * o.nearMe[0] + m[4 + k] * o.nearMe[1])
        const x = (o.px / fpx) * o.ahead, y = (-o.py / fpx) * o.ahead
        return [0, 1, 2].map((k) => m[12 + k] + m[k] * x + m[4 + k] * y - m[8 + k] * o.ahead)
      })
      P.size = P.list.map((o) => (o.nearMe ? o.r : (o.sizePx / fpx) * o.ahead))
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
        const w = P.world[i].map((v, k) => v + (o.drift ?? 0) * Math.sin(t * 0.4 + i) * (k === 0 ? 1 : 0) + (o.vel ? o.vel[k] * t : 0))
        const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
        ;[axes.right, axes.up, axes.out].forEach((a, j) => { frame.centre[i * 3 + A[a.axis]] = (l[j] * a.dir + 0.5) * cell; frame.units[i * 3 + A[a.axis]] = (w[j] * a.dir * cell + 5000) * 65536 })
        frame.rho[i] = P.size[i] * cell
      })
      return frame
    }
  })
  const stats = async () => page.evaluate(() => { const st = window.__sprites?.stats; return st ? { count: st.count, sprites: st.sprites, lights: st.lights, bodies: st.bodies } : null })

  const wide = size.w > 800
  // Byte 18 of a genome picks its temperament (in thirds): low shy, middle curious.
  await page.evaluate(() => {
    window.__sprites.reactions = true
    const set = window.__bodies.set
    window.__bodies.set = (list) => { set(list); window.__bodies.list.forEach((o) => { if (o.b18 !== undefined) o.sprite.digest[18] = o.b18 }) }
  })
  const place = (wide) => [
    // Your avatar is at the middle of the screen; a shy Ray to its left, a curious Wire jelly to its right, both near.
    { kind: 'ray', ahead: 14, px: wide ? -150 : -90, py: wide ? -60 : -120, sizePx: wide ? 70 : 55, seed: 11, drift: 0, b18: 10 },
    // The curious one further off, so its coming nearer shows on a phone too.
    { kind: 'wire-jelly', ahead: wide ? 22 : 26, px: wide ? 220 : 90, py: wide ? -120 : -230, sizePx: wide ? 60 : 42, seed: 3, drift: 0, b18: 128 },
  ]
  await page.evaluate((items) => window.__bodies.set(items), place(wide))
  await page.waitForTimeout(800)
  await shot('first')
  await page.waitForTimeout(14000)
  await shot('after')
  const followers = await page.evaluate(() => window.__sprites.followers?.() ?? null)
  console.log(s, 'followers', JSON.stringify(followers))
  // Off: drawn on their agreed path alone, exactly where they were placed.
  await page.evaluate(() => { window.__sprites.reactions = false })
  await page.waitForTimeout(1500)
  await shot('off')
  await page.evaluate(() => { window.__sprites.reactions = true })

  // Feeding: your hops land by a sprite in three blocks; it comes to follow you, beside your place.
  await page.evaluate((wide) => window.__bodies.set([
    // Near your place and small beside it, as a sprite of the size of a few blocks is.
    { kind: 'gyre', nearMe: [wide ? -2.4 : -1.3, 1.1], r: 0.14, seed: 21, drift: 0, b18: 250 },
  ]), wide)
  await page.waitForTimeout(1500)
  await shot('feed-before')
  console.log(s, 'where', JSON.stringify(await page.evaluate(() => {
    const P = window.__bodies, c = window.__camera, F = P.frame, r = (v) => Math.round(v * 100) / 100
    return { avatar: [P.avatar.at.x, P.avatar.at.y, P.avatar.at.z].map(r), stamp: Math.round(performance.now() - P.avatar.stamp), camera: [c.position.x, c.position.y, c.position.z].map(r), world: (P.world[0] ?? []).map(r), centre: Array.from(F.centre.slice(0, 3)).map(r), me: window.__sprites.me?.() }
  })))
  await page.evaluate(async () => {
    const P = window.__bodies, F = P.frame
    for (const b of [2, 3, 4]) {
      F.block = b
      window.__sprites.stage = { landed: [{ x: F.centre[0], y: F.centre[1], z: F.centre[2] }] }
      // Until a frame has read it (a slow frame must not lose a block).
      for (let n = 0; n < 100 && window.__sprites.stage.landed; n++) await new Promise((r) => setTimeout(r, 100))
    }
  })
  await page.waitForTimeout(6000)
  const fed = await page.evaluate(() => window.__sprites.followers?.() ?? [])
  console.log(s, 'fed followers', JSON.stringify(fed))
  if (fed.length !== 1) { wrong++; console.log(s, 'WRONG: the fed sprite does not follow') }
  await shot('feed-follows')
  console.log(s, 'following', JSON.stringify(await page.evaluate(() => ({ me: window.__sprites.me?.(), centre: Array.from(window.__bodies.frame.centre.slice(0, 3)) }))))

  // The afterburner: your followers scatter outward; off, they come back.
  await page.evaluate(() => { window.__sprites.stage = { burn: 1 } })
  await page.waitForTimeout(1500)
  await shot('burn-scatter')
  await page.evaluate(() => { window.__sprites.stage = { burn: 0 } })
  await page.waitForTimeout(6000)
  await shot('burn-back')

  // Flying alongside: a curious traveller rides its current along the view's right; you fly beside it, its way.
  // Twelve blocks on: the fed one lets you go (it goes out where it is).
  await page.evaluate(() => { window.__bodies.frame.block = 100; window.__sprites.stage = null })
  await page.waitForTimeout(3000)
  await page.evaluate(() => {
    const st = window.__store.getState(), axes = st.axes(), A = { x: 0, y: 1, z: 2 }
    const right = [0, 0, 0]; right[A[axes.right.axis]] = axes.right.dir
    // Beside your place, riding its current along the view's right.
    window.__bodies.set([{ kind: 'dart', nearMe: [-1.3, 0.9], r: 0.12, seed: 31, drift: 0, b18: 128, cls: 12, vel: right.map((v) => v * 1.5) }])
    // You, in the frame's gibsons, where your avatar is drawn, flying its way as fast.
    const P = window.__bodies
    const tick = () => {
      if (!window.__sprites.stage || !window.__sprites.stage.flying) return
      const mesh = window.__scene.getObjectByName('sprite-lights'), cell = 2 ** st.scaleExp
      if (mesh) {
        const inv = mesh.matrixWorld.clone().invert().elements, w = P.presence()
        const l = [0, 1, 2].map((r) => inv[r] * w.x + inv[4 + r] * w.y + inv[8 + r] * w.z + inv[12 + r])
        const g = [0, 0, 0], v = [0, 0, 0]
        ;[axes.right, axes.up, axes.out].forEach((a, j) => { g[A[a.axis]] = (l[j] * a.dir + 0.5) * cell })
        v[A[axes.right.axis]] = axes.right.dir * 1.5 * cell
        window.__sprites.stage.me = { x: g[0], y: g[1], z: g[2], vx: v[0], vy: v[1], vz: v[2] }
      }
      requestAnimationFrame(tick)
    }
    window.__sprites.stage = { flying: true }
    requestAnimationFrame(tick)
  })
  // Slow frames on a shared runner: give it up to 12 s to fall in.
  let formed = []
  for (let k = 0; k < 24 && formed.length !== 1; k++) {
    await page.waitForTimeout(500)
    formed = await page.evaluate(() => window.__sprites.followers?.() ?? [])
  }
  await page.waitForTimeout(1500)
  console.log(s, 'formation followers', JSON.stringify(formed))
  if (formed.length !== 1) { wrong++; console.log(s, 'WRONG: the curious traveller does not fall in') }
  await shot('formation')
  await page.evaluate(() => { window.__sprites.stage = null })

  const st = await stats()
  if (!st || st.bodies < 1) { wrong++; console.log(s, `WRONG: ${st?.bodies} bodies drawn`) }
  if (shaderErrors.length) { wrong++; console.log(s, 'WRONG: shader errors'); for (const e of shaderErrors.slice(0, 4)) console.log(e) }
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} WRONG` : 'sprites react')
process.exit(wrong ? 1 : 0)
