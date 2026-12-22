// A first landing in the middle of a fall. A throwaway branch's script, never merged.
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
 * It fails when the ship goes into a core, stops, never tops its own speed, or the view jumps between two frames.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import * as FS from 'node:fs'
if (process.env.BEFORE === '1') { const f = 'src/scene/Scene.tsx', was = FS.readFileSync(f, 'utf8'), cut = was.replace("{ trace('walk-in-place'); return }", '{ /* taken out */ }'); if (cut === was) throw new Error('nothing taken out'); FS.writeFileSync(f, cut); await new Promise((r) => setTimeout(r, 3000)) }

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
  await page.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ }
    window.__rigs = []; let rl; Object.defineProperty(window, '__rigLast', { configurable: true, get: () => rl, set: (v) => { rl = v; window.__rigs.push(v.branch) } })
    // The proof's answers, held back once asked.
    const W = window.Worker, kept = []
    window.Worker = class extends W { constructor(u, o) { super(u, o); if (/proof\.worker/.test(String(u))) this.addEventListener('message', (e) => { if (!window.__holdProof || e.again) return; e.stopImmediatePropagation(); kept.push([this, e.data]) }) } }
    window.__letGo = () => { window.__holdProof = false; const n = kept.length; for (const [w, data] of kept.splice(0)) { const e = new MessageEvent('message', { data }); e.again = true; w.dispatchEvent(e) } return n }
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
  await page.goto(`${URL}?ship=1&shipwells=${PULL ? 1 : 0}`)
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
  const seated = process.env.FOOT ? 'on foot' : await page.evaluate(async (SHIP) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(SHIP)
    if (i < 0) return `not on the bar: ${t.getState().inventory.hotbar.join()}`
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  }, SHIP)
  if (!process.env.FOOT) check('seated', /^(sailfin|skiff)$/.test(seated), seated)
  // Out in the open: the ground this page has made is cleared, only here, never saved or sent.
  await page.evaluate(async (JUMP) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (s && !JUMP) { for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768)); s.version++ }
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
  }, process.env.JUMP === '1')
  if (process.env.GRAV === '1') await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
  if (VIEW === 'behind') await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await page.waitForTimeout(6000)


  const FRAMES = Number(process.env.FRAMES ?? 560), MS = 50
  await page.evaluate(async (foot) => { window.__foot = foot; window.__hold(); await window.__held(); window.__rf = await import('/src/lib/renderFrame.ts')
    // The camera each frame is really drawn with.
    const sc = window.__scene, wasB = sc.onBeforeRender
    sc.onBeforeRender = function (gl, s, c, t) { if (c.isPerspectiveCamera && Math.abs(c.aspect - innerWidth / innerHeight) < 0.02) window.__eye = { a: window.__rf.committedAnchor(), p: c.position.toArray(), m: c.matrixWorldInverse.clone(), pr: c.projectionMatrix.clone(), look: [-c.matrixWorld.elements[8], -c.matrixWorld.elements[9], -c.matrixWorld.elements[10]] }; return wasB.call(this, gl, s, c, t) }; if (!foot) (await import('/src/store/useShip.ts')).setThrottle(9); const f = (await import('/src/store/walkFluid.ts')).fluidMotion(); window.__from = { ...(f?.anchor ?? (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor) } }, !!process.env.FOOT)
  if (process.env.FOOT) await page.keyboard.down('w')
  if (process.env.TURN) await page.evaluate(async (deg) => { const a = deg * Math.PI / 180; (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: Math.sin(a), y: 0, z: Math.cos(a) }); for (let i = 0; i < 20; i++) { window.__tick(16); await new Promise((r) => setTimeout(r, 30)) } }, Number(process.env.TURN))
  await page.evaluate(() => { window.__rigs.length = 0 })
  let was = null, bad2 = 0, worst = 0, worstNose = 0, landings = 0, top = 0, aloft = 0
  const T0 = Date.now(), FALL_AT = Number(process.env.FALL ?? 120)
  for (let i = 0; i < FRAMES; i++) {
    if (i === FALL_AT) await page.evaluate(() => { window.__holdProof = true })
    if (i === FALL_AT + Number(process.env.REL ?? 14)) console.log(`LET GO at ${i}: ${await page.evaluate(() => window.__letGo())} answers`)
    if (i === FALL_AT) await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setHardGravity(true); w.getState().setGravity(true); })
    const s = await page.evaluate(async (ms) => {
      window.__tick(ms)
      const [w, sh, fl, ey, cy, to, le] = await Promise.all(['/src/store/walkFluid.ts', window.__foot ? '/src/lib/walkEye.ts' : '/src/store/useShip.ts', window.__foot ? '/src/lib/walkEye.ts' : '/src/lib/ships/flight.ts', '/src/lib/walkEye.ts', '/src/store/useCyberspace.ts', '/src/store/useToast.ts', '/src/store/useTerrain.ts'].map((p) => import(/* @vite-ignore */ p)))
      const m = w.fluidMotion(), cs = cy.useCyberspace.getState(), o = window.__from, ax = ['x', 'y', 'z'], cam = window.__camera
      const k = (p) => (p ? ax.map((q) => Number(p[q] - o[q])) : null)
      const rf = await import('/src/lib/renderFrame.ts')
      const e = window.__eye, da = e?.a ?? cs.anchor, dk = k(da)
      const eyeReal = e ? [dk[0] + e.p[0], dk[1] + e.p[1], dk[2] - e.p[2]] : null
      const hull = window.__scene.getObjectByName('ship-outside'); let ship = null
      if (window.__foot && e) { const m2 = w.fluidMotion(); if (m2?.anchor) { const v = cam.position.clone(), R = ax.map((q) => Number(m2.anchor[q] - o[q]) + m2.offset[q] * m2.stepGibsons); v.set(R[0] - dk[0], R[1] - dk[1], dk[2] - R[2]); v.applyMatrix4(e.m); const depth = -v.z; v.applyMatrix4(e.pr); ship = [v.x, v.y, depth] } }
      if (hull && e) { const v = cam.position.clone(); hull.getWorldPosition(v); v.applyMatrix4(e.m); const depth = -v.z; v.applyMatrix4(e.pr); ship = [v.x, v.y, depth] }
      return { up: ey.walkFall.active ? ey.walkFall.offset : 0, genesis: cs.genesisId ? cs.genesisId.slice(0, 8) : '', real: m && m.anchor ? ax.map((q) => Number(m.anchor[q] - o[q]) + m.offset[q] * m.stepGibsons) : null, cursor: k(cs.cursor), head: k(cs.position), sceneAnchor: k(cs.anchor), chunk: ax.map((q) => Number(cs.cursor[q] & 255n)), cam: e ? e.p : [0, 0, 0], look: e ? e.look : [0, 0, 1], eyeReal, ship, drawnAnchor: dk, nose: ax.map((q) => ey.walkFacing.forward[q]), speed: fl.shipFlight?.speed ?? 30, step: sh.useShip?.getState().step ?? 0, seated: sh.useShip?.getState().seated?.id ?? null, scaleExp: cs.scaleExp, walking: cs.walking, plane: cs.plane, toast: to.useToast.getState().toast, terrain: le.useTerrain.getState().active }
    }, MS)
    const d = (a, b) => (a && b ? Math.hypot(...a.map((v, q) => v - b[q])) : -1)
    const ang = (a, b) => Math.acos(Math.min(1, a.reduce((t, v, q) => t + v * b[q], 0))) * 57.3
    if (was) {
      const went = d(s.real, was.real), nose = ang(s.nose, was.nose), look = ang(s.look, was.look), cam = d(s.cam, was.cam)
      const off = s.eyeReal && was.eyeReal ? d(s.eyeReal.map((v, q) => v - s.real[q]), was.eyeReal.map((v, q) => v - was.real[q])) : 0
      const slide = s.ship && was.ship ? Math.hypot(s.ship[0] - was.ship[0], s.ship[1] - was.ship[1]) + Math.abs(s.ship[2] - was.ship[2]) / 10 : 0
      const settled = String(s.head) !== String(was.head)
      top = Math.min(top, s.up); if (s.up !== 0) aloft++
      if (s.genesis !== was.genesis) console.log(`CHAIN ${i}: begins, ${was.up.toFixed(2)} then ${s.up.toFixed(2)} above the cursor`)
      if (settled) landings++
      if (i > 40) { worst = Math.max(worst, off); worstNose = Math.max(worstNose, nose) }
      if (settled || off > 0.5 || slide > 0.05) console.log(`EYE ${i} settled ${settled} eye against the ship moved ${off.toFixed(2)} gibsons, ship on screen ${was.ship?.map((v) => v.toFixed(2))} -> ${s.ship?.map((v) => v.toFixed(2))}, look turned ${look.toFixed(2)}, nose ${nose.toFixed(2)}, really moved ${went.toFixed(2)}, eye-ship ${s.eyeReal?.map((v, q) => (v - s.real[q]).toFixed(1))}`)
      const odd = went > s.speed * MS / 1000 * 1.5 + 0.3 || went < 0 || nose > 1 || look > 1 || s.scaleExp !== was.scaleExp || s.walking !== was.walking || s.seated !== was.seated || (s.toast?.id !== was.toast?.id)
      if (odd) { bad2++; console.log(`ODD ${i} (${((Date.now() - T0) / 1000).toFixed(0)} s real) moved ${went.toFixed(2)} nose ${nose.toFixed(1)} look ${look.toFixed(1)} cam ${cam.toFixed(2)}\n   before ${JSON.stringify(was)}\n   now    ${JSON.stringify(s)}`) }
      if (false) console.log(`scene moved only, frame ${i}: cam ${cam.toFixed(1)}, really ${went.toFixed(2)}, at ${s.real.map((v) => v.toFixed(1))}, chunk ${s.chunk}`)
    }
    if (i % 40 === 0) console.log(`${i} (${((Date.now() - T0) / 1000).toFixed(0)} s): real ${s.real?.map((v) => v.toFixed(1))} cam ${s.cam.map((v) => v.toFixed(1))} head ${s.head} sceneAnchor ${s.sceneAnchor} chunk ${s.chunk} ${s.speed.toFixed(1)} g/s`)
    if (s.real) was = s
    if (process.env.GAP) await page.waitForTimeout(Number(process.env.GAP))
    if (i % 200 > 195 || i % 200 < 10) await page.screenshot({ path: `${OUT}/f-${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 60, timeout: 120000 })
  }
  console.log(`RESULT ${VIEW} ${process.env.FOOT ? 'on foot' : SHIP}: ${landings} landings; the eye against you moved ${worst.toFixed(3)} at most in a frame, the nose ${worstNose.toFixed(2)} deg; odd ${bad2}; in the air ${aloft} frames, lowest ${top.toFixed(1)}; rig ${await page.evaluate(() => window.__rigs.join())}`)
} finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
