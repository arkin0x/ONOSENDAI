/**
 * well-item-shots.mjs: the Wells (owner's design, 2026-12-31, step 2), end to end in a page at `?ship=1&materials=1&wells=1`
 * (preview grants only):
 *   well8-taught       eight Singularity cores compiled into Well Core 8, which teaches the Gravity Well blueprint
 *   well8-card         the Gravity Well blueprint in BLUEPRINTS, EXAMINE: its recipe, its middle any Well Core
 *   well8-build        the 117 blocks of Well 8 standing, the cross on them saying Well 8
 *   well8-prize        the Well 8 they make
 *   well8-bar          the six Wells on the bar, Well 8 in hand
 *   well8-place-card   PLACE with Well 8 in hand: the gravity well card, 8 cores only
 *   well8-placed       the gravity well of 8 cores standing where it was placed, its core 16 gibsons across, Well 8 gone from the bag
 *   well1-beside-well8 a Well 1 placed in front of it: a well of one core, its core 2 gibsons across, beside the 8
 *   well8-picked-up    PLACE on it again: picked up, Well 8 back in the bag, no well
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/well-item-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=1440x900 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/well-item-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
]
const WELL_8 = 81, WELL_CORE_8 = 75, CORE = 196, COMPILER = 1000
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

  const kit = await page.evaluate(async () => { const c = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts; return [78, 79, 80, 81, 82, 83, 68, 41, 65, 196].map((id) => c[id] ?? 0) })
  console.log(`[${name}] kit Wells 1..32, Coil, Cobaltine, Chromeblade, cores: ${kit.join(' ')}`)
  check(name, 'the preview holds one Well of each size and the blocks for one more', kit.slice(0, 6).every((n) => n >= 1) && kit[6] >= 6 && kit[7] >= 20 && kit[8] >= 90, kit.join(' '))
  await dropUnlocks()

  // 1. Eight cores compiled into Well Core 8 (2 x 2 x 2): the Well 8 blueprint is taught.
  const eight = []
  for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) eight.push([x - 1, y - 1, 4 + z, CORE])
  console.log(`[${name}] Well Core 8 ${await place(eight)}`)
  await aim(); await hold(COMPILER); await page.waitForTimeout(2500)
  console.log(`[${name}] cross on eight cores: ${await label()}`)
  const before8 = await count(WELL_CORE_8)
  await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
  for (let i = 0; i < 60; i++) { await page.waitForTimeout(1000); if (i > 8) break }
  await page.locator('button', { hasText: 'TAKE ALL' }).first().click({ timeout: 10000 }).catch(() => console.log(`[${name}] no TAKE ALL`))
  for (let i = 0; i < 20 && (await count(WELL_CORE_8)) <= before8; i++) await page.waitForTimeout(500)
  check(name, 'eight cores made Well Core 8, taken', (await count(WELL_CORE_8)) === before8 + 1, `${await count(WELL_CORE_8)}`)
  let taught = false
  for (let i = 0; i < 30 && !taught; i++) { await page.waitForTimeout(1000); taught = (await queue()).some((k) => k.endsWith('/game:gravity-well')) }
  check(name, 'compiling Well Core 8 taught the Gravity Well blueprint', taught, JSON.stringify(await queue()))
  await page.waitForTimeout(1500)
  await shot('well8-taught')
  await dismiss()
  await dropUnlocks()
  await page.keyboard.press('Escape'); await page.waitForTimeout(1000)

  // 2. Its blueprint in BLUEPRINTS, EXAMINE.
  const rowKey = await page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:gravity-well'))?.rowKey ?? null)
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
  check(name, 'the Gravity Well blueprint is in the bag, with EXAMINE', examined[0] && examined[1], `${rowKey} ${JSON.stringify(examined)}`)
  await page.waitForTimeout(5000)
  await shot('well8-card')
  await page.keyboard.press('Escape'); await page.waitForTimeout(800)
  await page.keyboard.press('Escape'); await page.waitForTimeout(1200)

  // 3. The 117 blocks of Well 8, beside where Well Core 8 was made (its cores are gone with the smash), compiled.
  const blocks = await page.evaluate(async () => {
    const { WELL_RECIPES } = await import('/src/lib/gravityWell/wellItem.ts')
    const a = WELL_RECIPES.get(8), [X, , Z] = a.size, out = []
    a.cells.forEach((id, i) => { if (id) out.push([(i % X) - 2, Math.floor(i / (X * Z)) - 2, (Math.floor(i / X) % Z) + 4, id]) })
    return out
  })
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().carry(41, 20) })
  const wells0 = await count(WELL_8)
  console.log(`[${name}] Well 8 ${await place(blocks)}`)
  await aim(); await hold(COMPILER)
  let cross = ''
  for (let i = 0; i < 20 && !/Well 8$/.test(cross); i++) { await page.waitForTimeout(500); cross = String(await label()) }
  check(name, 'the cross on the 117 blocks says Well 8', /(^|: )Well 8$/.test(cross), cross)
  await shot('well8-build')
  const made = await smash('well8', WELL_8)
  check(name, 'they made one Well 8, taken', made === 1, `${made} (held ${await count(WELL_8)}, had ${wells0})`)
  await page.keyboard.press('Escape'); await page.waitForTimeout(1500)
  await dropUnlocks()

  // 4. The six on the bar, Well 8 in hand.
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; for (let id = 78; id <= 83; id++) if (!t.getState().inventory.hotbar.includes(id)) t.getState().assignSlot(id, id - 76) })
  await hold(WELL_8); await aim()
  await page.waitForTimeout(4000)
  await shot('well8-bar')

  // 5. PLACE with Well 8 in hand: the card, 8 cores only; PLACE on it.
  const cell = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow()); return [hx, hy, hz + 16] })
  const before = await count(WELL_8)
  const opened = await page.evaluate(async (cell) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; t.getState().place(null, { cell, eye: null }); return JSON.stringify((await import('/src/store/useGravityWells.ts')).useGravityWells.getState().placing, (_k, v) => (typeof v === 'bigint' ? String(v) : v)) }, cell)
  await page.waitForTimeout(1500)
  const steps = await page.evaluate(() => [...document.querySelectorAll('.wellplace__choices[aria-label="Cores"] button')].map((b) => b.textContent))
  check(name, 'PLACE with Well 8 opens the card with 8 cores only', /"item":8/.test(opened) && JSON.stringify(steps) === '["8"]', `${opened} ${JSON.stringify(steps)}`)
  await shot('well8-place-card')
  await page.locator('.wellplace__place').click()
  let placed = null
  for (let i = 0; i < 20 && !placed; i++) {
    await page.waitForTimeout(500)
    placed = await page.evaluate(async () => { const g = await import('/src/store/useGravityWells.ts'); const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey; const w = g.ownWellsStanding(me); return w.length ? `${w.length} well(s), cores ${w.map((x) => x.fields.cores).join(',')}, test ${w.map((x) => x.test).join(',')}` : null })
  }
  check(name, 'a gravity well of 8 cores stands there, Well 8 spent', /cores 8$|cores 8,/.test(String(placed)) && (await count(WELL_8)) === before - 1, `${placed}; held ${await count(WELL_8)} of ${before}`)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; t.getState().selectSlot(t.getState().inventory.hotbar.indexOf(1000)) })
  await aim()
  await page.waitForTimeout(5000)
  await shot('well8-placed')

  // A Well 1 set down in front of it, to compare: a core of radius 1 beside one of radius 8.
  await hold(78)
  const near = [cell[0] - 2, cell[1] - 1, cell[2] - 11]
  await page.evaluate(async (near) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().place(null, { cell: near, eye: null }) }, near)
  await page.waitForTimeout(1200)
  await page.locator('.wellplace__place').click().catch(() => console.log(`[${name}] no card for Well 1`))
  let two = ''
  for (let i = 0; i < 20 && !/cores 8,1|cores 1,8/.test(two); i++) { await page.waitForTimeout(500); two = await page.evaluate(async () => { const g = await import('/src/store/useGravityWells.ts'); const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey; return `cores ${g.ownWellsStanding(me).map((x) => x.fields.cores).join(',')}` }) }
  check(name, 'a Well 1 placed beside it is a well of 1 core', /cores 8,1|cores 1,8/.test(two), two)
  await hold(COMPILER); await aim()
  await page.waitForTimeout(4000)
  await shot('well1-beside-well8')
  await hold(78)
  await page.evaluate(async (near) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().place(null, { cell: near, eye: null }) }, near)
  await page.waitForTimeout(1500)

  // 6. PLACE on it again with a Well in hand: picked up, the Well back.
  await hold(WELL_8)
  await page.evaluate(async (cell) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().place(null, { cell, eye: null }) }, cell)
  let left = 1
  for (let i = 0; i < 20 && left; i++) { await page.waitForTimeout(500); left = await page.evaluate(async () => { const g = await import('/src/store/useGravityWells.ts'); const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey; return g.ownWellsStanding(me).length }) }
  for (let i = 0; i < 10 && (await count(WELL_8)) < before; i++) await page.waitForTimeout(500)
  check(name, 'picked up: no well, Well 8 back in the bag', left === 0 && (await count(WELL_8)) === before, `${left} standing; held ${await count(WELL_8)} of ${before}`)
  await page.waitForTimeout(3000)
  await shot('well8-picked-up')
  await ctx.close()
}
await browser.close()
console.log(`events sent: ${sent}; ${bad ? `${bad} FAILED` : 'all checks passed'}`)
process.exit(bad ? 1 : 0)
