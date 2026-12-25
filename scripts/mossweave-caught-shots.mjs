/**
 * mossweave-caught-shots.mjs: Mossweave catches you, on a floor, in a page opened as a player opens it. A rock floor
 * with a sheet of Mossweave in it, a Mossweave step one block high across the sheet, and a Mossweave riser two blocks
 * high at its far end. Walked with GRAVITY on: standing on it the down button reads CAUGHT; the one-block step is
 * walked over, still caught; the two-block riser stops you, still caught; a jump comes back caught; a tap on CAUGHT lets
 * go with gravity still on, and then the same riser is climbed as the walk always climbs two; with GRAVITY off it never
 * has you. At 412x915 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host
 * blocked, so nothing reaches a relay.
 *
 *   node scripts/mossweave-caught-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-caught-shots'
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
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)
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


  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 400); t.carry(1, 700) })
  const scene = []
  const moss = (x, z) => x >= -2 && x <= 2 && z >= -1 && z <= 15
  for (let z = -4; z <= 17; z++) for (let x = -7; x <= 7; x++) scene.push([x, -1, z, moss(x, z) ? 71 : 1])
  // A step one block high, four deep, across the sheet; then a riser two blocks high.
  for (let x = -2; x <= 2; x++) { for (let z = 3; z <= 6; z++) scene.push([x, 0, z, 71]); for (let z = 11; z <= 13; z++) scene.push([x, 0, z, 71], [x, 1, z, 71]) }
  check(s, 'the scene was built', (await place(scene)) === scene.length)
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(Math.max(0, inv.hotbar.indexOf(1000))) })
  await page.waitForTimeout(5000)
  await quiet()
  const state = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const at = t.offsetOf(t.terrainSession, t.headNow()).map(Number)
    // The word on the button: with a finger the pad's DOWN, with a mouse the chip beside the hotbar.
    const shown = (el) => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0
    const pad = document.querySelector('.walkside .touchpad__key--down'), chip = document.querySelector('.terrain-gravity')
    const face = shown(pad) ? pad.querySelector('.touchpad__sub')?.textContent ?? null : shown(chip) ? chip.firstChild?.textContent ?? null : null
    const w = await import('/src/store/useWalk.ts'), f = w.fallState()
    return { caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, gravity: w.useWalk.getState().gravity, face, at, air: f !== null || w.useWalk.getState().falling, doubled: f !== null && f.doubled }
  })
  const start = (await state()).at
  const rel = (st) => [st.at[0] - start[0], st.at[1] - start[1], st.at[2] - start[2]]
  // Walk on until `done` says so, a little at a time: a slow machine draws few frames.
  const walk = async (key, done, most = 90) => { let st = await state(); for (let i = 0; i < most && !done(st); i++) { await page.keyboard.down(key); await page.waitForTimeout(90); await page.keyboard.up(key); await page.waitForTimeout(260); st = await state() } await page.waitForTimeout(700); return state() }
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false }) })
  await page.waitForTimeout(2500)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})

  // 1. Standing on it with GRAVITY on.
  let st = await state()
  check(s, 'standing on Mossweave with GRAVITY on, it has you and the button reads CAUGHT', st.caught && st.gravity && st.face === 'CAUGHT', st)
  await shot('1-caught')

  // 2. The step of one block: walked up and over, still caught.
  st = await walk('KeyW', (x) => rel(x)[2] >= 4)
  check(s, 'the step of one block is walked up, still caught', rel(st)[1] === 1 && rel(st)[2] <= 6 && st.caught, { at: rel(st), caught: st.caught })
  await shot('2-on-the-step')
  st = await walk('KeyW', (x) => rel(x)[2] >= 8)
  check(s, 'and down again on its far side, still caught', rel(st)[1] === 0 && st.caught, { at: rel(st), caught: st.caught })

  // 3. The riser of two blocks: a wall. It stops you and you stay caught.
  st = await walk('KeyW', (x) => rel(x)[2] >= 11, 30)
  check(s, 'the riser of two blocks stops you, still caught', rel(st)[2] === 10 && rel(st)[1] === 0 && st.caught, { at: rel(st), caught: st.caught })
  await shot('3-stopped-at-two')

  // 4. One jump comes back caught; the second jump in the air lets go, and the landing has you again.
  // The walk's own word for in the air and landed, asked until it says so: a slow machine draws few frames.
  const until = async (done, ms = 10000) => { let x = await state(); for (let t = 0; t < ms && !done(x); t += 50) { await page.waitForTimeout(50); x = await state() } return x }
  const landed = async () => { await until((x) => !x.air); await page.waitForTimeout(1200); return state() }
  await page.keyboard.press('Space')
  const inAir = await until((x) => x.air, 2000)
  st = await landed()
  check(s, 'one jump: caught in the air, and caught where it comes back', inAir.air && inAir.caught && st.caught && rel(st)[1] === 0, { inAir, landed: st })
  // The second press as soon as the first has left the ground; then the first frame after the walk says the second jump is made.
  await page.keyboard.press('Space')
  await until((x) => x.air, 2000)
  await page.keyboard.press('Space')
  const twice = await until((x) => !x.air || (x.doubled && !x.caught), 3000)
  st = await landed()
  check(s, 'a second jump in the air lets go; the landing on Mossweave has you again', twice.air && twice.doubled && !twice.caught && twice.gravity && st.caught && st.gravity, { inAir: twice, landed: st, at: rel(st) })

  // 5. A tap on CAUGHT lets go and gravity stays on; then the same riser is climbed, as the walk climbs two.
  if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true })
  else await page.locator('.terrain-gravity').first().click()
  await page.waitForTimeout(800)
  st = await state()
  check(s, 'a tap on CAUGHT lets go, gravity stays on, and the button reads GRAVITY', !st.caught && st.gravity && st.face === 'GRAVITY', st)
  await shot('5-let-go')
  st = await walk('KeyW', (x) => rel(x)[2] >= 11, 30)
  check(s, 'let go, the riser of two blocks is climbed', rel(st)[2] >= 11 && rel(st)[1] === 2, { at: rel(st) })
  await page.waitForTimeout(800)
  st = await state()
  check(s, 'and on top of it, Mossweave has you again', st.caught, st)
  await shot('5-on-the-riser')

  // 6. With GRAVITY off it never has you.
  await page.keyboard.press('KeyZ')
  await page.waitForTimeout(500)
  st = await state()
  check(s, 'Z while caught lets go and leaves gravity on', !st.caught && st.gravity, st)
  await page.keyboard.press('KeyZ')
  await page.waitForTimeout(800)
  st = await state()
  check(s, 'with GRAVITY off, standing on Mossweave, it does not have you and the button reads DOWN', !st.caught && !st.gravity && (size.touch ? st.face === 'DOWN' : st.face === 'GRAVITY'), st)
  await shot('6-gravity-off')
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
