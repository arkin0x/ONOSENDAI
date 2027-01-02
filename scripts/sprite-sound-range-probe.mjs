/**
 * sprite-sound-range-probe.mjs: how far off a sprite is heard in the running app, and how loud (owner, 2027-01-01:
 * "a minimum of 32 gibsons, maybe 64"). 412x915, a finger, MAIN (GO). A test sprite is handed to the scene through its
 * development hook (window.__sprites.source) and passes the avatar in a straight line; every tenth of a second the
 * probe reads how far it is, what the app's own sprite sound bank plays (its voices and their levels) and the level of
 * everything the app sends to the speakers. Two passes: a slow one (3 gibsons a second, from 60 off) and a fast one
 * (27, from 110 off). Exits 1 when the slow one is silent at 32 gibsons, the fast one at 64, or either is heard past
 * its edge.
 *
 * Never publishes: LOCAL mode, a fresh key, every request but the dev server's refused and every EVENT answered OK false.
 *
 *   node scripts/sprite-sound-range-probe.mjs http://localhost:53xx/ <out dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5173/', OUT = 'sprite-sound-range'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fails = []
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) fails.push(what) }

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] })
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' })
  const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT' || m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }])) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('page error', e.message.slice(0, 200)))
  // Everything the app sends to the speakers also goes to one analyser: the level out, whatever made it.
  await page.addInitScript(() => {
    const taps = new WeakMap()
    const real = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (to, ...rest) {
      const out = real.call(this, to, ...rest)
      try {
        if (to instanceof AudioDestinationNode) {
          const ac = to.context
          let a = taps.get(ac)
          if (!a) { a = ac.createAnalyser(); a.fftSize = 4096; taps.set(ac, a); window.__tap = a }
          real.call(this, a)
        }
      } catch { /* not ours */ }
      return out
    }
  })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }, [pk, ns])
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 180000 })
  await page.waitForFunction(() => !!window.__store && !!window.__camera, null, { timeout: 240000 })
  await sleep(8000)
  await page.evaluate(async () => {
    window.__store.setState({ signEvent: () => new Promise(() => {}) })
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.keyboard.press('Escape'); await sleep(1500)
  // MAIN, as GO does.
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await sleep(6000)
  // A finger on the scene lets the browser's sound out, as a player's first tap does.
  await page.touchscreen.tap(206, 300); await sleep(1500)
  // The test sprite, and a spy on the app's own bank: what it sounds after each update.
  await page.evaluate(async () => {
    const B = await import('/src/lib/sprites/spriteSoundBank.ts')
    const P = window.__probe = { on: false, kind: 'seraph', rho: 0.5, W0: [0, 0, 0], V: [0, 0, 0], t0: 0, voices: [] }
    const update = B.SpriteSoundBank.prototype.update
    B.SpriteSoundBank.prototype.update = function (heard) { update.call(this, heard); P.voices = this.sounding() }
    const frame = { state: 'glide', block: 1, count: 0, sprites: [], centre: new Float64Array(3), units: new Float64Array(3), rho: new Float32Array([0.5]), cls: new Uint8Array([15]) }
    const A = { x: 0, y: 1, z: 2 }
    const sprite = (kind) => [{ id: `probe-${kind}`, kindId: kind, idBytes: Uint8Array.from({ length: 33 }, (_, i) => (i * 37) & 255), lights: 3, reachQ: 200, boidSeed: Uint8Array.from([1, 2, 3, 4]), side: 'blue', hardness: 7, hue: 128 }]
    const lists = {}
    P.at = () => { const t = (performance.now() - P.t0) / 1000; return P.W0.map((v, i) => v + P.V[i] * t) }
    window.__sprites.source = () => {
      const mesh = window.__scene.getObjectByName('sprite-lights')
      frame.count = P.on && mesh ? 1 : 0
      frame.sprites = lists[P.kind] ??= sprite(P.kind)
      if (!frame.count) return frame
      const s = window.__store.getState(), axes = s.axes(), cell = 2 ** s.scaleExp
      mesh.updateWorldMatrix(true, false)
      const inv = mesh.matrixWorld.clone().invert().elements
      const w = P.at()
      const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
      ;[axes.right, axes.up, axes.out].forEach((a, i) => { frame.centre[A[a.axis]] = (l[i] * a.dir + 0.5) * cell; frame.units[A[a.axis]] = (w[i] * a.dir * cell + 5000) * 65536 })
      frame.rho[0] = P.rho
      return frame
    }
    // A pass: along the camera's right at `speed` gibsons a second, `side` gibsons ahead at its closest, from `from` gibsons off.
    P.pass = (kind, speed, from, side) => {
      const c = window.__camera; c.updateMatrixWorld()
      const m = c.matrixWorld.elements
      const right = [m[0], m[1], m[2]], ahead = [-m[8], -m[9], -m[10]], eye = [m[12], m[13], m[14]]
      P.eye = eye
      P.W0 = [0, 1, 2].map((i) => eye[i] - right[i] * from + ahead[i] * side)
      P.V = right.map((v) => v * speed); P.t0 = performance.now(); P.kind = kind; P.on = true
    }
    P.read = () => {
      const w = P.at(), d = Math.hypot(w[0] - P.eye[0], w[1] - P.eye[1], w[2] - P.eye[2])
      let rms = null
      if (window.__tap) { const a = new Float32Array(window.__tap.fftSize); window.__tap.getFloatTimeDomainData(a); let s = 0; for (const v of a) s += v * v; rms = Math.sqrt(s / a.length) }
      const v = P.voices.find((x) => x.id === `probe-${P.kind}`)
      return { d: Math.max(0, d - P.rho), voices: P.voices.length, gain: v ? v.gain : 0, tail: v ? v.tail : false, rms }
    }
  })
  const state = await page.evaluate(async () => ({ main: (await import('/src/store/useTerrain.ts')).useTerrain.getState().active, audio: window.__tap?.context.state ?? 'none', scale: window.__store.getState().scaleExp }))
  console.log('state', JSON.stringify(state))
  check(state.main === true, 'in MAIN')
  const result = {}
  for (const [name, kind, speed, from, side] of [['slow', 'wire-jelly', 3, 60, 3], ['fast', 'seraph', 27, 110, 4]]) {
    await page.evaluate(([k, v, f, s]) => window.__probe.pass(k, v, f, s), [kind, speed, from, side])
    const rows = []
    const dur = (2 * from) / speed
    for (let t = 0; t < dur; t += 0.1) { const r = await page.evaluate(() => window.__probe.read()); rows.push({ t: +t.toFixed(1), ...r }); await sleep(100) }
    await page.evaluate(() => { window.__probe.on = false })
    await sleep(2500)
    result[name] = { kind, speed, from, side, rows }
    const at = (d) => { const near = rows.filter((r) => Math.abs(r.d - d) < Math.max(1.5, speed * 0.15)); return near.length ? Math.max(...near.map((r) => r.gain)) : null }
    const heardFrom = Math.max(0, ...rows.filter((r) => r.gain > 0).map((r) => r.d))
    console.log(name, `heard from ${heardFrom.toFixed(1)} g`, 'level at 32 g', at(32), 'at 64 g', at(64), 'touching', Math.max(...rows.map((r) => r.gain)).toFixed(3))
    if (name === 'slow') {
      check((at(32) ?? 0) > 0.35 * 0.35, 'slow sprite clearly heard at 32 g')
      check(heardFrom < 49.5, 'slow sprite silent past its 48 g edge')
    } else {
      check((at(64) ?? 0) > 0.35 * 0.35, 'fast sprite clearly heard at 64 g')
      check(heardFrom < 109.5, 'fast sprite silent past its 108 g edge')
    }
  }
  await page.screenshot({ path: `${OUT}/probe-412x915.png` })
  writeFileSync(`${OUT}/probe.json`, JSON.stringify(result))
} finally { await browser.close() }
console.log(fails.length ? `FAILED: ${fails.join('; ')}` : 'PASSED')
process.exit(fails.length ? 1 : 0)
