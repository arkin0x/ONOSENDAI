/**
 * mossweave-leap-shots.mjs: Mossweave face to face (on for everyone, nothing asked in the address), in a page opened as a player
 * opens it. Two Mossweave walls face each other across a rock floor. Walked into, the first has you: fine green vines
 * grow round the GRAVITY button, which goes a darker green and reads CAUGHT, and they stay while it has you. A jump
 * off a wall comes back down onto it, and a jump at the wall across is taken by it in the air: a chain. A Mossweave
 * wall met from a Mossweave floor carries you up onto it, its top edge is walked over onto the top, and where the
 * Mossweave ends in rock you stop, still caught, until a tap on CAUGHT. Upright on the top, walked off its edge you
 * roll onto the side below it. Each catch, let-go,
 * jump from Mossweave and landing on it asks for its sound, which is counted here (nothing can be heard in a run).
 * The vines are also shown part grown, held at 0.3 s of their 0.6 s. With the switch off a jump from a Mossweave floor
 * still asks for the jump and the landing sounds, and nothing has vines.
 * At 412x915 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host blocked,
 * so nothing reaches a relay.
 *
 *   node scripts/mossweave-leap-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-leap-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 412, h: 915, touch: true }].filter((s) => !process.env.W || Number(process.env.W) === s.w)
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
  const drag = async (dx, dy) => { await page.evaluate(async ([dx, dy]) => (await import('/src/lib/walkLook.ts')).walkLookBy(dx, dy), [dx, dy]); await page.waitForTimeout(1500) }
  // In degrees, the same turn on every screen: a drag across the whole width is a full turn (lib/walkLook.ts).
  const look = (right, down) => drag((right * size.w) / 360, (down * size.w) / 360)
  const quiet = () => page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }))


  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 600); t.carry(1, 1200) })
  const scene = []
  // A rock floor, with a patch of Mossweave in it off to one side (x 6 to 11: wide, a slow machine's walk runs on a step or two) for the jump on the level.
  // A second patch before the far end of the low wall (x -14 to -11, z 2 to 4: the wall's last Mossweave column, x -15, has rock at its foot), for the corner walked up from a floor.
  for (let z = -6; z <= 9; z++) for (let x = -17; x <= 12; x++) scene.push([x, -1, z, (x >= 6 && x <= 11 && z >= -1 && z <= 3) || (x >= -14 && x <= -11 && z >= 2 && z <= 4) ? 71 : 1])
  // Two walls of Mossweave facing each other, twelve high: one ahead (z 4), one behind you (z -1). Caught on one, the
  // other is four over your head, as far as a jump goes.
  for (let y = 0; y <= 11; y++) for (let x = -3; x <= 3; x++) { scene.push([x, y, 4, 71]); scene.push([x, y, -1, 71]) }
  // A low wall of Mossweave off to the other side, three blocks tall and three thick (z 5 to 7, x -15 to -5: wide, as the patch is): nothing across from it, nothing
  // over it. Past its far end (x -17 and -16) it carries on in rock.
  // Three, not two: off rock the walk's own stair climbs two, so a wall of two is walked up and over, never walked into.
  for (let y = 0; y <= 2; y++) for (let z = 5; z <= 7; z++) for (let x = -17; x <= -5; x++) scene.push([x, y, z, x >= -15 ? 71 : 1])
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
    return { caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, gravity: w.useWalk.getState().gravity, face, at, air: f !== null || w.useWalk.getState().falling, down: `${d.dir > 0 ? '+' : '-'}${d.axis}`, up: `${up.dir > 0 ? '+' : '-'}${up.axis}` }
  })
  const start = (await state()).at
  const rel = (st) => [st.at[0] - start[0], st.at[1] - start[1], st.at[2] - start[2]]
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
  const keyTo = async (axis, sign) => {
    for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
      // A press at a time until it has gone a block any way: a key that goes another way is not walked far along it.
      const p0 = rel(await state())
      const moved = rel(await walk(key, (x) => rel(x).some((v, i) => Math.abs(v - p0[i]) >= 1), 10))[axis] - p0[axis]
      await still()
      if (moved * sign >= 1) return key
    }
    return null
  }
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false }) })
  await page.waitForTimeout(2500)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})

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

  // 0. The switch, and a button with nothing on it.
  check(s, 'opened with nothing asked, Mossweave walls are on', await page.evaluate(async () => (await import('/src/lib/materials/mossWalls.ts')).mossWallsOn()))
  let st = await state()
  let b = await button()
  const box0 = b?.box
  check(s, 'on the rock floor nothing has you, and the button has no vines grown', !st.caught && st.gravity && b !== null && b.vines && !b.grown && b.drawn === 1 && !darkGreen(b), { st, b })
  await near('0-button-plain')

  let heard = []
  // FLOOR_ONLY=1: straight to part 6, for looking into it alone. LOW_ONLY=1: straight to part 5b.
  if (!process.env.FLOOR_ONLY && !process.env.LOW_ONLY) {
  // 1. The vines part grown, held at half their 0.6 s, then grown: the button said to be caught, by hand, for the picture.
  const held = await page.evaluate(async () => {
    const m = await import('/src/store/mossCaught.ts')
    m.useMossCaught.setState({ caught: true })
    // Held the moment the growing starts, before any time passes: on a slow machine two frames can be longer than
    // the whole 0.6 s, and then there is nothing left to hold (the runner, 2026-12-26, at 412: grown whole, 0 held).
    const hold = () => { let n = 0; void document.body.offsetHeight; for (const a of document.getAnimations()) { const t = a.effect?.target; if (t?.closest?.('.has-vines')) { a.pause(); a.currentTime = 300; n++ } } return n }
    for (let i = 0; i < 8; i++) await Promise.resolve()
    let n = hold()
    for (let i = 0; i < 2 && n === 0; i++) { await new Promise((r) => requestAnimationFrame(r)); n = hold() }
    return n
  })
  check(s, 'the vines grow in over time (their growing was stopped at 0.3 s for the picture)', held > 2, held)
  b = await button()
  check(s, 'part grown: the tendrils are part drawn', b !== null && b.grown && b.drawn > 0.05 && b.drawn < 0.95, b)
  await near('1-vines-mid-grow'); await shot('1-vines-mid-grow-screen')
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.target?.closest?.('.has-vines')) a.finish() })
  await page.waitForTimeout(300)
  b = await button()
  check(s, 'grown: two tendrils drawn whole with leaves along them, the button a darker green with white words, and not a pixel moved', b !== null && b.grown && b.drawn === 0 && b.stems === 4 && b.leaves >= 6 && darkGreen(b) && JSON.stringify(b.box) === JSON.stringify(box0), { b, box0 })
  await near('1-vines-held'); await shot('1-vines-held-screen')
  // Put back: the next frame of the real rule says not caught, as it is.
  await page.evaluate(async () => (await import('/src/store/mossCaught.ts')).useMossCaught.setState({ caught: false }))
  // Its going back is 0.6 s of the page's own frames: a slow machine takes longer by the clock.
  b = await settledButton(plainAgain)
  check(s, 'let go, the vines are pulled back and the button is as it was', b !== null && !b.grown && b.drawn === 1 && !darkGreen(b), b)
  await played()

  // 2. The wall ahead has you: the vines grow, and stay while you walk on it.
  const taken = await walk('KeyW', (x) => x.caught, 40)
  await page.waitForTimeout(1500)
  st = await state(); b = await settledButton(grownDark)
  heard = await played()
  check(s, 'walked into, the wall ahead has you, the view has come round, and its vines are grown', taken.caught && st.caught && st.down === '+z' && st.up === '-z' && st.face === 'CAUGHT' && b.grown && b.drawn === 0 && darkGreen(b), { ...st, at: rel(st), b })
  check(s, 'being caught asks for the creeping vines sound, once', heard.filter((n) => n === 'mossCatch').length === 1 && !heard.includes('mossLetGo'), heard)
  await shot('2-on-the-first-wall')
  st = await walk('KeyW', (x) => rel(x)[1] >= 4 || !x.caught, 30)
  await page.waitForTimeout(800)
  b = await settledButton(grownDark)
  check(s, 'walking up the wall, still caught, the vines stay', st.caught && rel(st)[1] >= 4 && b.grown && b.drawn === 0, { at: rel(st), caught: st.caught, b })
  await near('2-vines-stay')
  await played()

  // 3. A jump toward the wall across: it takes you in the air, and you are caught all the way.
  // TRACE=1: every frame of the jump, for when it goes wrong.
  if (process.env.TRACE) await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/useWalk.ts'), e = await import('/src/lib/walkEye.ts'), m = await import('/src/store/mossCaught.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    window.__trace = []
    const t0 = performance.now()
    const tick = () => {
      const f = w.fallState(), d = w.walkDown(), up = cs.getState().axes().up
      window.__trace.push([Math.round(performance.now() - t0), m.useMossCaught.getState().caught ? 'C' : '-', `${d.dir > 0 ? '+' : '-'}${d.axis}`, `${up.dir > 0 ? '+' : '-'}${up.axis}`, t.offsetOf(t.terrainSession, t.headNow()).map(Number).join(','), f ? `v0=${f.v0} rose=${f.rose} dbl=${f.doubled} top=${f.topN} met=${f.met ? t.offsetOf(t.terrainSession, f.met).map(Number).join(',') : null}` : 'no fall', `off=${e.walkFall.active ? e.walkFall.offset.toFixed(2) : 'x'}`, w.useWalk.getState().falling ? 'falling' : ''].join(' '))
      if (performance.now() - t0 < 6000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.keyboard.press('Space')
  const gone = await until((x) => x.air || x.down === '-z', 3000)
  await shot('3-just-after-the-jump')
  await until((x) => x.down === '-z', 8000)
  st = await landed(); b = await settledButton(grownDark)
  heard = await played()
  if (process.env.TRACE) for (const line of await page.evaluate(() => window.__trace)) console.log(`${s} trace ${line}`)
  check(s, 'a jump off the wall keeps you: still caught in the air', gone.gravity && gone.caught, gone)
  check(s, 'and the wall across takes you in the air: down is into it, the view has come round, the vines are grown again', st.caught && st.down === '-z' && st.up === '+z' && rel(st)[2] === 0 && st.face === 'CAUGHT' && b.grown, { ...st, at: rel(st), b })
  check(s, 'the jump from Mossweave asks for its jump sound and the wall across for its vines, and nothing lets go', heard.filter((n) => n === 'mossJump').length === 1 && !heard.includes('mossLetGo') && heard.includes('mossCatch'), heard)
  await shot('3-on-the-wall-across')

  // 4. And back: a chain of jumps, face to face.
  await page.keyboard.press('Space')
  await until((x) => x.down === '+z', 8000)
  st = await landed()
  check(s, 'a jump from there brings you back to the first wall', st.caught && st.down === '+z' && st.up === '-z' && rel(st)[2] === 3, { ...st, at: rel(st) })
  await shot('4-back-on-the-first-wall')
  await page.keyboard.press('Space')
  await until((x) => x.down === '-z', 8000)
  st = await landed()
  check(s, 'and again across: three jumps, three faces', st.caught && st.down === '-z' && rel(st)[2] === 0, { ...st, at: rel(st) })

  // 5. A tap on CAUGHT lets go: the vines pull back, and you come down.
  await played()
  if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true })
  else await page.locator('.terrain-gravity').first().click()
  st = await broughtDown()
  b = await settledButton(plainAgain)
  heard = await played()
  check(s, 'a tap on CAUGHT lets go: upright, on the floor, the vines pulled back, the button as it was', !st.caught && st.gravity && st.up === '+y' && rel(st)[1] === 0 && st.face === 'GRAVITY' && !b.grown && b.drawn === 1 && !darkGreen(b) && JSON.stringify(b.box) === JSON.stringify(box0), { ...st, at: rel(st), b })
  check(s, 'letting go asks for its quieter sound, and nothing asks for a jump', heard.includes('mossLetGo') && !heard.includes('mossJump'), heard)
  await shot('5-let-go')

  }

  // 5b. The low wall, three blocks tall: a jump off it comes back down onto it, caught all the way (the owner,
  // 2026-12-25: "when I jump on the lower walls, I don't come back ... i should come back down onto the wall i was on").
  if (!process.env.FLOOR_ONLY) {
    // Which key goes which way is found by trying, with the switch off so that no wall met on the way takes you: the
    // jumps across have turned the view about.
    await walls(false)
    const left = await keyTo(0, -1)
    if (left) await walk(left, (x) => rel(x)[0] <= -7, 60)
    await still()
    const ahead = await keyTo(2, 1)
    const before = await state()
    check(s, 'stood on the floor before the low wall', left !== null && ahead !== null && before.gravity && rel(before)[0] >= -15 && rel(before)[0] <= -5 && rel(before)[1] === 0 && rel(before)[2] <= 4, { left, ahead, at: rel(before), gravity: before.gravity })
    await walls(true)
    if (ahead) await walk(ahead, (x) => x.caught, 40)
    await page.waitForTimeout(1500)
    const rest = await still()
    st = await state(); b = await settledButton(grownDark)
    const from = rel(st)
    check(s, 'walked into, the low wall has you', st.caught && st.down === '+z' && from[0] >= -15 && from[0] <= -5 && from[1] <= 1 && from[2] === 4 && rest.still && b !== null && b.grown, { ...st, at: from, ...rest })
    await shot('6-on-the-low-wall')
    await played()
    // Every frame of the jump: whether it has you, and whether you are in the air.
    await page.evaluate(async () => {
      const m = await import('/src/store/mossCaught.ts'), w = await import('/src/store/useWalk.ts'), e = await import('/src/lib/walkEye.ts')
      window.__low = []
      const tick = () => { window.__low.push([m.useMossCaught.getState().caught, w.fallState() !== null || w.useWalk.getState().falling, e.walkFall.active ? +e.walkFall.offset.toFixed(2) : 0]); if (!window.__lowDone) requestAnimationFrame(tick) }
      requestAnimationFrame(tick)
    })
    await page.keyboard.press('Space')
    const up = await until((x) => x.air, 3000)
    await shot('6-low-wall-in-the-jump')
    st = await landed(); b = await settledButton(grownDark)
    heard = await played()
    const low = await page.evaluate(() => { window.__lowDone = true; return window.__low })
    const air = low.filter((f) => f[1]), high = Math.max(0, ...low.map((f) => f[2]))
    check(s, 'a jump off the low wall goes out from it, and it has you on every frame of the jump', (air.length > 0 || up.air) && up.caught && low.every((f) => f[0]), { frames: low.length, inTheAir: air.length, lost: low.filter((f) => !f[0]).length, high })
    check(s, 'and it comes back down onto the same wall: caught, the view as it was, where you stood, the vines still grown', st.caught && st.down === '+z' && st.up === '-z' && rel(st).join() === from.join() && b !== null && b.grown, { ...st, at: rel(st), from })
    check(s, 'that jump asks for its jump sound and its landing, and for no let-go or new catch', heard.filter((n) => n === 'mossJump').length === 1 && !heard.includes('mossLetGo') && !heard.includes('mossCatch'), heard)
    await shot('6-back-on-the-low-wall')
    // Let go, for what follows.
    if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true })
    else await page.locator('.terrain-gravity').first().click()
    st = await broughtDown()
    check(s, 'a tap on CAUGHT lets go of the low wall', !st.caught && st.gravity && st.up === '+y', st)
    await played()
  }

  // The walking keys as part 5c found them, for part 6: upright again the view is as it was, and a key tried anew near
  // the floor's edge can run on off it (a slow machine's walk runs on a step or two).
  let found = null
  // 5c. Corners and edges (the owner, 2026-12-25: "i feel like i should be able to walk up mossweave walls from another
  // mossweave wall, or walk easily over the top edge"; and where the Mossweave ends: "maybe reaching a corner stops you
  // and you press the CAUGHT button to disconnect").
  if (!process.env.FLOOR_ONLY) {
    // The keys are found on the rock, with the switch off so that no wall met on the way takes you; then, with it on, along to the second patch.
    await walls(false)
    const back = await keyTo(2, -1), left = await keyTo(0, -1), ahead = await keyTo(2, 1)
    found = { back, fwd: ahead, right: left === 'KeyA' ? 'KeyD' : left === 'KeyD' ? 'KeyA' : left === 'KeyW' ? 'KeyS' : left === 'KeyS' ? 'KeyW' : null }
    if (back) await walk(back, (x) => rel(x)[2] <= 3, 30)
    // And up to it from the other side: the keys may have been found nearer than the patch's row.
    if (ahead) await walk(ahead, (x) => rel(x)[2] >= 3, 30)
    await still()
    await walls(true)
    if (left) await walk(left, (x) => rel(x)[0] <= -12, 80)
    await still()
    st = await state()
    check(s, 'on the Mossweave floor before the wall, it has you, upright', left !== null && ahead !== null && st.caught && st.down === '-y' && rel(st)[0] <= -11 && rel(st)[0] >= -14 && rel(st)[1] === 0 && rel(st)[2] >= 2 && rel(st)[2] <= 4, { ...st, at: rel(st), left, ahead })
    await shot('7-on-the-floor-before-the-wall')
    await played()
    // Every frame from here to the top: whether it has you.
    await page.evaluate(async () => {
      const m = await import('/src/store/mossCaught.ts')
      window.__corner = []
      const tick = () => { window.__corner.push(m.useMossCaught.getState().caught); if (!window.__cornerDone) requestAnimationFrame(tick) }
      requestAnimationFrame(tick)
    })
    // The inner corner: walked into, the wall carries you up onto it.
    if (ahead) await walk(ahead, (x) => x.down === '+z', 40)
    await still()
    st = await state(); b = await settledButton(grownDark)
    check(s, 'walked into from the Mossweave floor, the wall carries you up onto it: down is the wall, and it still has you', st.caught && st.down === '+z' && st.up === '-z' && rel(st)[2] === 4 && rel(st)[1] === 0 && b !== null && b.grown, { ...st, at: rel(st), grown: b?.grown })
    await shot('7-up-onto-the-wall')
    // Along the wall to where the Mossweave ends and the wall carries on in rock (x -16): you stop on the last Mossweave block.
    // The turn onto the wall was about the way along it, so the key that went along the floor goes along the wall.
    const along = left
    if (along) await walk(along, (x) => rel(x)[0] <= -16 || !x.caught, 25)
    await still()
    st = await state()
    check(s, 'where the Mossweave ends in rock you stop on its last block, still caught, however long you push', along !== null && st.caught && st.down === '+z' && rel(st)[0] === -15 && rel(st)[2] === 4, { ...st, at: rel(st), along })
    await shot('7-stopped-where-the-mossweave-ends')
    // A tap on CAUGHT lets go there; then into the wall again from the floor, for the top.
    if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true })
    else await page.locator('.terrain-gravity').first().click()
    st = await until((x) => !x.caught && x.up === '+y', 5000)
    check(s, 'a tap on CAUGHT lets go where you stopped: upright again', !st.caught && st.up === '+y', { ...st, at: rel(st) })
    await landed(); await still()
    if (ahead) await walk(ahead, (x) => x.down === '+z', 40)
    await still()
    const onAgain = await state()
    // Up the wall and over its top edge: the key that went into the wall goes up it now (the view turned onto it).
    let top = ahead ? await walk(ahead, (x) => x.up === '+y' || !x.caught, 30) : onAgain
    await still()
    top = await state()
    st = top; b = await settledButton(grownDark)
    const frames = await page.evaluate(() => { window.__cornerDone = true; return window.__corner })
    heard = await played()
    check(s, 'walked up over the top edge you are on the top, upright, and it still has you', onAgain.caught && onAgain.down === '+z' && st.caught && st.gravity && st.down === '-y' && st.up === '+y' && rel(st)[1] === 3 && rel(st)[2] >= 5 && rel(st)[2] <= 7 && b !== null && b.grown, { ...st, at: rel(st) })
    const lost = frames.filter((c) => !c).length
    check(s, 'from the floor to the top it let go only at the tap on CAUGHT, and the corner and the edge asked for no sound', frames.length > 0 && heard.filter((n) => n === 'mossLetGo').length === 1 && !heard.includes('mossJump'), { frames: frames.length, lost, heard })
    await shot('7-over-the-top-edge')
    // Upright on the top, walked back off its edge: you roll over onto the side face below the edge, caught (the owner,
    // 2026-12-25: "if im on mossweave and upright ... and i walk off the edge i dont stick to the mossweave").
    await played()
    if (back) await walk(back, (x) => x.down === '+z' || !x.caught || x.air, 20)
    await still()
    st = await state(); b = await settledButton(grownDark)
    heard = await played()
    check(s, 'upright on the top, walked back off its edge you roll over onto the side face below it, still caught, with no sound', st.caught && st.gravity && !st.air && st.down === '+z' && st.up === '-z' && rel(st)[1] === 2 && rel(st)[2] === 4 && b !== null && b.grown && heard.length === 0, { ...st, at: rel(st), heard })
    await shot('8-off-the-top-edge-onto-the-side')
    // On down the side to the rock at its foot: you step out onto the ground, upright, with no tap on CAUGHT (the
    // coordinator, 2026-12-26, for small Mossweave patches). The key that walked off the top walks down the side.
    if (back) await walk(back, (x) => x.up === '+y' || !x.caught, 20)
    await still()
    st = await state()
    heard = await played()
    check(s, 'walked on down the side to the rock at its foot you step out onto it, upright, and the Mossweave lets go', !st.caught && st.gravity && !st.air && st.up === '+y' && rel(st)[1] === 0 && rel(st)[2] === 4 && heard.filter((n) => n === 'mossLetGo').length === 1 && !heard.includes('mossCatch'), { ...st, at: rel(st), heard })
    await shot('8-stepped-out-at-the-foot')
    if (back) await walk(back, (x) => !x.air && rel(x)[1] === 0 && rel(x)[2] <= 1, 40)
    st = await landed(); await still()
    st = await state()
    check(s, 'down on the floor and walked off the Mossweave onto rock, nothing has you', !st.caught && st.gravity && st.up === '+y' && rel(st)[1] === 0, { ...st, at: rel(st) })
    await played()
  }

  // 6. For everyone, the switch off: a jump from rock is silent, a jump from a Mossweave floor asks for the coil, and
  // landing back on it for the soft landing. Nothing has vines.
  await walls(false)
  await page.waitForTimeout(600)
  await played()
  await page.keyboard.press('Space')
  await page.waitForTimeout(400)
  st = await landed()
  heard = await played()
  check(s, 'without the switch, a jump from rock onto rock asks for no Mossweave sound', heard.length === 0, heard)
  // To the patch: back between the two tall walls' rows, then along. The keys are found by trying.
  const back = found ? found.back : await keyTo(2, -1), fwd = found ? found.fwd : await keyTo(2, 1), key = found ? found.right : await keyTo(0, 1)
  st = await state()
  check(s, 'still on the floor with GRAVITY on, the keys known, before the walk to the patch', back !== null && fwd !== null && key !== null && st.gravity && !st.air && rel(st)[1] === 0, { at: rel(st), gravity: st.gravity, back, fwd, key })
  if (back) await walk(back, (x) => rel(x)[2] <= 2, 30)
  await still()
  if (fwd) await walk(fwd, (x) => rel(x)[2] >= 0, 30)
  await still()
  if (key) st = await walk(key, (x) => rel(x)[0] >= 7, 120)
  const onPatch = (x) => rel(x)[0] >= 6 && rel(x)[0] <= 11 && rel(x)[2] >= -1 && rel(x)[2] <= 3 && rel(x)[1] === 0
  const rest = await still()
  st = await state()
  check(s, 'on the Mossweave floor, standing still', onPatch(st) && rest.still, { at: rel(st), ...rest })
  await played()
  // Every frame of this jump and its landing, printed if the check below fails (always with TRACE=1). THROTTLE=n slows the page's processor n times.
  if (process.env.THROTTLE) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) }) }
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/useWalk.ts'), e = await import('/src/lib/walkEye.ts'), k = await import('/src/store/wellHold.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    window.__land = []
    const t0 = performance.now()
    const tick = () => {
      const f = w.fallState(), c = cs.getState(), u = w.useWalk.getState(), at = t.offsetOf(t.terrainSession, t.headNow()).map(Number)
      const under = t.terrainSession.world.blockCs(at[0], at[1] - 1, at[2])
      window.__land.push([Math.round(performance.now() - t0), at.join(','), `under=${under}`, f ? `fall v0=${f.v0} rose=${f.rose} dbl=${f.doubled}` : 'no fall', `off=${e.walkFall.active ? e.walkFall.offset.toFixed(2) : 'x'}`, u.falling ? 'falling' : '', c.walking ? '' : 'NOT-WALKING', c.atHead() ? '' : 'NOT-AT-HEAD', u.gravity ? '' : 'NO-GRAVITY', u.riding ? 'RIDING' : '', k.wellHold.active ? 'WELL' : '', `heard=${window.__played.join('+')}`].filter(Boolean).join(' '))
      if (performance.now() - t0 < 20000 && !window.__landDone) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.keyboard.press('Space')
  await page.waitForTimeout(400)
  st = await landed()
  heard = await played()
  const frames = await page.evaluate(() => { window.__landDone = true; return window.__land })
  if (process.env.TRACE || !heard.includes('mossLand')) for (const line of frames) console.log(`${s} frame ${line}`)
  check(s, 'the jump came straight back down onto the Mossweave floor', onPatch(st) && st.gravity, { at: rel(st), gravity: st.gravity })
  check(s, 'without the switch, a jump from a Mossweave floor asks for its jump sound and its landing for the soft landing, and for no vines', heard.filter((n) => n === 'mossJump').length === 1 && heard.filter((n) => n === 'mossLand').length === 1 && !heard.includes('mossCatch') && !heard.includes('mossLetGo'), heard)
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
