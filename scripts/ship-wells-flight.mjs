/**
 * ship-wells-flight.mjs - a ship flown past a small and a large gravity well in the app (store/shipWells.ts), as frames
 * for a clip. Software GL draws a frame or two a second, so the page's clock is held and moved one frame of the clip at a
 * time: the flight, the camera and the wells are exactly what a smooth screen shows.
 *
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here, nothing published.
 *
 *   node scripts/ship-wells-flight.mjs http://localhost:5392/ <out dir>
 *   VIEW=seat|behind  SIZE=phone|desktop  WELLS=small,large,middle,beside,huge  FPS=24  SHIP=1101 (the Sailfin; 1100 the Skiff)
 *
 * `beside` is no pass: the ship at rest beside a core of 32, looking at it. A frame where the eye or the nose moves out
 * of line is told in full, with the one before it: where the walk stood, its scale, what was said on the screen.
 *
 * STREAKS=1: every quarter second the streaks' widths as they are and as they were are measured, and the moment they
 * were widest kept as two pictures, before and after.
 *
 * It fails when the ship goes into a core, stops, never tops its own speed, the view jumps between two frames, or what
 * says you are pulled (the streaks, the chip's warning) is not on exactly while a well acts on the ship.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { streakWidths, wearStreaks } from './streakWidth.mjs'

const URL = process.argv[2] ?? 'http://localhost:5392/'
const OUT = process.argv[3] ?? 'ship-wells-flight'
const VIEW = process.env.VIEW ?? 'behind'
const PHONE = (process.env.SIZE ?? 'phone') === 'phone'
const FPS = Number(process.env.FPS ?? 24)
const SHIP = Number(process.env.SHIP ?? 1101)
/** Each pass: the well's cores, how far off the straight course passes it, how far short of it the clip begins, and its length. */
const PASSES = { small: { cores: 1, aim: 5, from: 62, s: 8 }, large: { cores: 16, aim: 25, from: 190, s: 13 }, middle: { cores: 1, aim: 0, from: 50, s: 7 }, beside: { cores: 32, aim: 0, from: 44, s: 4, rest: true }, huge: { cores: 32, aim: 46, from: 150, s: 9 } }
const WELLS = (process.env.WELLS ?? 'small,large').split(',')
/** LONG=14: every pass that many seconds. PULL=0: the wells drawn and not acting on the ship. FACES=1: the mirror's six faces too, as they are and with parts of the scene left out. */
const PULL = process.env.PULL !== '0'
if (process.env.LONG) for (const p of Object.values(PASSES)) if (!p.rest) p.s = Number(process.env.LONG)
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }

/** The six faces the well reflects, side by side, as they are and with one kind of thing left out of the scene at a time. */
async function faces(page, name) {
  for (const without of ['nothing', 'dots', 'nebulas', 'ship']) {
    const url = await page.evaluate(async (without) => {
      const L = (await import('/src/store/useLayers.ts')).useLayers, was = { dots: L.getState().dots, nebulas: L.getState().nebulas }
      if (without in was) L.setState({ [without]: false })
      const hull = window.__scene?.getObjectByName('ship-outside')
      if (without === 'ship' && hull) hull.visible = false
      // The mirror's target, seen as the renderer is given it.
      const gl = window.__gl, set = gl.setRenderTarget; let target = null
      gl.setRenderTarget = function (t, ...more) { if (t?.isWebGLCubeRenderTarget) target = t; return set.call(this, t, ...more) }
      for (let i = 0; i < 60; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 20)) }
      gl.setRenderTarget = set
      const well = (await import('/src/scene/wellMirror.ts')).mirrorWellsForTest().find((x) => x.shown)
      if (!target || target.texture !== well?.mat.uniforms.uRefl.value) return `no target: well ${!!well}, drawn to ${!!target}`
      const n = target.width, c = document.createElement('canvas'); c.width = 6 * n; c.height = n
      const g = c.getContext('2d'), half = target.texture.type !== 1009, buf = half ? new Uint16Array(4 * n * n) : new Uint8Array(4 * n * n)
      const f16 = (h) => { const e = (h >> 10) & 31, m = h & 1023; return (h & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)) }
      for (let f = 0; f < 6; f++) {
        gl.readRenderTargetPixels(target, 0, 0, n, n, buf, f)
        const px = g.createImageData(n, n)
        for (let i = 0; i < buf.length; i++) px.data[i] = i % 4 === 3 ? 255 : half ? 255 * Math.min(1, Math.max(0, f16(buf[i]))) ** (1 / 2.2) : buf[i]
        g.putImageData(px, f * n, 0)
      }
      L.setState(was); if (hull) hull.visible = true
      return c.toDataURL('image/png')
    }, without)
    if (!url.startsWith('data:')) { console.log(`faces without ${without}: ${url}`); continue }
    writeFileSync(`${OUT}/${VIEW}-${name}-faces-without-${without}.png`, Buffer.from(url.split(',')[1], 'base64'))
    await page.screenshot({ path: `${OUT}/${VIEW}-${name}-without-${without}.jpg`, type: 'jpeg', quality: 90, timeout: 120000 })
  }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const ctx = await browser.newContext(PHONE ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, false, 'blocked: shots'])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|WebGL/i.test(m.text())) console.log(`console: ${m.text().slice(0, 400)}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns, pull]) => {
    try { if (pull) localStorage.setItem('onosendai:ship-wells', '1'); localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ }
    // The page's clock, held once asked.
    const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window)
    const c = { held: false, now: 0, id: 1e9, q: new Map() }
    performance.now = () => (c.held ? c.now : real())
    window.requestAnimationFrame = (f) => { if (!c.held) return raf(f); c.q.set(++c.id, f); return c.id }
    window.cancelAnimationFrame = (id) => { if (!c.q.delete(id)) caf(id) }
    window.__hold = () => { if (!c.held) { c.now = real(); c.held = true } }
    // The frame already asked of the browser comes when it can: until it has, there is nothing to tick.
    window.__held = async () => { while (c.q.size === 0) await new Promise((r) => setTimeout(r, 50)) }
    window.__tick = (ms) => { c.now += ms; if (!c.held) return 0; const q = [...c.q.values()]; c.q.clear(); for (const f of q) f(c.now); return q.length }
  }, [pk, ns, PULL])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  })
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const seated = await page.evaluate(async (SHIP) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(SHIP)
    if (i < 0) return `not on the bar: ${t.getState().inventory.hotbar.join()}`
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  }, SHIP)
  check('seated', /^(sailfin|skiff)$/.test(seated), seated)
  // Out in the open: the ground this page has made is cleared, only here, never saved or sent.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (s) { for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768)); s.version++ }
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
  })
  if (VIEW === 'behind') await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await page.waitForTimeout(6000)

  for (const name of WELLS) {
    const P = PASSES[name]
    await page.evaluate(async ([P, name]) => {
      const { walkLookDirection } = await import('/src/store/walkFluid.ts')
      const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
      const { wellField } = await import('/src/store/wellHold.ts')
      const G = (await import('/src/store/useGravityWells.ts')).useGravityWells
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
      // The turn is taken in the rig's next frames, which a held clock draws only when asked.
      for (let i = 0; i < 30; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 100)) }
      const d = walkLookDirection(), f = d.forward, r = d.right
      if (f.z < 0.99) throw new Error(`not facing straight ahead: ${JSON.stringify(f)}`)
      const c = (k) => BigInt(Math.round(f[k] * P.from + r[k] * P.aim))
      const at = { x: cs.cursor.x + c('x'), y: cs.cursor.y, z: cs.cursor.z + c('z') }
      const w = { at, plane: cs.plane, cores: P.cores, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'clip', id: name }
      const keep = () => {
        wellField.set([{ key: `${placementKey(w)}|1`, at, plane: cs.plane, cores: P.cores, strength: 1, instant: true }], performance.now())
        if (G.getState().owners[0]?.wells[0] !== w) G.setState((s) => ({ owners: [{ owner: 'clip', wells: [w] }], version: s.version + 1 }))
      }
      clearInterval(window.__keep); keep(); window.__keep = setInterval(keep, 50)
      window.__well = { at, core: P.cores }
    }, [P, name])
    await page.waitForTimeout(4000)
    // Already cruising as the clip begins.
    await page.evaluate(async (rest) => {
      window.__hold(); await window.__held(); if (!rest) (await import('/src/store/useShip.ts')).setThrottle(9)
    }, !!P.rest)
    let told = 0, drawn = 0, wrong = 0, wide = null, widest = 0, over = 0, streaks = 0
    let near = Infinity, top = 0, low = Infinity, jump = 0, step = 0, was = null, hop = 0, from = null
    const n = Math.round(P.s * FPS)
    for (let i = -Math.round(1.2 * FPS); i < n; i++) {
      const s = await page.evaluate(async (ms) => {
        window.__tick(ms)
        const mir = await import('/src/scene/wellMirror.ts')
        const well = mir.mirrorWellsForTest().find((x) => x.shown), cam = window.__camera
        const eye = well && cam ? ['x', 'y', 'z'].map((k) => (cam.position[k] - well.centre[k]) / well.rc * window.__well.core) : null
        const mirror = { on: well ? +well.mat.uniforms.uReflOn.value.toFixed(2) : -1, marks: well?.mat.uniforms.uDetail?.value ?? -1, eye }
        const [w, sh, fl, ey, cw] = await Promise.all(['/src/store/walkFluid.ts', '/src/store/useShip.ts', '/src/lib/ships/flight.ts', '/src/lib/walkEye.ts', '/src/store/shipWells.ts'].map((p) => import(/* @vite-ignore */ p)))
        const m = w.fluidMotion(), a = window.__well.at
        const off = ['x', 'y', 'z'].map((k) => Number(m.anchor[k] - a[k]) + m.offset[k] * m.stepGibsons)
        return { d: Math.hypot(...off), off, speed: fl.shipFlight.speed, asked: fl.shipFlight.asked, state: await (async () => {
          const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), k = (p) => (p ? ['x', 'y', 'z'].map((q) => Number(p[q] - a[q])) : null)
          const fw = (await import('/src/store/fluidSwitch.ts').catch(() => ({}))).useFluidWalk?.getState()
          return { cursor: k(cs.cursor), proven: k(cs.position), sceneAnchor: k(cs.anchor), scaleExp: cs.scaleExp, walking: cs.walking, status: cs.status, plane: cs.plane, camera: cam?.position.toArray().map((v) => +v.toFixed(2)), centre: well?.centre.toArray().map((v) => +v.toFixed(2)), shown: !!well, fluid: fw && { on: fw.on, paused: fw.paused }, toast: (await import('/src/store/useToast.ts')).useToast.getState().toast, seated: sh.useShip.getState().seated?.id ?? null }
        })(), step: sh.useShip.getState().step, lent: cw.lentNow(), pulled: (await import('/src/store/wellHold.ts')).wellHold.ship, warned: (await import('/src/store/wellPull.ts')).useWellPull.getState().warned.size > 0, streaks: !!window.__scene?.getObjectByName('well-current')?.visible, mirror, f: ey.walkFacing.forward, r: ey.walkFacing.right }
      }, 1000 / FPS)
      if (i < 0) continue
      const turn = was ? Math.max(...['f', 'r'].map((k) => Math.acos(Math.min(1, s[k].x * was[k].x + s[k].y * was[k].y + s[k].z * was[k].z)))) * 57.2958 * FPS : 0
      const within = s.d < 32 * P.cores - 1
      if (s.pulled) told++
      if (s.streaks) drawn++
      if (!P.rest && (s.pulled !== (PULL && within) && Math.abs(s.d - 32 * P.cores) > 3 || (s.pulled && !s.warned))) wrong++
      near = Math.min(near, s.d); top = Math.max(top, s.speed); low = Math.min(low, s.speed); jump = Math.max(jump, turn); step = Math.max(step, s.step)
      // How far the eye went this frame against the frame before: a hitch or a hop shows as a step out of line.
      const went = was?.mirror.eye && s.mirror.eye ? Math.hypot(...s.mirror.eye.map((v, k) => v - was.mirror.eye[k])) : 0
      if (was?.went > 0) hop = Math.max(hop, Math.abs(went - was.went))
      if (was && (Math.abs(went - was.went) > 1 && was.went > 0 || turn > 200)) for (const [t, x] of [['before', was], ['now', s]]) console.log(`OUT OF LINE ${name} frame ${i} ${t}: turning ${turn.toFixed(0)} deg/s, eye ${went.toFixed(1)}, off ${x.off.map((v) => v.toFixed(1))}, nose ${['x', 'y', 'z'].map((k) => x.f[k].toFixed(2))} ${JSON.stringify(x.state)}`)
      s.went = went; from ??= s; was = s
      if (i % Math.round(FPS / 2) === 0) console.log(`${name} ${(i / FPS).toFixed(1)} s: ${s.d.toFixed(1)} from the middle, ${s.speed.toFixed(1)} g/s, lent ${s.lent.toFixed(1)}, turning ${turn.toFixed(0)} deg/s, throttle ${s.step}, eye ${s.went.toFixed(2)} a frame, mirror ${s.mirror.on}, marks ${s.mirror.marks}`)
      if (process.env.STREAKS === '1' && s.streaks && i % Math.round(FPS / 4) === 0) {
        const again = async (before) => { await wearStreaks(page, before); await page.evaluate(() => window.__tick(0)); return streakWidths(page) }
        const old = await again(true), wider = old.widest > (wide?.old.widest ?? 0)
        if (wider) { await page.evaluate(() => window.__tick(0)); await page.screenshot({ path: `${OUT}/streaks-${VIEW}-${name}-before.png`, timeout: 120000 }) }
        const now = await again(false)
        if (wider) { wide = { old, now }; await page.evaluate(() => window.__tick(0)); await page.screenshot({ path: `${OUT}/streaks-${VIEW}-${name}-after.png`, timeout: 120000 }) }
        widest = Math.max(widest, now.widest); over += now.over; streaks += now.n
        console.log(`streaks ${name} ${(i / FPS).toFixed(2)} s: before ${JSON.stringify(old)}, now ${JSON.stringify(now)}`)
      }
      await page.screenshot({ path: `${OUT}/${VIEW}-${name}-${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 88, timeout: 120000 })
    }
    console.log(`${name}: the eye's step from one frame to the next changed by ${hop.toFixed(2)} gibsons at most`)
    if (P.rest && process.env.FACES === '1') await faces(page, name)
    if (P.rest) {
      check(`${name}: it stays where it rests`, Math.hypot(...was.off.map((v, k) => v - from.off[k])) < 0.05 && top < 0.05, `${near.toFixed(2)} from the middle, ${top.toFixed(2)} g/s`)
      check(`${name}: the view never moves`, jump < 1, `fastest ${jump.toFixed(1)} deg/s`)
    }
    const asked = await page.evaluate(async () => (await import('/src/store/useShip.ts')).useShip.getState().seated?.steps.at(-1) ?? 0)
    if (!P.rest) check(`${name}: outside the core`, near >= P.cores + 1.9, `closest ${near.toFixed(1)}`)
    if (!P.rest) check(`${name}: thrown past the throttle's speed`, top > asked + 5, `${top.toFixed(1)} over ${asked}`)
    if (!P.rest) check(`${name}: never slowed`, low > asked * 0.9 && step > 0, low.toFixed(1))
    if (!P.rest) check(`${name}: said to be pulled exactly while it is`, wrong === 0 && (!PULL || (told > 0 && drawn > 0)), `${told} frames told, ${drawn} with streaks, ${wrong} wrong`)
    if (!P.rest) check(`${name}: the view never jumps`, jump < 200, `fastest ${jump.toFixed(0)} deg/s`)
    if (process.env.STREAKS === '1' && !P.rest) check(`${name}: no streak over three pixels wide`, streaks > 0 && over === 0, `widest ${widest} of ${streaks} measured, ${over} over`)
    // The next pass from a stop, time running again.
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).allStop(); for (let i = 0; i < 40; i++) window.__tick(33) })
    if (name !== WELLS.at(-1)) {
      await page.evaluate(() => { clearInterval(window.__keep) })
      await page.evaluate(async () => { (await import('/src/store/useGravityWells.ts')).useGravityWells.setState({ owners: [] }); (await import('/src/store/wellHold.ts')).wellField.set([], performance.now(), true); for (let i = 0; i < 120; i++) window.__tick(33) })
    }
  }
} finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
