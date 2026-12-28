/**
 * mossweave-nonfluid-shots.mjs: Mossweave with Fluid WALK off, the step WALK (the owner, 2026-12-28: "bug: mossweave
 * does not work in non-fluid walk mode"). A rock floor and a Mossweave wall ahead. Walked into with single presses, the
 * wall has you, the view comes round so the wall is under your feet and the button reads CAUGHT; you walk on up it,
 * still caught. Built from mossweave-walls-shots.mjs, which walks the same wall in fluid WALK.
 * At 390x844 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host blocked,
 * so nothing reaches a relay.
 *
 *   node scripts/mossweave-nonfluid-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-nonfluid-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 390, h: 844, touch: true }].filter((s) => !process.env.W || Number(process.env.W) === s.w)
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
  // A rock floor; the wall ahead, nine high: Mossweave from x -3 to 3.
  for (let z = -6; z <= 6; z++) for (let x = -8; x <= 8; x++) scene.push([x, -1, z, 1])
  for (let y = 0; y <= 8; y++) for (let x = -3; x <= 3; x++) scene.push([x, y, 4, 71])
  check(s, 'the scene was built', (await place(scene)) === scene.length)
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
    const fluid = (await import('/src/store/fluidSwitch.ts')).fluidOn()
    return { fluid, caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, gravity: w.useWalk.getState().gravity, face, at, air: f !== null || w.useWalk.getState().falling, down: `${d.dir > 0 ? '+' : '-'}${d.axis}`, up: `${up.dir > 0 ? '+' : '-'}${up.axis}` }
  })
  const start = (await state()).at
  const rel = (st) => [st.at[0] - start[0], st.at[1] - start[1], st.at[2] - start[2]]
  const walk = async (key, done, most = 90) => { let st = await state(); for (let i = 0; i < most && !done(st); i++) { await page.keyboard.down(key); await page.waitForTimeout(90); await page.keyboard.up(key); await page.waitForTimeout(260); st = await state() } return st }
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.getState().set(false) })
  await page.waitForTimeout(2500)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})

  let st = await state()
  check(s, 'the step WALK: fluid off, gravity on, nothing has you on the rock', !st.fluid && st.gravity && !st.caught && st.up === '+y', st)
  // Up to the wall, then a few single presses into it.
  st = await walk('KeyW', (x) => rel(x)[2] >= 3 || x.caught, 40)
  st = await walk('KeyW', (x) => x.caught, 4)
  await page.waitForTimeout(1500)
  st = await state()
  check(s, 'walked into, the wall has you: down is into it, the view has come round, and the button reads CAUGHT', st.caught && st.down === '+z' && st.up === '-z' && st.face === 'CAUGHT' && rel(st)[2] === 3, { ...st, at: rel(st) })
  await shot('1-walked-into-the-wall')
  st = await walk('KeyW', (x) => rel(x)[1] >= 3 || !x.caught, 12)
  await page.waitForTimeout(1200)
  st = await state()
  check(s, 'you walk on up the wall, still caught', st.caught && rel(st)[1] >= 3 && rel(st)[2] === 3, { ...st, at: rel(st) })
  await shot('2-up-the-wall')
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
