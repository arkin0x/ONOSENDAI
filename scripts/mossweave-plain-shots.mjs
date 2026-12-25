/**
 * mossweave-plain-shots.mjs: what Mossweave looks like, close up, in a page opened as a player opens it: a column of
 * it four high standing on rock, one piece alone beside it, a small wall of it standing free, and its picture in the
 * hotbar. Made for the owner's before and after of the points coming off it (2026-12-25: "i dont like the polygonal
 * spikes on the mossweave icon nor models"); it asks for nothing newer than Mossweave itself, so it runs on either.
 * At 412x915 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host blocked,
 * so nothing reaches a relay.
 *
 *   node scripts/mossweave-plain-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-plain-shots'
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


  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 200); t.carry(1, 600) })
  const scene = []
  for (let z = -4; z <= 8; z++) for (let x = -8; x <= 8; x++) scene.push([x, -1, z, 1])
  // The column, two blocks ahead; one alone to its right; a wall three by three to its left, a little further.
  for (let y = 0; y <= 3; y++) scene.push([0, y, 2, 71])
  scene.push([2, 0, 2, 71])
  for (let y = 0; y <= 2; y++) for (let x = -5; x <= -3; x++) scene.push([x, y, 4, 71])
  check(s, 'the scene was built', (await place(scene)) === scene.length)
  // Mossweave in the hand, in the hotbar's fourth place: its picture is in the bar.
  const slot = await page.evaluate(async () => { const st = (await import('/src/store/useTerrain.ts')).useTerrain.getState; if (!st().inventory.hotbar.includes(71)) st().assignSlot(71, 3); const at = st().inventory.hotbar.indexOf(71); st().selectSlot(at); return at })
  check(s, 'Mossweave is in the hotbar', slot >= 0, slot)
  await page.waitForTimeout(6000)
  await quiet()
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})
  await page.waitForTimeout(800)
  await shot('1-column')
  await look(0, -22); await shot('1-column-top'); await look(0, 22)
  await look(0, 24); await shot('1-column-foot'); await look(0, -24)
  await look(38, 12); await shot('2-alone'); await look(-38, -12)
  await look(-48, 0); await shot('3-wall'); await look(48, 0)
  // The hotbar by itself, as large as the screen draws it.
  const bar = await page.evaluate(() => { const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; const b = [...document.querySelectorAll('.terrain-hotbar')].find(shown); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.max(0, r.x - 6), y: Math.max(0, r.y - 6), width: Math.min(innerWidth, r.width + 12), height: r.height + 12 } })
  check(s, 'the hotbar is on screen', bar !== null && bar.width > 40, bar)
  if (bar) { await page.screenshot({ path: `${OUT}/4-hotbar-${s}.png`, clip: bar }); console.log(`${s} 4-hotbar`) }
  // The bag, where its picture is larger.
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  await page.evaluate(() => { const g = [...document.querySelectorAll('.terrain-sheet__grid')].pop(); g?.lastElementChild?.scrollIntoView({ block: 'center' }) })
  await page.waitForTimeout(600)
  await shot('5-bag')
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
