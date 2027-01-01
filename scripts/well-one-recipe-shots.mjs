/**
 * well-one-recipe-shots.mjs: ONE Gravity Well blueprint for the six Wells (owner, 2026-12-31: "there's only one gravity
 * well recipe and you can just swap in any well core size you want"), in a page at `?ship=1&materials=1&wells=1`
 * (preview grants only):
 *   gw-taught        eight Singularity cores compiled into Well Core 8, which teaches the Gravity Well blueprint
 *   gw-card          BLUEPRINTS: the one Gravity Well card, no card for each size
 *   gw-examine       its EXAMINE: the middle "Any Well Core" (and gw-examine-parts, its parts list)
 *   gw-well2-build   the 117 blocks round a Well Core 2, the cross saying Well 2; gw-well2-prize the Well 2 they make
 *   gw-well16-build  the same layout round a Well Core 16, the cross saying Well 16; gw-well16-prize the Well 16
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/well-one-recipe-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=1440x900 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/well-one-recipe-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
]
const WELL_2 = 79, WELL_16 = 82, WELL_CORE_2 = 73, WELL_CORE_8 = 75, WELL_CORE_16 = 76, CORE = 196, COMPILER = 1000
const CARD = 'game:gravity-well'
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
  await page.goto(`${URL}?ship=1&materials=1&wells=1`)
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
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  // Open air all round, yours to build in.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
    ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
  })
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
  const aim = () => page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.yaw = 0; ti.pitch = 0; ti.hover = { x: 0, y: 0 } })
  const hold = (id) => page.evaluate(async (id) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; const s = t.getState(); if (!s.inventory.hotbar.includes(id)) s.assignSlot(id, 8); t.getState().selectSlot(t.getState().inventory.hotbar.indexOf(id)) }, id)
  const label = () => page.evaluate(async () => (await import('/src/lib/blueprint/smashPreview.ts')).useSmashPreview.getState().label)
  const toys = () => page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length)
  /** SMASH with the Compiler at the cross, and every prize taken. */
  const smash = async (what, id) => {
    const before = await count(id), had = await toys()
    await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
    for (let i = 0; i < 90; i++) { await page.waitForTimeout(1000); if ((await toys()) > had && i > 8) break }
    await shot(`${what}-prize`)
    await page.locator('button', { hasText: 'TAKE ALL' }).first().click({ timeout: 10000 }).catch(() => console.log(`[${name}] no TAKE ALL`))
    for (let i = 0; i < 20 && (await count(id)) <= before; i++) await page.waitForTimeout(500)
    return (await count(id)) - before
  }
  const queue = () => page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.getState().queue.map((u) => u.rowKey))
  const dropUnlocks = () => page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })

  await dropUnlocks()
  // The blocks of two Wells, and a Well Core 2 and a Well Core 16 for their middles.
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (const [id, n] of [[68, 12], [41, 40], [65, 180], [73, 1], [76, 1]]) t.carry(id, n) })

  // 1. Eight cores compiled into Well Core 8 (2 x 2 x 2): the one Gravity Well blueprint is taught.
  const eight = []
  for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) eight.push([x - 1, y - 1, 4 + z, CORE])
  console.log(`[${name}] Well Core 8 ${await place(eight)}`)
  await aim(); await hold(COMPILER); await page.waitForTimeout(2500)
  const before8 = await count(WELL_CORE_8)
  await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
  for (let i = 0; i < 60; i++) { await page.waitForTimeout(1000); if (i > 8) break }
  await page.locator('button', { hasText: 'TAKE ALL' }).first().click({ timeout: 10000 }).catch(() => console.log(`[${name}] no TAKE ALL`))
  for (let i = 0; i < 20 && (await count(WELL_CORE_8)) <= before8; i++) await page.waitForTimeout(500)
  check(name, 'eight cores made Well Core 8, taken', (await count(WELL_CORE_8)) === before8 + 1, `${await count(WELL_CORE_8)}`)
  let taught = false
  for (let i = 0; i < 30 && !taught; i++) { await page.waitForTimeout(1000); taught = (await queue()).some((k) => k.endsWith(`/${CARD}`)) }
  check(name, 'compiling Well Core 8 taught the Gravity Well blueprint', taught, JSON.stringify(await queue()))
  await page.waitForTimeout(1500)
  await shot('gw-taught')
  await dismiss()
  await dropUnlocks()
  await page.keyboard.press('Escape'); await page.waitForTimeout(1000)

  // 2. BLUEPRINTS: one card for the Wells. EXAMINE: its middle any Well Core.
  const cards = await page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.map((c) => c.rowKey.split('/')[1]).filter((id) => /^game:(well-\d|gravity-well)/.test(id)))
  check(name, 'one Gravity Well card, none for a size', JSON.stringify(cards) === JSON.stringify([CARD]), JSON.stringify(cards))
  const rowKey = await page.evaluate(async (card) => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.find((c) => c.rowKey.endsWith(`/${card}`))?.rowKey ?? null, CARD)
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, rowKey)
  await page.waitForTimeout(1500)
  const listed = await page.evaluate(async (rowKey) => {
    const sel = `li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector(sel)) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const row = document.querySelector(sel)
    row?.scrollIntoView({ block: 'center' })
    return { row: !!row, wells: [...document.querySelectorAll('li[data-blueprint]')].filter((li) => /Well/.test(li.textContent ?? '')).map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').slice(0, 60)) }
  }, rowKey)
  check(name, 'the Gravity Well card is listed, alone among the Wells', listed.row && listed.wells.filter((t) => /Gravity Well/.test(t)).length === 1 && !listed.wells.some((t) => /Well (1|2|4|8|16|32)\b/.test(t) && !/Gravity Well|Well Core/.test(t)), JSON.stringify(listed))
  await page.waitForTimeout(2500)
  await shot('gw-card')
  const examined = await page.evaluate(async (rowKey) => {
    const row = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`)
    if (!row) return false
    let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
    if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
    ex?.click()
    return !!ex
  }, rowKey)
  check(name, 'EXAMINE opens', examined)
  await page.waitForTimeout(5000)
  await shot('gw-examine')
  const any = await page.evaluate(() => { const el = [...document.querySelectorAll('.bp-ex__pname')].find((e) => e.textContent === 'Any Well Core'); el?.scrollIntoView({ block: 'center' }); return [...document.querySelectorAll('.bp-ex__part')].map((p) => (p.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean) })
  check(name, 'its parts: Any Well Core x 1 beside the shell', any.some((t) => /^Any Well Core\s*× 1$/.test(t)) && any.some((t) => /^Chromeblade\s*× 90$/.test(t)), JSON.stringify(any))
  await page.waitForTimeout(2500)
  await shot('gw-examine-parts')
  await page.keyboard.press('Escape'); await page.waitForTimeout(800)
  await page.keyboard.press('Escape'); await page.waitForTimeout(1200)

  // 3. The same layout round a Well Core 2, then round a Well Core 16: the cross names each, each makes its own Well.
  for (const [core, well, x] of [[WELL_CORE_2, WELL_2, 2], [WELL_CORE_16, WELL_16, 16]]) {
    const blocks = await page.evaluate(async (core) => {
      const { WELL_GUIDE } = await import('/src/lib/gravityWell/wellItem.ts')
      const a = WELL_GUIDE, [X, , Z] = a.size, out = []
      a.cells.forEach((id, i) => { if (id) out.push([(i % X) - 2, Math.floor(i / (X * Z)) - 2, (Math.floor(i / X) % Z) + 4, id === 255 ? core : id]) })
      return out
    }, core)
    const had = await count(well)
    console.log(`[${name}] Well ${x} ${await place(blocks)}`)
    await aim(); await hold(COMPILER)
    let cross = ''
    for (let i = 0; i < 20 && !new RegExp(`Well ${x}$`).test(cross); i++) { await page.waitForTimeout(500); cross = String(await label()) }
    check(name, `the cross on the layout round a Well Core ${x} says COMPILES: Well ${x}`, cross === `COMPILES: Well ${x}`, cross)
    await shot(`gw-well${x}-build`)
    const made = await smash(`gw-well${x}`, well)
    check(name, `it made one Well ${x}, taken`, made === 1, `${made} (held ${await count(well)}, had ${had})`)
    await page.keyboard.press('Escape'); await page.waitForTimeout(1500)
    await dropUnlocks()
  }
  await ctx.close()
}
await browser.close()
console.log(`events sent: ${sent}; ${bad ? `${bad} FAILED` : 'all checks passed'}`)
process.exit(bad ? 1 : 0)
