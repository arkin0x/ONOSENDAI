/**
 * mossweave-shots.mjs: Mossweave as anyone meets it, in a page opened as a player opens it: its recipe built by hand
 * (a layer of Mossveil on a layer of Umberslate) and smashed, the 12 taken, then a sheet of it set in a floor, a wall of
 * it standing free, one piece alone, a walk across it with GRAVITY on (the footfalls it lights, and their fading), and
 * the bag. At 412x915 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host
 * blocked, so nothing reaches a relay.
 *
 *   node scripts/mossweave-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-shots'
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

  // 1. The recipe, by hand, in the air: Umberslate under, Mossveil over.
  const recipe = []
  for (const [y, id] of [[0, 2], [1, 4]]) for (let z = 5; z < 8; z++) for (let x = -1; x <= 1; x++) recipe.push([x, y, z, id])
  check(s, 'all 18 blocks of the recipe placed', (await place(recipe)) === 18)
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(inv.hotbar.indexOf(1000)) })
  await page.waitForTimeout(4000)
  await quiet()
  const cross = await page.evaluate(async () => (await import('/src/lib/blueprint/smashPreview.ts')).useSmashPreview.getState().label)
  console.log(s, 'words at the cross:', JSON.stringify(cross))
  await shot('1-recipe')
  await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
  await page.waitForFunction(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length > 0, null, { timeout: 60000 }).catch(() => check(s, 'a prize came of the smash', false))
  await page.waitForTimeout(12000)
  await shot('2-prize')
  await page.evaluate(async () => { const b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(b.toys[0]?.rowKey ?? null) })
  await page.waitForTimeout(800)
  await shot('3-prize-card')
  await page.locator('.prize-card__take').click().catch(() => check(s, 'the prize card has TAKE', false))
  await page.waitForTimeout(600)
  const took = await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); return { said: t.message, held: t.inventory.counts[71] ?? 0 } })
  check(s, 'the smash gave 12 Mossweave', took.held === 12, took)

  // 2. In the world: a rock floor with a sheet set in it under you, a wall standing free, a step, and one piece alone.
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 300); t.carry(1, 700) })
  const scene = []
  const moss = (x, z) => x >= -2 && x <= 2 && z >= -1 && z <= 12
  for (let z = -4; z <= 13; z++) for (let x = -9; x <= 9; x++) scene.push([x, -1, z, moss(x, z) ? 71 : 1])
  for (let y = 0; y <= 3; y++) for (let x = -7; x <= -3; x++) scene.push([x, y, 9, 71])
  for (const [x, y, z] of [[3, 0, 9], [4, 0, 9], [3, 0, 10], [4, 0, 10], [4, 1, 10]]) scene.push([x, y, z, 71])
  scene.push([5, 0, 5, 71])
  // A wall beside the sheet, near enough to see its pile: face on when you turn to it, at a glance as you look along it.
  for (let y = 0; y <= 3; y++) for (let z = -3; z <= 3; z++) scene.push([-3, y, z, 71])
  check(s, 'the scene was built', (await place(scene)) === scene.length)
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(Math.max(0, inv.hotbar.indexOf(1000))) })
  await page.waitForTimeout(5000)
  await quiet()
  await shot('4-velvet')
  await look(0, 40); await shot('5-look-a'); await look(0, -65); await shot('5-look-b'); await look(0, 25)
  await look(60, 0); await shot('6-side-a'); await look(-120, 0); await shot('6-side-b'); await look(60, 0)
  // Nearer looks: down at the sheet, the near wall face on, and the sheet's edge against the rock on either hand.
  await look(0, 65); await shot('7-floor'); await look(0, -65)
  await look(90, 0); await shot('7-wall-a'); await look(0, 35); await shot('7-edge-a'); await look(0, -35)
  await look(-180, 0); await shot('7-wall-b'); await look(0, 35); await shot('7-edge-b'); await look(0, -35); await look(90, 0)

  // 3. A walk across it with GRAVITY on: the footfalls it lights, then their fading.
  const lit = () => page.evaluate(async () => {
    const m = await import('/src/lib/materials/mossSteps.ts'), t = await import('/src/store/useTerrain.ts')
    const rows = Array.from({ length: m.STEPS }, () => ({ v: [0, 0, 0, 0], set(x, y, z, w) { this.v = [x, y, z, w] } })), stand = { v: [0, 0, 0, 0], set(x, y, z, w) { this.v = [x, y, z, w] } }
    m.writeMossSteps(rows, stand, t.offsetOf(t.terrainSession, t.headNow()), performance.now() / 1000)
    return { lit: rows.filter((r) => r.v[3] < m.STEP_FADE_S).length, standing: stand.v[3] === 1 }
  })
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false }) })
  await page.waitForTimeout(1500)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})
  // Forward and back, so the walk stays on the sheet; a slow machine draws few frames, so it walks until a footfall has landed.
  let after = await lit()
  for (let i = 0; i < 8 && !(after.lit > 0 && after.standing); i++) { const key = i % 2 ? 'KeyS' : 'KeyW'; await page.keyboard.down(key); await page.waitForTimeout(900); await page.keyboard.up(key); after = await lit() }
  check(s, 'walking on it lit footfalls, and where you stand', after.lit > 0 && after.standing, after)
  await shot('8-footfalls'); await look(0, 35); await shot('8-footfalls-near'); await look(0, 35); await shot('8-footfalls-a'); await look(0, -100); await shot('8-footfalls-b'); await look(0, 30)
  await page.waitForTimeout(4500)
  const later = await lit()
  check(s, 'the footfalls faded, and where you stand is still lit', later.lit === 0 && later.standing, later)
  await shot('9-faded')

  // The matched pair: one spot of the floor seen at a low angle from 6 blocks back, then from straight above it.
  const where = () => page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); return t.offsetOf(t.terrainSession, t.headNow()).map(Number) })
  await look(0, 12); await shot('9-pair-glance'); await look(0, -12)
  const from = await where()
  let gone = 0
  for (let i = 0; i < 60 && gone < 6; i++) { await page.keyboard.down('KeyW'); await page.waitForTimeout(250); await page.keyboard.up('KeyW'); const at = await where(); gone = Math.hypot(at[0] - from[0], at[2] - from[2]) }
  check(s, 'walked 6 blocks on to the spot', gone >= 6 && gone < 7.5, gone)
  await page.waitForTimeout(4500)
  await look(0, 85); await shot('9-pair-face-on'); await look(0, -85)

  // The ring where you stand, three ways from one spot with one camera: as it was, as it is, and softer still.
  await look(0, 85)
  for (const [name, gain] of [['was', 0.45 / 0.34], ['now', 1], ['softer', 0.24 / 0.34]]) {
    await page.evaluate(async (gain) => { (await import('/src/lib/materials/mossSteps.ts')).mossRing.gain = gain }, gain)
    await page.waitForTimeout(1200)
    await shot(`11-ring-${name}`)
  }
  await page.evaluate(async () => { (await import('/src/lib/materials/mossSteps.ts')).mossRing.gain = 1 })
  await look(0, -85)

  // 4. The bag.
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  await page.evaluate(() => { const g = [...document.querySelectorAll('.terrain-sheet__grid')].pop(); g?.lastElementChild?.scrollIntoView({ block: 'center' }) })
  await page.waitForTimeout(600)
  await shot('10-bag')
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
