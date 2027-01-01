/**
 * well-release-shots.mjs: the Wells as released in 2.72.0, with NO `?wells=1` (the grant and its kit stay off; only
 * `?ship=1` for the Sailfin and the test cores), at a desktop's 1440x900 and a phone's 412x915:
 *
 *   rel-taught       eight Singularity cores compiled into Well Core 8, which teaches the Gravity Well blueprint
 *   rel-card         BLUEPRINTS: the one Gravity Well card
 *   rel-examine      its EXAMINE: the middle "Any Well Core"
 *   rel-build        the 117 blocks round the Well Core 8, the cross saying Well 8; rel-prize the Well 8 they make
 *   rel-place-card   PLACE with the Well 8 in hand: the gravity well card, 8 cores only
 *   rel-placed       the gravity well of 8 cores standing where it was placed
 *   rel-tube-behind  seated in the Sailfin in the lowest gear beside it: the orbit tube round the placed Well, from behind
 *   rel-tube-seat    the same from the seat
 *
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/well-release-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=1440x900 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/well-release-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
]
const WELL_8 = 81, WELL_CORE_8 = 75, CORE = 196, COMPILER = 1000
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
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 400)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 180000 }); console.log(`[${name}] shot ${what}`) }
  await page.goto(`${URL}?ship=1`)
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
  // Released, not granted: the Wells open on their own word, the preview's grant off.
  const gate = await page.evaluate(async () => {
    const i = await import('/src/lib/gravityWell/wellItem.ts'), g = await import('/src/lib/gravityWell/wellGrant.ts')
    return { released: i.WELL_ITEM_RELEASED, open: i.wellItemsOpen(), granted: g.wellsGranted() }
  })
  check(name, 'the Wells are released and open with no grant', gate.released && gate.open && !gate.granted, JSON.stringify(gate))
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
  // Open air all round, this page's own, never saved or sent.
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
  const smash = async (what, id) => {
    const before = await count(id), had = await toys()
    await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
    for (let i = 0; i < 90; i++) { await page.waitForTimeout(1000); if ((await toys()) > had && i > 8) break }
    if (what) await shot(what)
    await page.locator('button', { hasText: 'TAKE ALL' }).first().click({ timeout: 10000 }).catch(() => console.log(`[${name}] no TAKE ALL`))
    for (let i = 0; i < 20 && (await count(id)) <= before; i++) await page.waitForTimeout(500)
    return (await count(id)) - before
  }
  const queue = () => page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.getState().queue.map((u) => u.rowKey))
  const dropUnlocks = () => page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })

  await dropUnlocks()
  // The shell's blocks (the Sailfin's grant gives the cores).
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (const [id, n] of [[68, 6], [41, 20], [65, 90]]) t.carry(id, n) })
  if ((await count(CORE)) < 8) await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().carry(196, 8))
  check(name, 'no Well held before any is made (no kit without the grant)', (await page.evaluate(async () => { const c = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts; return [78, 79, 80, 81, 82, 83].reduce((n, id) => n + (c[id] ?? 0), 0) })) === 0)

  // 1. Eight cores compiled into Well Core 8: the Gravity Well blueprint is taught.
  const eight = []
  for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) eight.push([x - 1, y - 1, 4 + z, CORE])
  console.log(`[${name}] Well Core 8 ${await place(eight)}`)
  await aim(); await hold(COMPILER); await page.waitForTimeout(2500)
  const madeCore = await smash(null, WELL_CORE_8)
  check(name, 'eight cores made Well Core 8, taken', madeCore === 1, String(madeCore))
  let taught = false
  for (let i = 0; i < 30 && !taught; i++) { await page.waitForTimeout(1000); taught = (await queue()).some((k) => k.endsWith(`/${CARD}`)) }
  check(name, 'compiling Well Core 8 taught the Gravity Well blueprint', taught, JSON.stringify(await queue()))
  await page.waitForTimeout(1500)
  await shot('rel-taught')
  await dismiss()
  await dropUnlocks()
  await page.keyboard.press('Escape'); await page.waitForTimeout(1000)

  // 2. BLUEPRINTS: the Gravity Well card; EXAMINE.
  const rowKey = await page.evaluate(async (card) => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.find((c) => c.rowKey.endsWith(`/${card}`))?.rowKey ?? null, CARD)
  check(name, 'the Gravity Well card is held', !!rowKey, String(rowKey))
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, rowKey)
  await page.waitForTimeout(1500)
  const listed = await page.evaluate(async (rowKey) => {
    const sel = `li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector(sel)) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const row = document.querySelector(sel)
    row?.scrollIntoView({ block: 'center' })
    return !!row
  }, rowKey)
  check(name, 'the Gravity Well card is listed', listed)
  await page.waitForTimeout(2500)
  await shot('rel-card')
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
  await shot('rel-examine')
  await page.keyboard.press('Escape'); await page.waitForTimeout(800)
  await page.keyboard.press('Escape'); await page.waitForTimeout(1200)

  // 3. The 117 blocks round the Well Core 8, compiled into a Well 8.
  const blocks = await page.evaluate(async () => {
    const { WELL_RECIPES } = await import('/src/lib/gravityWell/wellItem.ts')
    const a = WELL_RECIPES.get(8), [X, , Z] = a.size, out = []
    a.cells.forEach((id, i) => { if (id) out.push([(i % X) - 2, Math.floor(i / (X * Z)) - 2, (Math.floor(i / X) % Z) + 4, id]) })
    return out
  })
  console.log(`[${name}] Well 8 ${await place(blocks)}`)
  await aim(); await hold(COMPILER)
  let cross = ''
  for (let i = 0; i < 20 && !/Well 8$/.test(cross); i++) { await page.waitForTimeout(500); cross = String(await label()) }
  check(name, 'the cross on the 117 blocks says COMPILES: Well 8', cross === 'COMPILES: Well 8', cross)
  await shot('rel-build')
  const made = await smash('rel-prize', WELL_8)
  check(name, 'they made one Well 8, taken', made === 1, String(made))
  await page.keyboard.press('Escape'); await page.waitForTimeout(1500)
  await dropUnlocks()

  // 4. PLACE with the Well 8 in hand: the card, 8 cores only; placed.
  await hold(WELL_8); await aim()
  await page.waitForTimeout(1500)
  const cell = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow()); return [hx, hy, hz + 16] })
  const opened = await page.evaluate(async (cell) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; t.getState().place(null, { cell, eye: null }); return JSON.stringify((await import('/src/store/useGravityWells.ts')).useGravityWells.getState().placing, (_k, v) => (typeof v === 'bigint' ? String(v) : v)) }, cell)
  await page.waitForTimeout(1500)
  const steps = await page.evaluate(() => [...document.querySelectorAll('.wellplace__choices[aria-label="Cores"] button')].map((b) => b.textContent))
  check(name, 'PLACE with Well 8 opens the card with 8 cores only', /"item":8/.test(opened) && JSON.stringify(steps) === '["8"]', `${opened} ${JSON.stringify(steps)}`)
  await shot('rel-place-card')
  await page.locator('.wellplace__place').click()
  let placed = null
  for (let i = 0; i < 20 && !placed; i++) {
    await page.waitForTimeout(500)
    placed = await page.evaluate(async () => { const g = await import('/src/store/useGravityWells.ts'); const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey; const w = g.ownWellsStanding(me); return w.length ? { cores: w[0].fields.cores, test: w[0].test } : null })
  }
  check(name, 'a gravity well of 8 cores stands there, the Well 8 spent', placed?.cores === 8 && (await count(WELL_8)) === 0, JSON.stringify(placed))
  await hold(COMPILER); await aim()
  await page.waitForTimeout(5000)
  await shot('rel-placed')
  // The field holds the wild wells near too: the placed one is the slot keyed by your own key.
  const inField = await page.evaluate(async () => { const { wellField } = await import('/src/store/wellHold.ts'); const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey; const keys = []; for (let i = 0; i < wellField.n; i++) keys.push(wellField.keyOf(i)); return keys.filter((k) => k.startsWith(me)).length })
  check(name, 'the placed Well is in the wells\' field (what orbits, the ship\'s pull and the core\'s wall read)', inField === 1, String(inField))

  // 5. The Sailfin, the lowest gear, beside the placed Well: its orbit tube.
  const seat = await page.evaluate(async () => {
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ walkLimits: false })
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { SAILFIN } = await import('/src/lib/ships/shipDef.ts')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(SAILFIN.itemId))
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  })
  check(name, 'seated in the Sailfin', seat === 'sailfin', String(seat))
  check(name, 'orbits on', await page.evaluate(async () => (await import('/src/lib/ships/orbitSwitch.ts')).orbitsOn()))
  // Across the well's line, so the ship passes it round the side; the lowest gear.
  await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const g = await import('/src/store/useGravityWells.ts')
    const w = g.ownWellsStanding(cs.identity.pubkey)[0].fields
    const to = { x: Number(w.at.x - cs.cursor.x), y: Number(w.at.y - cs.cursor.y), z: Number(w.at.z - cs.cursor.z) }
    const n = Math.hypot(to.x, to.z) || 1
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: -to.z / n, y: 0, z: to.x / n })
    ;(await import('/src/store/useShip.ts')).setThrottle(1)
  })
  const tube = () => page.evaluate(async () => {
    const o = await import('/src/store/shipOrbit.ts'), { wellField } = await import('/src/store/wellHold.ts')
    const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    let placed = ''
    for (let i = 0; i < wellField.n; i++) if (wellField.keyOf(i).startsWith(me)) placed = wellField.keyOf(i)
    return { fade: o.orbitTube.fade, R: o.orbitTube.R, key: o.orbitTube.key, placed, held: o.orbitHeld() }
  })
  let t = await tube()
  for (let i = 0; i < 40 && !(t.fade >= 0.9 && t.key === t.placed); i++) { await page.waitForTimeout(500); t = await tube() }
  check(name, 'the orbit tube shows round the placed Well, its ring an 8-core well\'s', t.fade >= 0.9 && t.key !== '' && t.key === t.placed && t.R === await page.evaluate(async () => (await import('/src/lib/ships/orbit.ts')).ringRadius(8)), JSON.stringify(t))
  await page.evaluate(async () => { const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts'); if (!fv.following()) vt.pressView() })
  await page.waitForTimeout(2500)
  await shot('rel-tube-behind')
  await page.evaluate(async () => { const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts'); if (fv.following()) vt.pressView() })
  await page.waitForTimeout(2500)
  console.log(`[${name}] tube ${JSON.stringify(await tube())}`)
  await shot('rel-tube-seat')
  await ctx.close()
}
await browser.close()
console.log(`events sent: ${sent}; ${bad ? `${bad} FAILED` : 'all checks passed'}`)
process.exit(bad ? 1 : 0)
