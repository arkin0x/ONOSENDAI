/**
 * hornet-blueprint-shots.mjs: the Well Cores and the Cyber Hornet's blueprint, end to end in a page (owner, 2026-12-31),
 * at 1440x900 with a mouse and 412x915 with a finger, on a device opened with `?ship=1&materials=1` (the preview grants:
 * every ship kind open, the materials' ingredients; the origin then publishes nothing):
 *   wellcores-row          the six Well Cores stood in a row in the world, 1 to 32, and on the bar
 *   wellcore2-build/prize  two Singularity cores stacked in the air at the cross, and the Well Core 2 they made
 *   hornet-card            the Hornet's blueprint, examined
 *   hornet-<paint>-build/prize  the 49 blocks placed (a Well Core 2 made here at its heart), and the Hornet they made
 *   hornet-<paint>-ride    seated in it, seen from VIEW
 *   hornet-hotbar          the bar with both Hornets built
 * Two colorways: Voidpearl in the rear hub, then the hub left empty (yellow). It checks each build makes that Hornet.
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/hornet-blueprint-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=1440x900 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-blueprint-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

// The Hornet's layers from the ground up, rows nose to tail, as lib/ships/hornetRecipe.ts has them: R the hub, O its heart.
const E = '...', HOOP = '.G.', SPINE = '.B.'
const LAYERS = [
  [HOOP, HOOP, HOOP, E, SPINE, '.C.', SPINE, E, HOOP, HOOP, HOOP],
  [HOOP, E, HOOP, SPINE, 'BCB', 'BOB', 'BCB', SPINE, HOOP, '.R.', HOOP],
  [HOOP, HOOP, HOOP, SPINE, 'BBB', 'BBB', SPINE, SPINE, HOOP, HOOP, HOOP],
  [E, E, '.L.', HOOP, HOOP, SPINE, E, E, E, 'B.B', 'BTB'],
]
const KEY = { B: 65, G: 66, C: 68, L: 70, T: 69, O: 73 }
// Its nose toward you, `ahead` cells off: the view at yaw 0 looks along +z, the way the recipe's rows run, so it stays one way round.
const hornetBlocks = (hub, ahead) => LAYERS.flatMap((rows, y) => rows.flatMap((row, z) => [...row].flatMap((ch, x) => {
  const id = ch === 'R' ? hub : ch === '.' ? 0 : KEY[ch]
  return id ? [[x - 1, y - 1, z + ahead, id]] : []
})))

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

  // 1. The six Well Cores, stood in a row in the world (given here: only the look is asked), and on the bar.
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (let id = 72; id <= 77; id++) t.carry(id, 2) })
  console.log(`[${name}] row ${await place([72, 73, 74, 75, 76, 77].map((id, i) => [2 * i - 5, 0, 4, id]))}`)
  await look()
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (let id = 72; id <= 77; id++) if (!t.inventory.hotbar.includes(id)) t.assignSlot(id, id - 70); t.selectSlot(t.inventory.hotbar.indexOf(73)) })
  await page.waitForTimeout(6000)
  await shot('wellcores-row')
  await clear()
  await page.waitForTimeout(2000)

  // 2. A real Well Core 2: two Singularity cores stacked in the air, smashed.
  const cores = await count(196)
  check(name, 'the preview holds Singularity cores to build with', cores >= 4, `${cores}`)
  const wc0 = await count(73)
  console.log(`[${name}] cores ${await place([[0, 0, 4, 196], [0, 1, 4, 196]])}`)
  const p1 = await smash('wellcore2')
  check(name, 'two Singularity cores stacked made one Well Core 2', (await count(73)) === wc0 + 1, `${p1} | held ${await count(73)}`)

  // 3. The Hornet's blueprint: its row in the bag's BLUEPRINTS (as scripts/brawler-recipe-card-shots.mjs finds a card), then EXAMINE.
  const rowKey = await page.evaluate(async () => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const card = useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:ship-hornet'))
    if (card) return card.rowKey
    // Not given yet on this load: made from its gift, as the game gives it.
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const gift = g.SHIP_GIFTS.find((x) => x.prize.type === 'tool' && x.prize.ship === 'hornet')
    if (!gift) return null
    const views = await gift.draw()
    useBlueprints.getState().addGame({ lookup: gift.lookup, record: await g.giftRecord(gift, views) })
    return useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:ship-hornet'))?.rowKey ?? null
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
  check(name, 'the Hornet blueprint is in the bag, with EXAMINE', examined[0] && examined[1], `${rowKey} ${JSON.stringify(examined)}`)
  await page.waitForTimeout(5000)
  await shot('hornet-card')
  await page.keyboard.press('Escape'); await page.waitForTimeout(400)
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await page.waitForTimeout(800)

  // 4. Two Hornets: Voidpearl in the hub, then the hub empty. The materials given here (each its own blueprint, shown elsewhere).
  for (const [paint, hub, want] of [['voidpearl', 193, 'hornetvoid'], ['yellow', 0, 'hornet']]) {
    await clear()
    if (await count(73) < 1) {
      console.log(`[${name}] cores again ${await place([[0, 0, 4, 196], [0, 1, 4, 196]])}`)
      await smash(`wellcore2-${paint}`)
      await clear()
    }
    await page.evaluate(async (hub) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (const [id, n] of [[65, 24], [66, 18], [68, 3], [70, 1], [69, 1]]) t.carry(id, n); if (hub) t.carry(hub, 1) }, hub)
    console.log(`[${name}] ${paint} ${await place(hornetBlocks(hub, 4))}`)
    const prize = await smash(`hornet-${paint}`)
    const owned = await page.evaluate(async (want) => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.ships?.[want] ?? null, want)
    check(name, `the ${paint} build made ${want}`, owned !== null, `${prize} | ${owned}`)
    const sat = await page.evaluate(async (want) => {
      const { shipKind } = await import('/src/lib/ships/shipDef.ts'), sh = await import('/src/store/useShip.ts')
      sh.enterShip(shipKind(want)); return sh.useShip.getState().seated?.id ?? null
    }, want)
    check(name, `seated in ${want}`, sat === want, `${sat}`)
    await page.waitForTimeout(3000)
    if (!(await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside))) await page.keyboard.press('KeyV')
    await page.waitForTimeout(6000)
    await shot(`hornet-${paint}-ride`)
    await page.keyboard.press('KeyV'); await page.waitForTimeout(1500)
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).exitShip())
    await page.waitForTimeout(2500)
  }
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); const { shipKind } = await import('/src/lib/ships/shipDef.ts'); t.selectSlot(t.inventory.hotbar.indexOf(shipKind('hornetvoid').itemId)) })
  await page.waitForTimeout(1500)
  await shot('hornet-hotbar')
  console.log(`[${name}] bar ${JSON.stringify(await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar))}`)
  await ctx.close()
}
await browser.close()
console.log(`events sent: ${sent}; ${bad ? `${bad} FAILED` : 'all checks passed'}`)
process.exit(bad ? 1 : 0)
