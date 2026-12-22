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
 * `beside` is no pass: the ship at rest beside a core of 32, looking at it. Each frame also says what the well reflects:
 * how strongly, and how many parts of the ship, its cockpit and your avatar the mirror's own views drew.
 *
 * It fails when the ship goes into a core, stops, never tops its own speed, or the view jumps between two frames.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5392/'
const OUT = process.argv[3] ?? 'ship-wells-flight'
const VIEW = process.env.VIEW ?? 'behind'
const PHONE = (process.env.SIZE ?? 'phone') === 'phone'
const FPS = Number(process.env.FPS ?? 24)
const SHIP = Number(process.env.SHIP ?? 1101)
/** Each pass: the well's cores, how far off the straight course passes it, how far short of it the clip begins, and its length. */
const PASSES = { small: { cores: 1, aim: 5, from: 62, s: 8 }, large: { cores: 16, aim: 25, from: 190, s: 13 }, middle: { cores: 1, aim: 0, from: 50, s: 7 }, beside: { cores: 32, aim: 0, from: 44, s: 4, rest: true }, huge: { cores: 32, aim: 46, from: 150, s: 9 } }
const WELLS = (process.env.WELLS ?? 'small,large').split(',')
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }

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
  await page.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ }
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
  }, [pk, ns])
  await page.goto(`${URL}?ship=1&shipwells=1`)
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
      // What a mirror's view draws, told by its camera: any that is not the eye's.
      const seen = window.__seen = { ship: 0, cockpit: 0, avatar: 0 }
      window.__watch = () => window.__scene?.traverse((o) => {
        if (!o.isMesh || o.__watched) return
        let what = null
        for (let p = o; p; p = p.parent) { if (p.name === 'ship-outside') what = 'ship'; else if (/cockpit/i.test(p.name)) what = 'cockpit'; else if (!p.visible && !what && o.getWorldPosition(window.__camera.position.clone()).distanceTo(window.__camera.position) < 3) what = 'avatar' }
        if (!what) return
        o.__watched = true
        const was = o.onBeforeRender
        o.onBeforeRender = function (gl, sc, cam, ...more) { if (cam !== window.__camera && Math.abs(cam.fov - 90) < 0.01 && cam.aspect === 1) seen[what]++; return was.call(this, gl, sc, cam, ...more) }
      })
    }, !!P.rest)
    let near = Infinity, top = 0, low = Infinity, jump = 0, step = 0, was = null, hop = 0, drawn = { ship: 0, cockpit: 0, avatar: 0 }, from = null
    const n = Math.round(P.s * FPS)
    for (let i = -Math.round(1.2 * FPS); i < n; i++) {
      const s = await page.evaluate(async (ms) => {
        window.__watch()
        Object.assign(window.__seen, { ship: 0, cockpit: 0, avatar: 0 })
        window.__tick(ms)
        const mir = await import('/src/scene/wellMirror.ts')
        const well = mir.mirrorWellsForTest().find((x) => x.shown), cam = window.__camera
        const eye = well && cam ? ['x', 'y', 'z'].map((k) => (cam.position[k] - well.centre[k]) / well.rc * window.__well.core) : null
        const mirror = { on: well ? +well.mat.uniforms.uReflOn.value.toFixed(2) : -1, marks: well?.mat.uniforms.uDetail?.value ?? -1, seen: { ...window.__seen }, eye }
        const [w, sh, fl, ey, cw] = await Promise.all(['/src/store/walkFluid.ts', '/src/store/useShip.ts', '/src/lib/ships/flight.ts', '/src/lib/walkEye.ts', '/src/store/shipWells.ts'].map((p) => import(/* @vite-ignore */ p)))
        const m = w.fluidMotion(), a = window.__well.at
        const off = ['x', 'y', 'z'].map((k) => Number(m.anchor[k] - a[k]) + m.offset[k] * m.stepGibsons)
        return { d: Math.hypot(...off), off, speed: fl.shipFlight.speed, asked: fl.shipFlight.asked, step: sh.useShip.getState().step, lent: cw.lentNow(), mirror, f: ey.walkFacing.forward, r: ey.walkFacing.right }
      }, 1000 / FPS)
      if (i < 0) continue
      const turn = was ? Math.max(...['f', 'r'].map((k) => Math.acos(Math.min(1, s[k].x * was[k].x + s[k].y * was[k].y + s[k].z * was[k].z)))) * 57.2958 * FPS : 0
      near = Math.min(near, s.d); top = Math.max(top, s.speed); low = Math.min(low, s.speed); jump = Math.max(jump, turn); step = Math.max(step, s.step)
      for (const k in drawn) drawn[k] += s.mirror.seen[k]
      // How far the eye went this frame against the frame before: a hitch or a hop shows as a step out of line.
      const went = was?.mirror.eye && s.mirror.eye ? Math.hypot(...s.mirror.eye.map((v, k) => v - was.mirror.eye[k])) : 0
      if (was?.went > 0) hop = Math.max(hop, Math.abs(went - was.went))
      s.went = went; from ??= s; was = s
      if (i % Math.round(FPS / 2) === 0) console.log(`${name} ${(i / FPS).toFixed(1)} s: ${s.d.toFixed(1)} from the middle, ${s.speed.toFixed(1)} g/s, lent ${s.lent.toFixed(1)}, turning ${turn.toFixed(0)} deg/s, throttle ${s.step}, eye ${s.went.toFixed(2)} a frame, mirror ${s.mirror.on} ${JSON.stringify(s.mirror.seen)}, marks ${s.mirror.marks}`)
      await page.screenshot({ path: `${OUT}/${VIEW}-${name}-${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 88, timeout: 120000 })
    }
    console.log(`${name}: in the mirror's views over the whole of it ${JSON.stringify(drawn)}; the eye's step from one frame to the next changed by ${hop.toFixed(2)} gibsons at most`)
    if (P.rest) {
      check(`${name}: it stays where it rests`, Math.hypot(...was.off.map((v, k) => v - from.off[k])) < 0.05 && top < 0.05, `${near.toFixed(2)} from the middle, ${top.toFixed(2)} g/s`)
      check(`${name}: the view never moves`, jump < 1, `fastest ${jump.toFixed(1)} deg/s`)
    }
    const asked = await page.evaluate(async () => (await import('/src/store/useShip.ts')).useShip.getState().seated?.steps.at(-1) ?? 0)
    if (!P.rest) check(`${name}: outside the core`, near >= P.cores + 1.9, `closest ${near.toFixed(1)}`)
    if (!P.rest) check(`${name}: thrown past the throttle's speed`, top > asked + 5, `${top.toFixed(1)} over ${asked}`)
    if (!P.rest) check(`${name}: never slowed`, low > asked * 0.9 && step > 0, low.toFixed(1))
    if (!P.rest) check(`${name}: the view never jumps`, jump < 200, `fastest ${jump.toFixed(0)} deg/s`)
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
