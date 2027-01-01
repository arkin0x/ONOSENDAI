/**
 * wellcore-upright-shots.mjs: the Well Cores standing upright (owner, 2026-12-31: "Well Core 16 should be standing upright
 * in 4 columns of 4, not laying on its side. They are supposed to be rotationally invariant toward the black sun"),
 * end to end in a page at `?ship=1&materials=1` (preview grants only):
 *   wc16-upright-build   sixteen Singularity cores standing upright, four columns of four (+Y): the cross says Well Core 16
 *   wc16-upright-prize   the Well Core 16 they make
 *   wellcores-row        the six Well Cores in a row in the world, 1 to 32, and on the bar, with further off
 *   wc16-upright-vs-lying sixteen standing upright beside sixteen lying on a side (4 x 2 x 2)
 *   wc16-lying-build     sixteen lying on a side where the upright ones stood: the cross says TURNED, no Well Core
 *   wc16-card            Well Core 16's blueprint, EXAMINE: its four columns upright
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/wellcore-upright-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=1440x900 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/wellcore-upright-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 180000 }); console.log(`[${name}] shot ${what}`) }
  await page.goto(`${URL}?ship=1&materials=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  // Open air all round, yours to build in.
  const clear = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
    ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
  })
  await clear()
  const look = () => page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.yaw = 0; ti.pitch = 0 })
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
    return `${n} of ${blocks.length} placed${st().message ? `: ${st().message}` : ''}`
  }, blocks)
  const count = (id) => page.evaluate(async (id) => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts[id] ?? 0, id)
  /** SMASH with the Compiler at the cross, and the prize it made taken. */
  const smash = async (what) => {
    await look()
    await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; const inv = t.getState().inventory; t.getState().selectSlot(inv.hotbar.indexOf(1000)) })
    await page.waitForTimeout(3500)
    console.log(`[${name}] cross before ${what}: ${await page.evaluate(async () => (await import('/src/lib/blueprint/smashPreview.ts')).useSmashPreview.getState().label)}`)
    await shot(`${what}-build`)
    const before = await page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length)
    await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
    await page.waitForFunction(async (n) => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length > n, before, { timeout: 90000 }).catch(() => console.log(`[${name}] NO PRIZE for ${what}`))
    await page.waitForTimeout(9000)
    await shot(`${what}-prize`)
    const prize = await page.evaluate(async () => { const b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); const toy = b.toys[b.toys.length - 1]; (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(toy?.rowKey ?? null); return JSON.stringify(toy ?? null).slice(0, 240) })
    await page.waitForTimeout(800)
    await page.locator('.prize-card__take').click().catch(() => console.log(`[${name}] no TAKE for ${what}`))
    await page.waitForTimeout(600)
    return prize
  }

  // Placed blocks stay put here (clear() resets the ground only), so each part has its own spot and nothing touches.
  // The cross aims where the mouse is on a desktop (terrain/TerrainView.tsx): the middle of the screen, as a phone's cross.
  const aim = () => page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.yaw = 0; ti.pitch = 0; ti.hover = { x: 0, y: 0 } })
  const box = (sx, sy, sz, at) => { const b = []; for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) b.push([at[0] + x, at[1] + y, at[2] + z, 196]); return b }
  const label = () => page.evaluate(async () => (await import('/src/lib/blueprint/smashPreview.ts')).useSmashPreview.getState().label)
  const compiler = () => page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; const inv = t.getState().inventory; t.getState().selectSlot(inv.hotbar.indexOf(1000)) })
  const cores = await count(196)
  check(name, 'the preview holds 32 Singularity cores to build with', cores >= 32, `${cores}`)

  // 1. Upright, four columns of four (2 x 4 x 2): Well Core 16, smashed (so it is gone after).
  const wc0 = await count(76)
  console.log(`[${name}] upright ${await place(box(2, 4, 2, [-1, -1, 4]))}`)
  await aim(); await compiler()
  let up = ''
  for (let i = 0; i < 20 && !/Well Core 16/.test(up); i++) { await page.waitForTimeout(500); up = String(await label()) }
  check(name, 'the cross on sixteen cores standing upright says Well Core 16', /Well Core 16/.test(String(up)), String(up))
  await shot('wc16-upright-build')
  await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
  // The prize stands at the cross until taken (prize toy, TAKE ALL).
  const toys0 = await page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length)
  for (let i = 0; i < 90; i++) { await page.waitForTimeout(1000); if (await page.evaluate(async (n) => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length > n, toys0 - 1) && i > 8) break }
  await shot('wc16-upright-prize')
  const prize = await page.evaluate(async () => { const b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); const toy = b.toys[b.toys.length - 1]; return toy ? JSON.stringify(toy).slice(0, 160) : 'none' })
  console.log(`[${name}] prize ${prize}`)
  await page.locator('button', { hasText: 'TAKE ALL' }).first().click({ timeout: 10000 }).catch(() => console.log(`[${name}] no TAKE ALL`))
  for (let i = 0; i < 20 && (await count(76)) <= wc0; i++) await page.waitForTimeout(500)
  check(name, 'sixteen cores standing upright made one Well Core 16, taken', (await count(76)) === wc0 + 1, `held ${await count(76)}`)
  await page.keyboard.press('Escape'); await page.waitForTimeout(1500)

  // 2. Further off, out of reach: the six Well Cores in a row above, and sixteen standing upright (left) beside sixteen
  // lying on a side (right). (The camera here looks level, whatever the pitch.)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (let id = 72; id <= 77; id++) t.carry(id, 2); t.carry(196, 32) })
  console.log(`[${name}] row ${await place([72, 73, 74, 75, 76, 77].map((id, i) => [2 * i - 5, 3, 9, id]))}`)
  console.log(`[${name}] side by side ${await place([...box(2, 4, 2, [-3, -2, 14]), ...box(4, 2, 2, [0, -2, 14])])}`)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (let id = 72; id <= 77; id++) if (!t.inventory.hotbar.includes(id)) t.assignSlot(id, id - 70); t.selectSlot(t.inventory.hotbar.indexOf(76)) })
  await page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })
  await page.waitForTimeout(6000)
  await shot('wellcores-row')
  // The Compiler in hand: no Well Core ghost in front.
  await compiler(); await page.waitForTimeout(2500)
  await shot('wc16-upright-vs-lying')

  // 3. The same sixteen lying on a side (4 x 2 x 2), where the upright ones stood: no Well Core, TURNED.
  const before = await count(196)
  console.log(`[${name}] lying ${await place(box(4, 2, 2, [-2, -1, 4]))}`)
  await aim(); await compiler()
  let lying = ''
  for (let i = 0; i < 20 && !lying; i++) { await page.waitForTimeout(500); lying = String(await label()) }
  check(name, 'all sixteen lying cores placed', (await count(196)) === before - 16, `${await count(196)} left of ${before}`)
  check(name, 'sixteen cores lying on a side compile no Well Core: TURNED', lying === 'TURNED', String(lying))
  await shot('wc16-lying-build')

  // 4. Well Core 16's blueprint, EXAMINE.
  const rowKey = await page.evaluate(async () => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const find = () => useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:well-core-16'))?.rowKey ?? null
    if (find()) return find()
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const gift = g.gameGifts().find((x) => x.cardId === 'game:well-core-16')
    if (!gift) return null
    const views = await gift.draw()
    useBlueprints.getState().addGame({ lookup: gift.lookup, record: await g.giftRecord(gift, views) })
    return find()
  })
  await page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, rowKey)
  await page.waitForTimeout(1500)
  const examined = await page.evaluate(async (rowKey) => {
    const sel = `li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector(sel)) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const held = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))
    if (!document.querySelector(sel)) held?.click()
    await new Promise((r) => setTimeout(r, 800))
    const row = document.querySelector(sel)
    row?.scrollIntoView({ block: 'center' })
    if (!row) return [false, false]
    let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
    if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
    ex?.click()
    return [true, !!ex]
  }, rowKey)
  check(name, 'the Well Core 16 blueprint is in the bag, with EXAMINE', examined[0] && examined[1], `${rowKey} ${JSON.stringify(examined)}`)
  await page.waitForTimeout(5000)
  await shot('wc16-card')
  await ctx.close()
}
await browser.close()
console.log(`events sent: ${sent}; ${bad ? `${bad} FAILED` : 'all checks passed'}`)
process.exit(bad ? 1 : 0)
