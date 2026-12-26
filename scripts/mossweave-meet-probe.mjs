/**
 * mossweave-meet-probe.mjs: meeting a Mossweave wall on foot (on for everyone, nothing asked in the address), frame by frame. The owner,
 * 2026-12-26, on his phone: "walking face first into a mossweave isn't smooth. i feel like the camera freaks out because
 * of the collision. same with strafing sideways into the wall".
 *
 * Four meetings with a tall Mossweave wall: face first and strafing sideways, from a rock floor and from a Mossweave
 * floor. The page's clock is stepped a sixtieth of a second at a time (a runner draws about a frame a second, and the
 * turn is half a second long), and after every frame this reads where the camera looks and which way is up for it (in
 * the world's own axes, whatever the view), where the eye is from the walker's point, the walk's smooth position, and
 * whether the wall has you. Checked: the view turned once; the camera's up comes round one way only, with no step back
 * and no jump; the walker is not stopped dead on the way.
 *
 *   node scripts/mossweave-meet-probe.mjs http://localhost:5341 <out dir>      TRACE=1 prints every frame
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-meet-probe'
mkdirSync(OUT, { recursive: true })
// W=390 is the phone size the before and after pictures are asked at; with nothing asked, 1440 and 412 as ever.
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 412, h: 915, touch: true }, { w: 390, h: 844, touch: true }].filter((s) => (process.env.W ? Number(process.env.W) === s.w : s.w !== 390))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
const bad = []
const check = (s, what, ok, got) => { console.log(`${s} ${ok ? 'ok' : 'WRONG'}: ${what}${got === undefined ? '' : ` (${JSON.stringify(got)})`}`); if (!ok) bad.push(`${s} ${what}`) }
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => { console.log(`${s} page error: ${e.message}`); bad.push(`${s} page error`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { console.log(`${s} console: ${m.text().slice(0, 600)}`); bad.push(`${s} shader error`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}-${s}.png` }); console.log(`${s} ${name}`) }
  // The page's clock can be stepped (the meetings below); until it is paused it runs as ever.
  await page.clock.install()
  await page.goto(`${BASE}/`)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  // Asked until the terrain is there: a slow machine takes its time to open.
  for (let i = 0; i < 30; i++) {
    // Already in the mode with no terrain yet (its opening gave up on a slow start): the terrain's own opening, asked again.
    await page.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
    await page.waitForTimeout(4000)
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
    console.log(`${s} waiting for the terrain (${i + 1})`)
  }
  await page.waitForTimeout(3000)
  // Open air all round, yours to build in.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
  })
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; for (const [id, n] of (await import('/src/lib/materials/materialGrant.ts')).KIT) t.getState().carry(id, n) })
  await page.waitForTimeout(6000)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(4, 60); (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }) })
  const place = (blocks) => page.evaluate(async (blocks) => {
    const t = await import('/src/store/useTerrain.ts')
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    const st = () => t.useTerrain.getState()
    let n = 0
    for (const [x, y, z, id] of blocks) {
      if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
      st().selectSlot(st().inventory.hotbar.indexOf(id))
      if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
    }
    return n
  }, blocks)
  // Turn the view as a drag on the scene does, by CSS pixels, and wait for it to settle.
  // Waited for by the page's own frames, not by the clock: on a slow runner a second and a half was once not the whole of
  // the look's eased turn, the key found by trying was W again, and the walker went off the floor (run 51916422825).
  const drag = async (dx, dy) => {
    await page.evaluate(async ([dx, dy]) => (await import('/src/lib/walkLook.ts')).walkLookBy(dx, dy), [dx, dy])
    return page.evaluate(async () => {
      const cam = window.__camera, f = new cam.position.constructor(), was = new cam.position.constructor()
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      let same = 0, frames = 0
      for (const t0 = performance.now(); (same < 8 || frames < 20) && performance.now() - t0 < 120000; frames++) { await frame(); f.set(0, 0, -1).applyQuaternion(cam.quaternion); same = f.distanceTo(was) < 1e-5 ? same + 1 : 0; was.copy(f) }
      // And the look in the world's own axes (the view times the camera), with the axes the walk's keys go by: a key
      // that walks another way than the look says so here.
      const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), ax = c.axes(), wl = f.clone().applyQuaternion(c.view)
      const nm = (a) => `${a.dir > 0 ? '+' : '-'}${a.axis}`
      return { rested: same >= 8, frames, looks: [f.x, f.y, f.z].map((n) => Math.round(n * 1000) / 1000), inWorld: [wl.x, wl.y, wl.z].map((n) => Math.round(n * 1000) / 1000), axes: `right ${nm(ax.right)} up ${nm(ax.up)} out ${nm(ax.out)}` }
    })
  }
  // In degrees, the same turn on every screen: a drag across the whole width is a full turn (lib/walkLook.ts).
  // A look that never came to rest in the time it had is a setup that failed, and is said so: at 390 once it had ten
  // frames in thirty seconds, the walk still faced the old way, and the key found for the strafe was W (run 51935376683).
  const look = async (right, down) => { const l = await drag((right * size.w) / 360, (down * size.w) / 360); console.log(`${s} looked ${right} right, ${down} down: ${JSON.stringify(l)}`); if (!l.rested) check(s, `the look came to rest after turning ${right} right, ${down} down`, false, l); return l }
  const quiet = () => page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }))


  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 600); t.carry(1, 1200) })
  const scene = []
  // A rock floor with a patch of Mossweave in it (x 4 to 8, z 0 to 3), and a tall Mossweave wall along it (z 4), fourteen high.
  for (let z = -4; z <= 6; z++) for (let x = -10; x <= 10; x++) scene.push([x, -1, z, x >= 4 && x <= 8 && z >= 0 && z <= 3 ? 71 : 1])
  for (let y = 0; y <= 13; y++) for (let x = -8; x <= 8; x++) scene.push([x, y, 4, 71])
  // The click that gives the scene the keys, while the field is still empty: a click on the scene takes the block under
  // it. Made once the wall stood, at 412 with the look 15 degrees down it took the wall's block at (-1, 3, 4), the walker
  // went through the hole and off the floor (run 51935236277; shown again by hand, 2026-12-26).
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})
  await page.waitForTimeout(1500)
  const built = await place(scene)
  check(s, 'the scene was built', built === scene.length, { built, of: scene.length })
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(Math.max(0, inv.hotbar.indexOf(1000))) })
  await page.waitForTimeout(5000)
  await quiet()
  const state = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const at = t.offsetOf(t.terrainSession, t.headNow()).map(Number)
    const shown = (el) => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0
    const pad = document.querySelector('.walkside .touchpad__key--down'), chip = document.querySelector('.terrain-gravity')
    const face = shown(pad) ? pad.querySelector('.touchpad__sub')?.textContent ?? null : shown(chip) ? chip.querySelector('.terrain-gravity__word')?.textContent ?? null : null
    const w = await import('/src/store/useWalk.ts'), f = w.fallState()
    const d = w.walkDown()
    const up = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().axes().up
    // The walker's own place: its cell and how far it stands from the cell's middle (store/walkFluid.ts). The cell
    // alone names the same place two ways (cell 1 and 0.268 on, or cell 2 and 0.732 back).
    const fr = (await import('/src/store/walkFluid.ts')).fluidState().frac
    return { exact: [at[0] + fr.x, at[1] + fr.y, at[2] + fr.z], caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, gravity: w.useWalk.getState().gravity, face, at, air: f !== null || w.useWalk.getState().falling, down: `${d.dir > 0 ? '+' : '-'}${d.axis}`, up: `${up.dir > 0 ? '+' : '-'}${up.axis}` }
  })
  const start = (await state()).at
  const rel = (st) => [st.at[0] - start[0], st.at[1] - start[1], st.at[2] - start[2]]
  const exact = (st) => st.exact.map((n, i) => Math.round((n - start[i]) * 1000) / 1000)
  // The wall's blocks that are no longer Mossweave, by where they are from the start: a meeting with a wall that has a
  // hole in it is no meeting (at 412 once the walker went through one three blocks up, down the far side and off the
  // floor: run 51935236277). Said at each step of the setup, so the step that made the hole is named.
  const holes = () => page.evaluate(async (start) => {
    const t = await import('/src/store/useTerrain.ts'), w = t.terrainSession.world, out = []
    for (let y = 0; y <= 13; y++) for (let x = -8; x <= 8; x++) if (w.blockCs(start[0] + x, start[1] + y, start[2] + 4) !== 71) out.push([x, y, 4])
    return out
  }, start)
  let holed = ''
  const whole = async (step) => { const h = JSON.stringify(await holes()); if (h !== holed) console.log(`${s} the wall after ${step}: ${h === '[]' ? 'whole' : 'not Mossweave at ' + h}`); holed = h; return h === '[]' }
  await whole('the scene was built')
  const walk = async (key, done, most = 90) => { let st = await state(); for (let i = 0; i < most && !done(st); i++) { await page.keyboard.down(key); await page.waitForTimeout(90); await page.keyboard.up(key); await page.waitForTimeout(260); st = await state() } return st }
  const until = async (done, ms = 10000) => { let x = await state(); for (let t = 0; t < ms && !done(x); t += 50) { await page.waitForTimeout(50); x = await state() } return x }
  const landed = async () => { await until((x) => !x.air); await page.waitForTimeout(1200); return state() }
  // Standing still, by the page's own frames: on a slow machine a walk still gliding carries a jump off where it began
  // (a frame can be seconds long there, and a wait by the clock may be less than one of them).
  const still = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), fl = await import('/src/store/walkFluid.ts'), w = await import('/src/store/useWalk.ts')
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const now = () => { const m = fl.fluidMotion(), v = m.velocity; return `${t.offsetOf(t.terrainSession, t.headNow()).join(',')} ${Math.hypot(v.x, v.y, v.z) < 1e-3 ? 'rest' : 'moving'} ${w.fallState() || w.useWalk.getState().falling ? 'air' : 'down'}` }
    let same = 0, was = '', frames = 0
    for (const t0 = performance.now(); same < 4 && performance.now() - t0 < 30000; frames++) { await frame(); const is = now(); same = is === was && is.endsWith('rest down') ? same + 1 : 0; was = is }
    return { still: same >= 4, frames, was }
  })
  // Let go and brought down: the let-go seen, the fall seen to begin (a slow machine takes a moment), then the landing.
  const broughtDown = async () => { await until((x) => !x.caught && x.up === '+y', 5000); await until((x) => x.air, 3000); return landed() }
  const walls = (on) => page.evaluate(async (on) => (await import('/src/lib/materials/mossWalls.ts')).setMossWallsForTest(on), on)
  // Which key walks which way is found by trying: the view starts as the page has it, and the jumps across turn it about.
  // By the walker's exact place, not its cell: the cell alone read 1, 2, 1 for one place a quarter of a block past a
  // cell's edge, and S, which walked straight back from the look, was taken for the key that walks at the wall (run
  // 51943554410: the look 1,0,0 and the walk -9.5,0,0 on every frame). Each key's move is said, so a miss names itself.
  const keyTo = async (axis, sign) => {
    for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
      // A press at a time until it has gone a block any way: a key that goes another way is not walked far along it.
      const p0 = exact(await state())
      const p1 = exact(await walk(key, (x) => exact(x).some((v, i) => Math.abs(v - p0[i]) >= 1), 10))
      await still()
      const moved = p1.map((v, i) => Math.round((v - p0[i]) * 1000) / 1000), most = Math.max(...moved.map(Math.abs))
      console.log(`${s} key ${key} walked ${JSON.stringify(moved)} (asked: ${sign > 0 ? '+' : '-'}${'xyz'[axis]})`)
      if (moved[axis] * sign >= 0.5 && Math.abs(moved[axis]) === most) return key
    }
    return null
  }
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false }) })
  await page.waitForTimeout(2500)
  await whole('gravity and the fluid walk were set')

  // Every sound asked for, by name: the real call still runs.
  await page.evaluate(async () => { const m = await import('/src/lib/sfx.ts'); window.__played = []; const real = m.sfx.play; m.sfx.play = (name, ...rest) => { window.__played.push(name); return real(name, ...rest) } })
  const played = async () => { const p = await page.evaluate(() => window.__played.splice(0).filter((n) => n.startsWith('moss'))); return p }
  // The button that reads GRAVITY or CAUGHT on this screen, its vines and its colours.
  const button = () => page.evaluate(() => {
    const shown = (el) => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0
    const pad = document.querySelector('.walkside .touchpad__key--down'), chip = document.querySelector('.terrain-gravity')
    const b = shown(pad) ? pad : shown(chip) ? chip : null
    if (!b) return null
    const v = b.querySelector('.mossvines'), r = b.getBoundingClientRect(), stem = v?.querySelector('.mossvines__stem')
    const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number)
    return { vines: !!v, grown: !!v?.classList.contains('is-on'), stems: v ? v.querySelectorAll('.mossvines__stem').length : 0, leaves: v ? v.querySelectorAll('.mossvines__leaf').length : 0, drawn: stem ? parseFloat(getComputedStyle(stem).strokeDashoffset) : null, fill: rgb(getComputedStyle(b).backgroundColor), ink: rgb(getComputedStyle(b).color), box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10) }
  })
  const near = async (name) => { const b = await button(); if (!b) return; const pad = 26, [x, y, w, h] = b.box; await page.screenshot({ path: `${OUT}/${name}-${s}.png`, clip: { x: Math.max(0, x - pad), y: Math.max(0, y - pad), width: w + 2 * pad, height: h + 2 * pad } }); console.log(`${s} ${name}`) }
  const darkGreen = (b) => b && b.fill.length >= 3 && b.fill[1] > b.fill[0] * 2 && b.fill[1] > b.fill[2] && b.fill[1] < 110 && b.ink[0] > 240 && b.ink[1] > 240 && b.ink[2] > 240
  // The button once its growing or going back is done: that is 0.6 s of the page's own frames, longer by the clock on a slow machine.
  const grownDark = (b) => b && b.grown && b.drawn === 0 && darkGreen(b)
  const plainAgain = (b) => b && !b.grown && b.drawn === 1 && !darkGreen(b)
  const settledButton = async (done) => { let b = await button(); for (let i = 0; i < 40 && !done(b); i++) { await page.waitForTimeout(250); b = await button() } return b }

  // After every frame the page draws: the camera in the world's own axes (the view times the camera, so a view that
  // turns the world at once leaves these as they were), the eye from the walker's point, and the walk.
  await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const w = await import('/src/store/useWalk.ts'), fl = await import('/src/store/walkFluid.ts'), m = await import('/src/store/mossCaught.ts'), wh = await import('/src/store/walkHold.ts')
    const eye = await import('/src/lib/walkEye.ts'), mw = await import('/src/lib/materials/mossWalls.ts'), t = await import('/src/store/useTerrain.ts')
    const cam = window.__camera, Q = cam.quaternion.constructor, V3 = cam.position.constructor
    const q = new Q(), f = new V3(), u = new V3(), r = new V3(), left = new Q()
    const r3 = (n) => Math.round(n * 1000) / 1000
    const v3 = (v) => [r3(v.x), r3(v.y), r3(v.z)]
    const r6 = (n) => Math.round(n * 1e6) / 1e6
    const v6 = (v) => [r6(v.x), r6(v.y), r6(v.z)]
    // What is drawn, whatever the view and the rig say: where the things of the scene stand as the camera sees them,
    // by the matrices the frame was drawn with. A thing that jumps here jumped on screen. Where it stands, not how it
    // is turned: a model that keeps itself upright on screen (the spawn marker, a beacon) turns in place when the view
    // does, as it always has.
    const root = window.__scene
    let seen = null
    const inv = cam.matrixWorld.clone(), p = new V3()
    const drawn = () => {
      // Listed anew for each meeting.
      if (!seen || seen.length === 0 || window.__meet.rows.length === 0) { seen = []; root.traverse((o) => { if ((o.isMesh || o.isInstancedMesh || o.isLineSegments || o.isPoints) && o.visible && seen.length < 60) seen.push(o) }) }
      inv.copy(cam.matrixWorld).invert()
      // Only what is drawn: a thing hidden, or under a hidden group, is nowhere on screen.
      // And only what is in the scene: a mesh the terrain has since built anew is out of it, its place never set
      // again, and it read as a jump on the frame the view turned (the runner, 2026-12-26, at 412: a chunk's mesh
      // listed for the first meeting, replaced before the second).
      return seen.map((o) => { let q = o; for (; ; q = q.parent) { if (!q.visible) return null; if (!q.parent) break } if (q !== root) return null; p.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv); return v3(p) })
    }
    // And how each is turned, as the camera sees it: its own right and up, in the camera's space. A thing that keeps
    // itself upright in the scene's space (the spawn marker, a beacon) turns in place on the frame the view turns,
    // where it stands or not: that is a snap on screen too, and where it stands does not show it.
    const mm = new cam.matrixWorld.constructor(), ax = new V3(), ay = new V3()
    const turned = () => seen.map((o) => { let q = o; for (; ; q = q.parent) { if (!q.visible) return null; if (!q.parent) break } if (q !== root) return null; mm.multiplyMatrices(inv, o.matrixWorld); ax.setFromMatrixColumn(mm, 0).normalize(); ay.setFromMatrixColumn(mm, 1).normalize(); return [r3(ax.x), r3(ax.y), r3(ax.z), r3(ay.x), r3(ay.y), r3(ay.z)] })
    // Where the camera is in the terrain's own space (a chunk's mesh, which nothing turns or moves but the walk): how
    // far the eye went through the world in a frame, whatever the view and the rig say.
    let ground = null
    // The room boxes (scene/Rooms.tsx), each where it stands in the terrain's own space, with its side: for the rule
    // below that tells a box laid about the next room from a jump.
    const roomsIn = () => { if (!ground?.parent) return null; mm.copy(ground.matrixWorld).invert(); const unit = ground.matrixWorld.getMaxScaleOnAxis() || 1; return seen.map((o) => (o.parent?.name === 'rooms' ? (p.setFromMatrixPosition(o.matrixWorld).applyMatrix4(mm), [r3(p.x), r3(p.y), r3(p.z), r3(Math.max(o.scale.x, o.scale.y, o.scale.z) / unit), ground.id]) : null)) }
    const inWorld = () => { if (!ground?.parent) { ground = null; root.traverse((o) => { if (!ground && o.isMesh && /^terrain-chunk-/.test(o.name)) ground = o }) } if (!ground) return null; mm.copy(ground.matrixWorld).invert(); p.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(mm); return [r3(p.x), r3(p.y), r3(p.z), `${ground.name.slice(0, 40)}#${ground.id}`] }
    window.__meet = { rows: null, names: () => (seen ?? []).map((o) => { const up = []; for (let q = o; q && up.length < 4; q = q.parent) up.push(`${q.type}${q.name ? ':' + q.name : ''}${q.isInstancedMesh ? '#' + q.count : ''}`); return up.join('<') }) }
    const peek = Object.assign(document.createElement('canvas'), { width: 16, height: 16 }).getContext('2d', { willReadFrequently: true })
    // The pictures: read straight after the game's own draw, in the same turn of the page (a frame callback of the
    // scene's own, after every other: the draw is one of them). Read later, the browser has often emptied the canvas
    // already (no picture is kept between frames): of eight frames asked for round a catch, three came (2026-12-26).
    const drew = (c) => {
      peek.clearRect(0, 0, 16, 16); peek.drawImage(c, 0, 0, 16, 16)
      const px = peek.getImageData(0, 0, 16, 16).data
      let solid = 0
      for (let i = 3; i < px.length; i += 4) if (px[i] > 0) solid++
      return solid > 128
    }
    const afterDraw = () => {
      const mt = window.__meet, c = document.querySelector('canvas')
      // The one picture of the meeting: asked again on the next frame if this one was empty.
      if (mt.want) {
        if (drew(c)) { mt.want = false; mt.png = c.toDataURL('image/png') }
        else if (++mt.empty > 600) { mt.want = false; mt.png = 'EMPTY' }
      }
      // The frames the wall takes you in, as drawn: the one before, the one the view turns in, and on through the
      // turn (CATCH_AT frames after it).
      if (mt.rows && mt.shots) {
        const seenNow = cs.getState().view
        const now = () => (drew(c) ? c.toDataURL('image/png') : 'EMPTY')
        if (mt.shotView === null) mt.shotView = seenNow
        if (mt.since < 0 && seenNow !== mt.shotView) { mt.since = 0; mt.shots.before = keptDrawn ? kept.canvas.toDataURL('image/png') : 'EMPTY' }
        if (mt.since >= 0) { if (mt.catchAt.includes(mt.since)) mt.shots['t' + String(mt.since).padStart(2, '0')] = now(); mt.since++ }
        // The frame before the turn is not known until the turn: every frame until then is kept as a plain copy (quick),
        // and only the one that turned out to be it is made a picture (slow on the runner's software drawing).
        else { keptDrawn = drew(c); if (keptDrawn) { if (kept.canvas.width !== c.width || kept.canvas.height !== c.height) { kept.canvas.width = c.width; kept.canvas.height = c.height } kept.clearRect(0, 0, c.width, c.height); kept.drawImage(c, 0, 0) } }
      }
    }
    const kept = document.createElement('canvas').getContext('2d')
    let keptDrawn = false
    const rootStore = root.__r3f?.root
    let drawHooked = false
    if (rootStore?.getState?.().internal?.subscribe) { rootStore.getState().internal.subscribe({ current: afterDraw }, 100000, rootStore); drawHooked = true }
    window.__meet.hooked = drawHooked
    let lastView = cs.getState().view
    const frame = () => {
      const rec = window.__meet.rows, view = cs.getState().view
      if (rec) {
        q.copy(view).multiply(cam.quaternion)
        f.set(0, 0, -1).applyQuaternion(q); u.set(0, 1, 0).applyQuaternion(q)
        r.copy(cam.position).sub(eye.walkEye).applyQuaternion(view)
        const st = fl.fluidState(), d = w.walkDown(), tl = mw.viewTurnLeft(performance.now(), left)
        rec.push({ t: r3(performance.now()), turned: view !== lastView, f: v6(f), u: v6(u), drawn: drawn(), turnedTo: turned(), inWorld: inWorld(), rooms: roomsIn(), eye: v3(r), at: t.offsetOf(t.terrainSession, t.headNow()).map(Number), frac: v3(st.frac), glide: v3(st.glide), v: v3(st.v), stopped: [...st.held].map(([k, h]) => k + (h.edge ? 'e' : '')).join(' '), keys: (({ fwd, strafe, vert }) => `${fwd},${strafe},${vert}`)(wh.heldNow()), down: `${d.dir > 0 ? '+' : '-'}${d.axis}`, caught: m.useMossCaught.getState().caught, left: tl ? r3((2 * Math.acos(Math.min(1, Math.abs(tl.w))) * 180) / Math.PI) : 0, air: w.fallState() !== null })
      }
      // The picture: the game draws no more than it must when nothing moves (scene/frameDriver.tsx), and on a frame it
      // skipped the browser has already emptied the canvas: read then, the picture was all clear glass (three of
      // about thirty runs, 2026-12-26). So it is looked at first, small, and asked again on the next frame if empty.
      if (!drawHooked) afterDraw()
      lastView = view
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  const tap = async () => { if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true }); else await page.locator('.terrain-gravity').first().click({ force: true }) }
  const OPP = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' }
  const deg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI
  const FRAME = 1000 / 60
  // A far thing's turn about the camera is named in the log from here, a little under the limit of 8.
  const NAMED_FROM = 7
  // The frames pictured after the one the view turns in (the eye's path round the catch; the turn is 30 frames long).
  const CATCH_AT = [0, 1, 2, 4, 8, 16, 30]
  // What stands upright in the scene as one model with no turn of its own: checked for turning in place.
  const UPRIGHT = /spawn-marker|starred-chunk-beacon/
  // Turn to face the wall (+z), by trying the keys with the switch off: W walks at it.
  const faceTheWall = async () => {
    await walls(false)
    for (let i = 0; i < 4; i++) {
      const k = await keyTo(2, 1)
      if (k === 'KeyW') return true
      if (k) await look(k === 'KeyS' ? 180 : k === 'KeyD' ? 90 : -90, 0)
    }
    return false
  }
  // To x `x` (within one) and two back from the wall, facing it.
  const stand = async (x) => {
    const facing = await faceTheWall()
    const neg = await keyTo(0, -1)
    if (neg) { await walk(neg, (st) => rel(st)[0] <= x + 1, 40); await still(); await walk(OPP[neg], (st) => rel(st)[0] >= x - 1, 40); await still() }
    await walk('KeyS', (st) => rel(st)[2] <= 1, 20); await still()
    await walk('KeyW', (st) => rel(st)[2] >= 1, 20); await still()
    return facing && neg !== null
  }
  // One meeting: `key` held for `frames` frames of a sixtieth of a second, every frame read.
  const meet = async (name, key, frames = 60) => {
    check(s, `${name}: the wall is whole before the meeting`, await whole(`the setup of ${name}`), { holes: holed })
    await walls(true)
    await still()
    // The look comes to rest too (its turn is eased).
    await page.waitForTimeout(2500)
    const before = await state()
    // From the page's own now, with room: between reading it and the pause a slow runner once took more than the 50 ms
    // there was, and the pause was refused as in the past (run 51916028453). Tried again with more room.
    for (const room of [400, 2000, 8000]) {
      try { await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + room)); break } catch (e) { if (room === 8000) throw e; console.log(`${s} ${name}: the clock would not pause with ${room} ms of room, trying with more`) }
    }
    for (let i = 0; i < 4; i++) await page.clock.runFor(FRAME)
    await played()
    await page.evaluate((catchAt) => { Object.assign(window.__meet, { rows: [], shots: {}, since: -1, prev: null, shotView: null, catchAt }) }, CATCH_AT)
    await page.clock.runFor(FRAME)
    await page.keyboard.down(key)
    for (let i = 0; i < frames; i++) await page.clock.runFor(FRAME)
    // On until the turn is over, and a few frames more: from a row further off the wall is met later (at 412 once
    // the recording ended 80 degrees into the quarter turn).
    for (let more = 0; more < 12; more++) {
      if (await page.evaluate(() => { const r = window.__meet.rows; let since = 0; for (let i = r.length - 1; i >= 0 && r[i].left === 0 && !r[i].turned; i--) since++; return r.some((x) => x.turned) && since >= 6 })) break
      for (let i = 0; i < 10; i++) await page.clock.runFor(FRAME)
    }
    const rows = await page.evaluate(() => { const r = window.__meet.rows; window.__meet.rows = null; return r })
    const caughtShots = await page.evaluate(() => { const c = window.__meet.shots; window.__meet.shots = null; return c })
    for (const [tag, png] of Object.entries(caughtShots)) if (png && png !== 'EMPTY') writeFileSync(`${OUT}/${name}-catch-${tag}-${s}.png`, Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'))
    const caughtDrawn = ['before', 't00', 't01', 't02'].filter((tag) => caughtShots[tag] && caughtShots[tag] !== 'EMPTY')
    console.log(`${s} ${name}: pictures are read ${(await page.evaluate(() => window.__meet.hooked)) ? 'straight after the draw' : 'on the next frame (the scene gave no hook)'}`)
    console.log(`${s} ${name}: pictured round the catch: ${Object.entries(caughtShots).map(([tag, png]) => `${tag}${png && png !== 'EMPTY' ? '' : ' (not drawn)'}`).join(', ') || 'none'}`)
    const heard = await played()
    await page.keyboard.up(key)
    await page.clock.resume()
    await page.waitForTimeout(800)
    const after = await state()
    // What the frames say.
    // How far the camera's up has come round, from where it was on the frame before the wall took you.
    const at0 = Math.max(0, rows.findIndex((r) => r.turned) - 1)
    const up0 = rows[at0].u
    const prog = rows.map((r, i) => (i < at0 ? 0 : deg(r.u, up0)))
    let back = 0, step = 0, look = 0, eyeStep = 0, stopped = 0
    const names = await page.evaluate(() => window.__meet.names())
    // On screen, every frame, the frame the view turns in too: the most any far thing of the scene turned about the camera.
    // Rule (a room box laid about the next room): the boxes drawn are those of the room you last came to rest in, at
    // three sizes (8, 16 and 32 blocks a side), and they stay there while you walk, fly or fall. When the scene catches
    // up with you in another room, each box whose room changed is laid about the new one in one frame: it moves by
    // whole boxes, one wall staying where it was. That is the game as it is on 2.45.0 (92cb68453; flown and dropped
    // there, 2026-12-26: the 8 box went 8 blocks when the flight ended, and on landing the three went 16, 16 and 32)
    // and no jump of the view. So, only on a frame the view did not turn, and only for a box of Rooms that went a
    // whole number of its own sides along each axis of the terrain's own space, it is said and not counted. A room
    // box that moves any other way, or on the frame of a turn, is counted like anything else.
    const relaid = []
    const roomLaidAnew = (i, k) => {
      const a = rows[i].rooms?.[k], b = rows[i - 1].rooms?.[k]
      if (!a || !b || rows[i].turned || a[4] !== b[4] || a[3] !== b[3] || !(a[3] > 0)) return false
      const by = [0, 1, 2].map((n) => (a[n] - b[n]) / a[3])
      if (!by.some((n) => Math.abs(n) > 0.5) || by.some((n) => Math.abs(n - Math.round(n)) > 0.02)) return false
      relaid.push(`${names[k]} (side ${a[3]}) at frame ${i}, by ${by.map(Math.round).join(',')} of its sides`)
      return true
    }
    const seenStep = rows.map((r, i) => {
      if (i === 0) return 0
      let most = 0
      for (let k = 0; k < r.drawn.length; k++) {
        const a = r.drawn[k], b = rows[i - 1].drawn[k]
        // Not the nebula's far layers by where they stand: a layer is laid again about a new middle as you walk, its
        // puffs moved the other way with it, so its own place steps a cell at a time with nothing seen to move (43
        // degrees in a frame, ten frames before any turn, 2026-12-26). Their turn with the view has its own test
        // (src/scene/__tests__/nebulaViewTurn.test.ts).
        if (!a || !b || /terrain-nebula-far/.test(names[k])) continue
        if (roomLaidAnew(i, k)) continue
        const la = Math.hypot(...a), lb = Math.hypot(...b)
        if (la < 8 || lb < 8) continue
        most = Math.max(most, deg(a.map((n) => n / la), b.map((n) => n / lb)))
      }
      return most
    })
    const drawnStep = Math.max(...seenStep), drawnAt = seenStep.indexOf(drawnStep)
    for (const what of relaid) console.log(`${s} ${name}: a room box was laid about the next room (said, not counted): ${what}`)
    // And the most any thing turned in place, as the camera sees it, in a frame: by its own right and its own up.
    const worst = new Map()
    // Checked for what is one model with no turn of its own, standing upright in the scene (UPRIGHT). The rest is said
    // and not checked: rooms, the lights and the nebula are laid out anew for the view on the frame it turns, each
    // point where it was in the world, so their own turn says nothing of what is seen.
    let turnStep = 0, turnAt = 0, turnThing = ''
    for (let i = 1; i < rows.length; i++) for (let k = 0; k < rows[i].turnedTo.length; k++) {
      const a = rows[i].turnedTo[k], b = rows[i - 1].turnedTo[k]
      if (!a || !b) continue
      const d = Math.max(deg(a.slice(0, 3), b.slice(0, 3)), deg(a.slice(3), b.slice(3)))
      if (UPRIGHT.test(names[k]) && d > turnStep) { turnStep = d; turnAt = i; turnThing = names[k] }
      const short = names[k].replace(/:[0-9a-f]{12,}[0-9a-f:]*/g, '')
      if (d > (worst.get(short)?.d ?? 0)) worst.set(short, { d, i })
    }
    // Every kind of thing that turned in place by more than the camera's own step, worst first: said every time.
    for (const [what, w] of [...worst.entries()].filter(([, w]) => w.d >= NAMED_FROM).sort((a, b) => b[1].d - a[1].d).slice(0, 12)) console.log(`${s} ${name}: turned in place ${w.d.toFixed(2)} at frame ${w.i}: ${what}${UPRIGHT.test(what) ? ' (checked)' : ' (laid out anew for the view: said, not checked)'}`)
    // How far the eye went through the world in a frame, in blocks, by the terrain's own mesh.
    // Rule (the ground changed): a frame measured from another chunk's mesh than the frame before is not a step of
    // the eye, and is left out. The mesh is known by its own number, not its name: two chunks' names begin alike, and
    // flying 44 blocks back the first chunk left the scene, the next one stood 32 blocks over, and the eye read as
    // having gone 31.848 blocks in a frame (local run, 2026-12-26).
    let worldStep = 0, worldAt = 0
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i].inWorld, b = rows[i - 1].inWorld
      if (!a || !b || a[3] !== b[3]) continue
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      if (d > worldStep) { worldStep = d; worldAt = i }
    }
    const viewTurnedAt = rows.findIndex((r) => r.turned)
    // Named from a little under the limit (7.77 was seen once too, and said nothing), not only when asked: a jump seen once on the runner and not again
    // (2026-12-26, 1440, strafing, 9.58 at frame 19) had no name to go by. The frame before, the frame and the frame
    // after, each thing with what it is, how far off it stands and how far it turned about the camera.
    if ((process.env.TRACE || drawnStep >= NAMED_FROM) && drawnAt > 0) {
      for (const i of [drawnAt - 1, drawnAt, drawnAt + 1]) {
        if (i < 1 || i >= rows.length) continue
        const r = rows[i], b4 = rows[i - 1]
        for (let k = 0; k < r.drawn.length; k++) {
          const a = r.drawn[k], b = b4.drawn[k]
          if (!a || !b) { console.log(`${s} ${name} frame ${i} thing ${k} ${names[k]}: hidden`); continue }
          const la = Math.hypot(...a), lb = Math.hypot(...b)
          console.log(`${s} ${name} frame ${i} thing ${k} ${names[k]}: ${la < 8 || lb < 8 ? 'near' : deg(a.map((n) => n / la), b.map((n) => n / lb)).toFixed(2)} at ${la.toFixed(1)} off, was ${b.join(',')} is ${a.join(',')}`)
        }
      }
    }
    const first = rows.findIndex((r) => r.stopped !== '' || r.turned)
    const pos = (r) => [r.at[0] + r.frac[0] + r.glide[0], r.at[1] + r.frac[1] + r.glide[1], r.at[2] + r.frac[2] + r.glide[2]]
    // How fast the walk goes up the wall (the way that was up before it took you), once it has: never back down it.
    let pushedBack = 0
    const took = rows.findIndex((r) => r.caught && r.down === '+z')
    for (let i = 1; i < rows.length; i++) {
      if (took >= 0 && i > took && rows[i].down === '+z' && rows[i].v[1] < -0.25) pushedBack++
      // The frame the view turns in is read half done (the view is the new one, the camera not yet the rig's for it): left out.
      if (rows[i].turned || rows[i - 1].turned) continue
      back = Math.max(back, prog[i - 1] - prog[i]); step = Math.max(step, deg(rows[i].u, rows[i - 1].u)); look = Math.max(look, deg(rows[i].f, rows[i - 1].f))
      eyeStep = Math.max(eyeStep, Math.hypot(rows[i].eye[0] - rows[i - 1].eye[0], rows[i].eye[1] - rows[i - 1].eye[1], rows[i].eye[2] - rows[i - 1].eye[2]))
      const a = pos(rows[i]), b = pos(rows[i - 1])
      if (first >= 0 && i > first && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.02) stopped++
    }
    const sum = { frames: rows.length, turns: rows.filter((r) => r.turned).length, catches: rows.filter((r, i) => i > 0 && r.caught && !rows[i - 1].caught).length, letGoes: rows.filter((r, i) => i > 0 && !r.caught && rows[i - 1].caught).length, heard, pushedBack, upCameRound: +prog[prog.length - 1].toFixed(1), upWentBack: +back.toFixed(2), upStep: +step.toFixed(2), drawnStep: +drawnStep.toFixed(2), drawnAt, turnStep: +turnStep.toFixed(2), turnAt, turnThing: turnThing.slice(0, 60), worldStep: +worldStep.toFixed(3), worldAt, viewTurnedAt, things: rows[0].drawn.length, lookStep: +look.toFixed(2), eyeStep: +eyeStep.toFixed(3), framesStopped: stopped, from: rel(before), to: rel(after), down: after.down, caught: after.caught }
    if (process.env.TRACE || process.env.TRACE === name) for (const [i, r] of rows.entries()) console.log(`${s} ${name} ${String(i).padStart(2)} ${r.turned ? 'TURN' : '    '} up=${r.u.map((n) => n.toFixed(3)).join(',')} look=${r.f.map((n) => n.toFixed(3)).join(',')} came=${prog[i].toFixed(1)} drawn=${seenStep[i].toFixed(1)} left=${r.left} eye=${r.eye.join(',')} at=${r.at.map((n, k) => n - start[k]).join(',')} frac=${r.frac.join(',')} glide=${r.glide.join(',')} v=${r.v.join(',')} keys=[${r.keys}] stopped=[${r.stopped}] world=${r.inWorld ? r.inWorld.slice(0, 3).join(',') : '-'} down=${r.down} ${r.caught ? 'CAUGHT' : 'free'}${r.air ? ' air' : ''}`)
    console.log(`${s} ${name}: ${JSON.stringify(sum)}`)
    // The picture once the clock runs again (a stopped clock draws no frame to take one of); a picture that will not come is said, and is no check.
    // The picture: the scene's own canvas, read by the recorder straight after a frame is drawn (the page's
    // screenshot waits on frames the installed clock holds, and never comes).
    await page.evaluate(() => { window.__meet.png = null; window.__meet.empty = 0; window.__meet.want = true })
    let png = null
    for (let t = 0; t < 30000 && !png; t += 250) { await page.waitForTimeout(250); png = await page.evaluate(() => window.__meet.png) }
    const empty = png === 'EMPTY'
    if (png && !empty) { writeFileSync(`${OUT}/${name}-${s}.png`, Buffer.from(png.slice(png.indexOf(',') + 1), 'base64')); console.log(`${s} ${name}`) }
    check(s, `${name}: its picture was taken, of a frame the game drew (not an emptied canvas)`, !!png && !empty, { taken: !!png, empty })
    check(s, `${name}: the frames round the catch were pictured: the one before, the one the view turns in and the two after`, caughtDrawn.length === 4, { drawn: caughtDrawn })
    check(s, `${name}: the wall takes you once and never lets go on the way: one turn of the view, one catch, no let-go heard`, after.caught && after.down === '+z' && sum.turns === 1 && sum.catches <= 1 && sum.letGoes === 0 && !heard.includes('mossLetGo') && heard.filter((n) => n === 'mossCatch').length <= 1, sum)
    check(s, `${name}: on the wall the walk is never pushed back down it`, sum.pushedBack === 0, sum)
    check(s, `${name}: the camera's up comes round a quarter turn one way only, with no step back and no jump`, sum.upCameRound > 88 && sum.upCameRound < 92 && sum.upWentBack < 0.5 && sum.upStep < 8 && sum.lookStep < 8, sum)
    check(s, `${name}: nothing far off jumps on screen in any frame, the frame the wall takes you too`, sum.things > 0 && sum.drawnStep < 8, sum)
    check(s, `${name}: nothing turns in place on screen in any frame: what keeps itself upright comes round with the view`, sum.turnStep < 8 && names.some((n) => UPRIGHT.test(n)), sum)
    check(s, `${name}: the eye does not jump through the world in any frame`, sum.worldStep < 0.35, sum)
    check(s, `${name}: the eye does not jump from the walker's point`, sum.eyeStep < 0.35, sum)
    check(s, `${name}: the walk is not stopped dead on the way`, sum.framesStopped <= 2, sum)
    // Let go and come down, for the next.
    if (after.caught) { await tap(); await until((x) => !x.caught && x.up === '+y', 5000); await until((x) => x.air, 2000) }
    await landed(); await still()
    await walls(false)
  }

  for (const [floor, x] of [['rock', 0], ['mossweave', 6]].filter(([f]) => !process.env.ONLY || process.env.ONLY === f)) {
    check(s, `${floor} floor: stood before the wall, facing it`, await stand(x), { at: rel(await state()) })
    // Looking a little down, at the wall's foot, as a player walking at a wall does.
    // WAY=face or WAY=strafe: one meeting alone (a slow machine does not get through both in the runner's time).
    if (process.env.WAY !== 'strafe') {
      await whole(`standing before the wall on the ${floor} floor`)
      await look(0, 25)
      await meet(`${floor}-floor-face-first`, 'KeyW')
      // WAY=face: the meeting is the whole run. Looking level again and standing again are for the strafe after it, and
      // on the runner they ran past its time with every check of the meeting already good (run 51943563986).
      if (process.env.WAY === 'face') continue
      await look(0, -25)
      await stand(x)
    }
    // Side on to the wall: a quarter turn of the look, and the key that strafes at the wall is found by trying.
    await whole(`the face-first meeting on the ${floor} floor and standing again`)
    await look(90, 0)
    let side = await keyTo(2, 1)
    if (side !== 'KeyA' && side !== 'KeyD') { console.log(`${s} ${floor} floor: the key found for the strafe was ${side}: tried again`); if (side) { await walk(OPP[side], (st) => rel(st)[2] <= 1, 20); await still() } side = await keyTo(2, 1) }
    if (side) { await walk(OPP[side], (st) => rel(st)[2] <= 1, 20); await still() }
    check(s, `${floor} floor: stood side on to the wall`, side === 'KeyA' || side === 'KeyD', { side, at: rel(await state()) })
    if (side && !process.env.FACE_ONLY) await meet(`${floor}-floor-strafing`, side)
  }
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
