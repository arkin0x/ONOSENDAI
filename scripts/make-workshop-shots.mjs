/**
 * make-workshop-shots.mjs: the BAG's MAKE and SHARDS tabs in the real app (owner, 2026-12-10, items #59 and after):
 * MAKE's OPEN WORKSHOP across the rest of its row and its SHARD tile; SHARDS' NEW at the left of its line, PLACE at
 * its right, before and after a tile is tapped (the tap equips it in the chosen slot). At a phone held upright with a
 * finger (390 by 844), a tablet (1024 by 768) and a desktop with a mouse (1440 by 900).
 *
 * Shots per screen: make, shards (nothing picked, slot 2 chosen), shards-tapped (a shard tapped: in slot 2, picked),
 * workshop (OPEN WORKSHOP pressed). With OUTLINE=1, MAKE again with OPEN WORKSHOP outlined in white (a style laid over
 * the page for comparison only; the app ships the filled one).
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here (a REQ ends at once,
 * an EVENT is never answered), LOCAL is set before load, and nothing is placed or published.
 *
 * Usage: start the dev server (npx vite --port 5379), then
 *   node scripts/make-workshop-shots.mjs [http://localhost:5379/] [out dir] [label]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5379/'
const OUT = process.argv[3] ?? '/tmp/make-workshop-shots'
const LABEL = process.argv[4] ?? 'after'
const OUTLINE = process.env.OUTLINE === '1'
const ONLY = process.env.SCREENS ? process.env.SCREENS.split(',') : null
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1024x768', viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !ONLY || ONLY.includes(s.name))

const OUTLINED = `.bagmake__wsbtn { --fill: transparent !important; --border-c: #fff !important; color: #fff !important; }
.bagmake__wsbtn .bagmake__wsicon { color: #fff !important; }`

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { console.log(`[${name}] TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(3000)
  // A few shards of your own make (small cubes in three colours), one empty; slot 2 chosen.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    const f = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    const cube = (c) => { const v = []; for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [x * 4, y * 4, z * 4], c }); return v }
    for (const [n, c] of [['Lantern', [0.4, 0.9, 1]], ['Ember', [1, 0.5, 0.3]], ['Moss', [0.4, 1, 0.5]]]) {
      const made = useWorkshop.getState().addShard({ unit: 0, extent: 4, mode: 'solid', vertices: cube(c), faces: f, up: false, spin: 0 }, n)
      if (made) await made.saved
    }
    t.useTerrain.setState({ inventory: { ...t.useTerrain.getState().inventory, slot: 1 }, hint: 3 })
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(800)
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${LABEL}-${name}-${step}.png`, timeout: 120000 }); console.log(`[${name}] ${step}`) }
  const state = () => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
    const w = (await import('/src/store/useWorkshop.ts')).useWorkshop.getState()
    const b = (await import('/src/terrain/bagOpen.ts')).useBagOpen.getState()
    const ws = document.querySelector('.bagmake__wsbtn')
    return {
      tab: b.tab, sheet: t.sheet, slot: t.inventory.slot, held: t.inventory.held?.[t.inventory.slot] ?? null, pick: b.pick?.key ?? null,
      workshop: w.open, current: w.currentId, shards: w.shards.length,
      line: [...document.querySelectorAll('.bagpick__btn')].map((x) => x.textContent),
      ws: ws ? { name: ws.textContent, box: ws.getBoundingClientRect().toJSON() } : null,
    }
  })

  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOnMake() })
  await page.waitForTimeout(800)
  // The bag can open on MINING here (the first opening): MAKE by its tab, as a tap would.
  await page.locator('.terrain-sheet__tab[data-tab="make"]').click()
  await page.waitForTimeout(800)
  console.log(`[${name}] make`, JSON.stringify(await state()))
  await shot('make')
  if (OUTLINE) {
    const tag = await page.addStyleTag({ content: OUTLINED })
    await page.waitForTimeout(200)
    await shot('make-outlined')
    await tag.evaluate((n) => n.remove())
  }
  if (process.env.SHARDS_TAB !== '0') {
    // SHARD: the SHARDS tab, nothing picked (before this change, by the tab itself).
    if (LABEL === 'before') await page.locator('.terrain-sheet__tab[data-tab="shards"]').click()
    else await page.locator('[data-make="shard"]').click()
    await page.waitForTimeout(1500)
    console.log(`[${name}] shards`, JSON.stringify(await state()))
    await shot('shards')
    // A tile tapped: it goes in slot 2 and is picked.
    await page.locator('.bagshard__hit:not([disabled])').first().click()
    await page.waitForTimeout(400)
    await shot('shards-tapped')
    console.log(`[${name}] shards-tapped`, JSON.stringify(await state()))
    if (LABEL === 'before') { await ctx.close(); continue }
    // Back to MAKE, then OPEN WORKSHOP.
    await page.locator('.terrain-sheet__tab[data-tab="make"]').click()
    await page.waitForTimeout(600)
    await page.locator('.bagmake__wsbtn').click()
    await page.waitForTimeout(2500)
    console.log(`[${name}] workshop`, JSON.stringify(await state()))
    await shot('workshop')
  }
  await ctx.close()
}
await browser.close()
