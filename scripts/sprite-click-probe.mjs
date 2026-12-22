// sprite-click-probe.mjs: a real mouse's clicks on a sprite, at 1440x900 in VIEW, WALK and MAIN, the mouse free and
// captured (scene/sprites/spritePress.ts; owner, 2026-12-21: "i cant click on sprites on desktop at all"), and a
// finger's taps at 390x844 with PHONE=1. With FLOOR=1 the same clicks over a made-up landscape piece, a wide rolling
// tile that takes clicks of its own, the sprite in front of it, and then behind it. Local only: every request but the dev server's is refused, every relay
// answered here. Exit 1 when a click did not do what it should.
//   node scripts/sprite-click-probe.mjs http://127.0.0.1:5173/ <folder>
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://127.0.0.1:5173/'
const OUT = process.argv[3] ?? 'shots'
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now(); const log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4), ...a)
let browser
let bad = 0
const results = []
try {
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const phone = process.env.PHONE === '1'
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, serviceWorkers: 'block' } : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  let events = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT' || m[0] === 'AUTH') { events++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) }
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }])) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => log('page error', e.message.slice(0, 200)))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(() => {
    const realNow = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window)
    let virt = null
    performance.now = () => (virt === null ? realNow() : virt)
    const step = () => { if (virt !== null) { virt += 16; raf(step) } }
    window.__slow = { on() { virt = realNow(); raf(step) }, off() { virt = null } }
  })
  await page.addInitScript(([pk, ns]) => { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }, [pk, ns])
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 180000 })
  await page.waitForFunction(() => !!window.__store && !!window.__camera, null, { timeout: 240000 })
  await sleep(8000)
  await page.evaluate(async () => {
    window.__store.setState({ signEvent: () => new Promise(() => {}) })
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false })
    const S = window.__store, p = { x: 10436878108191043394657328n, y: 6482171450978586118748672n, z: 26980298092821694634498936n }
    S.setState({ position: { ...p }, cursor: { ...p }, anchor: { ...p }, plane: 1, headPlane: 1, anchorPlane: 1, exploreIndex: null, focus: null, spectate: null, scaleExp: 0 })
  })
  await page.keyboard.press('Escape'); await sleep(3000)
  // The test's own sprite: a flock of `lights` held in the world at `W` (render units), moving `V` a second.
  await page.evaluate(async () => {
    const T = await import('/src/scene/Sprites.tsx')
    void T
    const P = window.__probe = { W: [0, 0, 0], V: [0, 0, 0], t0: 0, on: false, n: 5 }
    const mk = (n) => [{ id: n === 1 ? '000000000000000000000000000000000000000000000000000000000804d800:3' : `probe${n}`, idBytes: Uint8Array.from({ length: 33 }, (_, i) => (i * 37 + n * 11) & 255), lights: n, reachQ: 200, boidSeed: Uint8Array.from([1, 2, 3, n]), side: 'blue', hardness: 7, hue: 128 }]
    const lists = {}
    const frame = { state: 'glide', block: 1, count: 1, sprites: [], centre: new Float64Array(3), units: new Float64Array(3), rho: new Float32Array([1]), cls: new Uint8Array([4]) }
    const A = { x: 0, y: 1, z: 2 }
    window.__sprites.source = () => {
      const mesh = window.__scene.getObjectByName('sprite-lights')
      frame.count = P.on && mesh ? 1 : 0
      frame.sprites = lists[P.n] ??= mk(P.n)
      if (!frame.count) return frame
      const s = window.__store.getState(), axes = s.axes(), cell = 2 ** s.scaleExp
      mesh.updateWorldMatrix(true, false)
      const inv = mesh.matrixWorld.clone().invert().elements
      const t = (performance.now() - P.t0) / 1000
      const w = P.W.map((v, i) => v + P.V[i] * t)
      const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
      ;[axes.right, axes.up, axes.out].forEach((a, i) => { frame.centre[A[a.axis]] = (l[i] * a.dir + 0.5) * cell; frame.units[A[a.axis]] = (w[i] * a.dir * cell + 5000) * 65536 })
      frame.rho[0] = P.rho ?? 1
      return frame
    }
    // In front of the camera: `ahead` cells, `px`, `py` CSS pixels off the middle, moving `speed` cells a second to the right.
    P.put = (ahead, px, py, speed, n, rho) => {
      const c = window.__camera, h = innerHeight; c.updateMatrixWorld()
      const m = c.matrixWorld.elements, f = (h / 2) * c.projectionMatrix.elements[5]
      const x = (px / f) * ahead, y = (-py / f) * ahead
      P.W = [0, 1, 2].map((i) => m[12 + i] + m[i] * x + m[4 + i] * y - m[8 + i] * ahead)
      P.V = [0, 1, 2].map((i) => m[i] * speed); P.t0 = performance.now(); P.n = n; P.rho = rho; P.on = true
    }
    // Every light drawn now, on screen.
    P.lights = () => {
      const mesh = window.__scene.getObjectByName('sprite-lights'), c = window.__camera, H = mesh.geometry.getAttribute('aHead').array, T = mesh.geometry.getAttribute('aTail').array, out = []
      c.updateMatrixWorld()
      for (let k = 0; k < mesh.geometry.instanceCount; k++) { const v = c.position.clone().set(H[k * 3], H[k * 3 + 1], H[k * 3 + 2]).applyMatrix4(mesh.matrixWorld).project(c); const w = c.position.clone().set(T[k * 4], T[k * 4 + 1], T[k * 4 + 2]).applyMatrix4(mesh.matrixWorld).project(c); out.push([Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight), +T[k * 4 + 3].toFixed(2), (w.x + 1) / 2 * innerWidth, (1 - w.y) / 2 * innerHeight]) }
      return out
    }
    // How far a place is from the nearest light or its trail, and the emptiest place inside the swarm.
    P.off = (x, y) => Math.min(...P.lights().map(([hx, hy, , tx, ty]) => { const dx = tx - hx, dy = ty - hy, len = dx * dx + dy * dy, s = len ? Math.min(1, Math.max(0, ((x - hx) * dx + (y - hy) * dy) / len)) : 0; return Math.hypot(x - hx - dx * s, y - hy - dy * s) }))
    P.gap = () => {
      const L = P.lights(), cx = L.reduce((s, l) => s + l[0], 0) / L.length, cy = L.reduce((s, l) => s + l[1], 0) / L.length, wide = Math.max(...L.map((l) => Math.hypot(l[0] - cx, l[1] - cy)))
      let best = [cx, cy, 0]
      for (let x = -wide / 2; x <= wide / 2; x += 6) for (let y = -wide / 2; y <= wide / 2; y += 6) { const d = P.off(cx + x, cy + y); if (Math.hypot(x, y) <= wide / 2 && d > best[2]) best = [cx + x, cy + y, d] }
      return best
    }
    window.addEventListener('pointerdown', (e) => { P.held = !!document.pointerLockElement; const c = P.held ? [innerWidth / 2, innerHeight / 2] : [e.clientX, e.clientY]; P.near = P.lights().length ? Math.round(P.off(c[0], c[1])) : null }, true)
  })
  // A made-up landscape piece where the middle of the view looks, 60 cells off: level under a view that looks down,
  // else square to it. Hills of a cell or two. Its box never holds the eye (such a one takes no clicks at all).
  await page.evaluate(async () => {
    const { newShard } = await import('/node_modules/sno-core/dist/shards.js'), { useShards } = await import('/src/store/useShards.ts')
    const P = window.__probe, hex = (n) => n.toString(16).padStart(64, '0')
    let made = 0
    P.floor = () => {
      const s = window.__store.getState(), axes = s.axes(), c = window.__camera; c.updateMatrixWorld()
      const m = c.matrixWorld.elements, f = [-m[8], -m[9], -m[10]], mid = [0, 1, 2].map((i) => m[12 + i] + f[i] * 60)
      const up = f.map(Math.abs).indexOf(Math.max(...f.map(Math.abs))), flat = f[1] < -0.35 ? 1 : up, [u, v] = [0, 1, 2].filter((i) => i !== flat)
      const n = 7, step = 8, vertices = [], faces = []
      const A = [axes.right, axes.up, axes.out], world = (r) => { const o = { x: 0, y: 0, z: 0 }; A.forEach((a, i) => { o[a.axis] = Math.round(r[i]) * a.dir }); return o }
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const q = [0, 0, 0]; q[u] = (i - n / 2) * step; q[v] = (j - n / 2) * step; q[flat] = Math.round(1.5 * Math.sin(i * 1.7) * Math.cos(j * 1.3))
        const w = world(q), k = 0.12 + 0.06 * ((i + j) % 3)
        vertices.push({ p: [w.x, w.y, w.z], c: [k * 0.6, k * 1.6, k] })
      }
      const at = (i, j) => i * (n + 1) + j
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const t of [[at(i, j), at(i + 1, j), at(i, j + 1)], [at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]]) faces.push(t, [t[0], t[2], t[1]])
      const id = hex(0xf1000 + ++made), o = world(mid), a = s.anchor
      const row = { eventId: id, inner: { id, pubkey: s.identity.pubkey, tags: [], kind: 1, created_at: 5, content: '' }, keyHex: hex(0xb0), bagId: hex(0xc0), lookupId: hex(0xd0), author: s.identity.pubkey, at: { x: a.x + BigInt(o.x), y: a.y + BigInt(o.y), z: a.z + BigInt(o.z) }, plane: s.anchorPlane, height: 20, createdAt: 5, type: 'shard', shard: { ...newShard('Made-up hills'), unit: 0, mode: 'solid', vertices, faces } }
      useShards.setState({ discovered: { [id]: row } })
    }
  })
  // What the press found, told after every other listener has had it: whether a sprite took it, what else claims it, how long it was held.
  await page.evaluate(async () => {
    const press = await import('/src/scene/sprites/spritePress.ts'), S = await import('/src/scene/Sprites.tsx'), tap = await import('/src/scene/sprites/spriteTap.ts'), earth = await import('/src/scene/StopField.tsx'), target = await import('/src/scene/TapTarget.tsx')
    window.__shardOffer = (await import('/src/hud/shardOffer.ts')).useShardOffer
    const P = window.__probe
    window.addEventListener('pointerdown', (e) => {
      const why = P.why = { took: press.spritePressTook(), heldMs: null }
      P.at = e.timeStamp
      try {
        // As the press began: GO lets the mouse go within it.
        why.busy = S.spritePressBusy(P.held)
        const st = window.__scene.__r3f.root.getState(), r = st.raycaster
        const c = P.held ? [0, 0] : [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2]
        r.setFromCamera(st.camera.position.clone().set(c[0], c[1], 0), st.camera)
        why.others = st.internal.interaction.filter((o) => tap.othersTake(r, [o], Infinity)).length
        const near = target.nearestTapClaim(r, st.internal.interaction); why.shardAt = near ? Math.round(near.distance * 10) / 10 : null
        why.earth = earth.behindEarth(r.ray, 16)
      } catch (x) { why.error = String(x).slice(0, 120) }
    })
    window.addEventListener('pointerup', (e) => { if (P.why) P.why.heldMs = Math.round(e.timeStamp - P.at) }, true)
  })
  await page.evaluate(async () => { window.__pm = await import('/src/store/padMode.ts'); window.__wl = await import('/src/lib/walkLook.ts'); window.__tt = await import('/src/store/useTerrain.ts') })
  const mode = async (m) => { await page.evaluate(async (m) => { const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: m === 'walk' ? 'newcomer' : undefined } }); if (m === 'terrain') window.__pm.enterTerrainMode(); else window.__pm.switchMode(m) }, m); await sleep(6000); return page.evaluate(() => window.__pm.currentPadMode()) }
  const locked = () => page.evaluate(() => !!document.pointerLockElement)
  const offer = () => page.evaluate(() => ({ offer: window.__spriteOffer.offer.getState().offer?.id ?? null, shard: window.__shardOffer.getState().offer !== null }))
  const clear = () => page.evaluate(() => { window.__spriteOffer.offer.setState({ offer: null }); window.__shardOffer.setState({ offer: null }) })
  const capture = async (want) => {
    for (let i = 0; i < 6 && (await locked()) !== want; i++) {
      if (want) { await page.evaluate(() => { window.__probe.on = false }); await sleep(300); await page.mouse.move(1000, 300); await page.mouse.down(); await page.mouse.up() } else await page.evaluate(() => document.exitPointerLock())
      await sleep(1000)
    }
    return locked()
  }
  await page.mouse.move(700, 320)
  // Pressed and let go on the hand's own time: the release is sent without waiting for a slow page to answer the press.
  const clickNow = async (ms) => { const down = page.mouse.down(); await sleep(ms); await Promise.all([down, page.mouse.up()]) }
  // A sprite just put somewhere, drawn there and at rest: by frames, since a slow page may draw two in a second.
  const rest = async () => { await sleep(1200); await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => { if (++n > 8) r(); else requestAnimationFrame(f) }; f() })) }
  const cases = [
    { what: 'still, on a light', speed: 0, off: 0 },
    { what: 'still, 12 px off a light', speed: 0, off: 12 },
    { what: 'a swarm, in the space between its lights', speed: 0, off: 0, middle: true, rho: 4, none: true },
    { what: 'still, 100 px off a light', speed: 0, off: 100, none: true },
    { what: 'moving 18/s, pressed as it passes', speed: 18, off: 0 },
    ...(process.env.FLOOR === '1' ? [{ what: 'still, behind the landscape', speed: 0, off: 0, ahead: 90, none: true }] : []),
  ]
  for (const m of (process.env.MODES ?? 'view,walk,terrain').split(',')) {
    const now = await mode(m)
    // Look well above the ground so the sprite is in open air.
    if (process.env.FLOOR !== '1') await page.evaluate(() => { window.__wl.walkLookBy(0, -260) })
    else if (m !== 'view') for (let i = 0, by = 40; i < 12; i++) {
      // Half way down, over the landscape: turned until the view's own tilt says so.
      const tilt = () => page.evaluate(() => { const e = window.__camera.matrixWorld.elements; return -e[9] })
      const a = await tilt(); if (Math.abs(a + 0.55) < 0.08) break
      await page.evaluate((d) => window.__wl.walkLookBy(0, d), by); await sleep(1200)
      const b = await tilt(); const gain = (b - a) / by
      by = Math.abs(gain) > 1e-5 ? Math.max(-200, Math.min(200, (-0.55 - b) / gain)) : by * 1.5
    }
    await sleep(500)
    for (const want of phone ? [false] : [false, true]) {
      const got = await capture(want)
      if (got !== want) { log(m, `cannot be ${want ? 'captured' : 'free'}`); continue }
      for (const c of phone ? cases.slice(0, 2) : cases) {
        if ((await locked()) !== want) await capture(want)
        await clear()
        const aim = want ? [720, 450] : phone ? [230, 250] : process.env.FLOOR === '1' ? [860, 480] : [900, 330]
        // Alone it stands where it is aimed; captured, the cross is what aims.
        if (process.env.FLOOR === '1') { await page.evaluate(() => window.__probe.floor()); await sleep(1500) }
        await page.evaluate(([a, c]) => window.__probe.put(c.ahead ?? (c.speed ? 16 : 14), a[0] - innerWidth / 2, a[1] - innerHeight / 2, 0, c.middle ? 13 : 1, c.rho ?? 1), [aim, c])
        await rest()
        let at = aim
        let L = await page.evaluate(() => window.__probe.lights())
        // The view still turning as it was put there (a mode just entered) leaves it off the screen, where no click lands: put there again.
        for (let i = 0; i < 6 && L.length && !(L[0][0] > 0 && L[0][0] < page.viewportSize().width && L[0][1] > 0 && L[0][1] < page.viewportSize().height); i++) {
          log(m, 'off the screen, put there again')
          await page.evaluate(([a, c]) => window.__probe.put(c.ahead ?? (c.speed ? 16 : 14), a[0] - innerWidth / 2, a[1] - innerHeight / 2, 0, c.middle ? 13 : 1, c.rho ?? 1), [aim, c]); await rest()
          L = await page.evaluate(() => window.__probe.lights())
        }
        if (!L.length) { log(m, 'no light drawn'); continue }
        // A swarm's lights drift: a press that found one within a press's reach (22 px and up to 18 of its glow) was not between them, and is aimed again.
        for (let go = 0; go < (c.middle ? 6 : 1); go++) {
        if (go > 0) { log(m, 'a light drifted near, aimed again', await page.evaluate(() => window.__probe.near)); await clear(); if ((await locked()) !== want) await capture(want); await page.evaluate(([a]) => window.__probe.put(14, a[0] - innerWidth / 2, a[1] - innerHeight / 2, 0, 13, 4), [aim]); await rest() }
        if (c.speed) {
          // It comes from the left at 18 cells a second, and is pressed as it is drawn at the waiting mouse, or at the
          // cross. By the press it has moved on, as it does for a hand (`nearestPx`).
          if (!want) await page.mouse.move(at[0], at[1])
          await page.evaluate(([a, sp]) => { window.__slow.on(); const P = window.__probe; P.coming = false; P.put(24, a[0] - 720, a[1] - 450, sp, 1, 1); for (let i = 0; i < 3; i++) P.W[i] -= P.V[i] * 0.9 }, [aim, c.speed])
          await page.waitForFunction((x) => { const P = window.__probe, l = P.lights()[0]; if (l && l[0] < x - 100) P.coming = true; return P.coming && l && l[0] >= x }, aim[0], { polling: 'raf', timeout: 60000 }).catch(() => log('never crossed'))
        } else if (want) {
          // The one light under the cross, `off` pixels to its right; or the swarm's emptiest place.
          const g = c.middle ? await page.evaluate(() => window.__probe.gap()) : L[0]
          const x0 = 720 - g[0], y0 = 450 - g[1]
          await page.evaluate(([x, y, n, rho, ahead]) => window.__probe.put(ahead, x, y, 0, n, rho), [x0 + c.off, y0, c.middle ? 13 : 1, c.rho ?? 1, c.ahead ?? 14]); await rest()
        } else { const g = c.middle ? await page.evaluate(() => window.__probe.gap()) : null; at = g ? [g[0], g[1]] : [L[0][0] + c.off, L[0][1]]; await page.mouse.move(at[0], at[1]) }
        if (phone) { await page.touchscreen.tap(at[0], at[1]); await sleep(400) } else { await clickNow(40); await sleep(400) }
        if (!c.middle || (await page.evaluate(() => window.__probe.near)) > 40) break
        }
        if (c.speed) await page.evaluate(() => window.__slow.off())
        const r = await offer()
        const why = await page.evaluate(() => window.__probe.why)
        const near = await page.evaluate(() => window.__probe.near)
        results.push({ mode: now, mouse: want ? 'captured' : 'free', what: c.what, card: !!r.offer, shard: r.shard, nearestPx: near, stillCaptured: await locked(), why })
        const right = !!r.offer !== !!c.none && (phone || why.took !== !!c.none)
          // Over the landscape it must be there to be clicked, or the sprite won nothing.
          && (process.env.FLOOR !== '1' || (why.shardAt !== null && !(c.none && r.shard === false && !want && now !== 'terrain')))
        if (!right) bad++
        log(right ? 'ok   ' : 'WRONG', JSON.stringify(results.at(-1)))
        if (process.env.SHOTS && !c.speed && !c.off && !c.middle && (now === 'terrain' || phone || process.env.FLOOR === '1')) await page.screenshot({ timeout: 120000, path: `${OUT}/${now}-${want ? 'captured' : 'free'}${process.env.FLOOR === '1' ? (c.ahead ? '-behind-floor' : '-floor') : ''}-${phone ? '390x844' : '1440x900'}.png` })
        // Y opens the offered sprite's card, the mouse as it is.
        if (r.offer && !c.speed && !c.off && !c.middle && !phone) {
          await page.keyboard.press('y'); await sleep(700)
          log('Y opens the card', now, want ? 'captured' : 'free', await page.evaluate(() => window.__spriteOffer.card.getState().id !== null))
          if (now === 'terrain' && want) await page.screenshot({ timeout: 120000, path: `${OUT}/${now}-${want ? 'captured' : 'free'}-card-1440x900.png` })
          await page.evaluate(() => window.__spriteOffer.card.setState({ id: null })); await sleep(400)
        }
      }
    }
  }
  if (!phone && process.env.FLOOR !== '1') {
    // MAIN, captured, a block in reach at the cross and the sprite in front of it: the block has the press. And a press held on a sprite over open sky.
    await page.evaluate(() => { window.__mines = 0; const T = window.__tt.useTerrain, was = T.getState().mine; void was; T.setState({ mine: (hit) => { if (hit) window.__mines++; return false } }) })
    for (const [what, ms, down] of [['a block at the cross behind the sprite', 60, true], ['a press held over open sky', 900, false]]) {
      await capture(true); await clear()
      await page.evaluate((d) => { window.__probe.on = false; window.__wl.walkLookBy(0, d ? 900 : -900) }, down); await sleep(2500)
      await page.evaluate(() => window.__probe.put(1.2, 0, 0, 0, 1, 0.2)); await rest()
      // A block of the probe's own where the cross's reach ends, on this page only.
      if (down) await page.evaluate(async () => {
        const c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor, { idx } = await import('/src/lib/terrain/coords.ts'), w = window.__tt.terrainSession.world
        const a = c.ahead?.cell ?? c.air?.cell; if (!a) return
        const s = w.slotAt(Math.floor(a[0] / 32), Math.floor(a[1] / 32), Math.floor(a[2] / 32), true), at = idx(a[0] & 31, a[1] & 31, a[2] & 31)
        s.blocks ??= new Uint8Array(32768); s.blocks = s.blocks.slice(); s.blocks[at] = 1
      })
      await sleep(1000)
      const aimed = await page.evaluate(async () => { const c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor; const s = window.__tt; return !!c.hit && s.cellInReach(s.terrainSession, c.hit.cell) })
      await page.evaluate(() => { window.__mines = 0 })
      await clickNow(ms); await sleep(900)
      const o = (await offer()).offer !== null, mines = await page.evaluate(() => window.__mines)
      const right = !o && aimed === down && (down ? mines === 1 : mines === 0)
      if (!right) bad++
      log(right ? 'ok   ' : 'WRONG', JSON.stringify({ mode: 'terrain', mouse: 'captured', what, blockInReach: aimed, mines, card: o, why: await page.evaluate(() => window.__probe.why) }))
    }
  }
  log('fps', await page.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t > 3000) r((n / 3).toFixed(1)); else requestAnimationFrame(f) }; f() })))
  log('events refused', events)
  fs.writeFileSync(path.join(OUT, `sprite-click${phone ? '-phone' : ''}.json`), JSON.stringify(results, null, 1))
} catch (e) { bad++; log('FAILED', e.stack) } finally {
  await browser?.close().catch(() => {})
}
log(bad ? `${bad} WRONG` : 'all as they should be')
process.exit(bad ? 1 : 0)
