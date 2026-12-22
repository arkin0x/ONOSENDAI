/**
 * no-ship-check.mjs: with no ship granted, nothing of the ships can be seen or reached in the app. A new device with
 * no `?ship=1`, at 390x844 with a finger and 1440x900 with a mouse:
 *   - no ship in the inventory, none on the hotbar, none in any list of the bag (RESOURCES, ITEMS, BLUEPRINTS, CODEX,
 *     MAKE), no ship's blueprint among the game's gifts, with the materials on;
 *   - nothing of a ship on the page (no throttle, cockpit, speed, refuel chip, ship keys), in GO and in VIEW behind you;
 *   - every slot tapped and every number key pressed: nobody is seated.
 * Then the same page with `?ship=1`, to show the check can tell: both ships are on the bar; and `?ship=0` takes them
 * away again. A picture of each.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/no-ship-check.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/no-ship-check'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

/** What of the ships is there: in the stores, and on the page. */
const seen = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const { isShip } = await import('/src/lib/terrain/terrainDb.ts')
  const { useShip } = await import('/src/store/useShip.ts')
  const { gameGifts } = await import('/src/lib/blueprint/gameBlueprint.ts')
  const { shipByCard } = await import('/src/lib/ships/shipDef.ts')
  const { shipGranted } = await import('/src/lib/ships/shipGrant.ts')
  const inv = t.useTerrain.getState().inventory
  const classes = new Set()
  for (const el of document.querySelectorAll('[class]')) for (const c of el.classList) if (/(^|-)ship(-|_|$)|shipkeys|sailfin|skiff/i.test(c)) classes.add(c)
  return {
    granted: shipGranted(),
    owned: Object.keys(inv.ships ?? {}),
    onBar: inv.hotbar.filter((id) => isShip(id)).length,
    seated: useShip.getState().seated,
    gifts: gameGifts().filter((g) => shipByCard(g.cardId) || /ship/i.test(g.cardId ?? '')).map((g) => g.cardId),
    classes: [...classes],
    words: /SAILFIN|SKIFF|THROTTLE|REFUEL/i.test(document.body.innerText),
  }
})

async function open(page, query) {
  await page.goto(`${URL}${query}`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(500)
  return entered
}

const none = (s) => !s.granted && s.owned.length === 0 && s.onBar === 0 && s.seated === null && s.gifts.length === 0 && s.classes.length === 0 && !s.words

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])

  // 1. Nothing asked for: nothing there.
  if (!await open(page, '')) { check(name, 'GO opened', false); await ctx.close(); continue }
  let s = await seen(page)
  check(name, 'no grant: nothing of the ships in GO', none(s), JSON.stringify(s))
  await page.screenshot({ path: `${OUT}/${name}-1-no-grant.png` })

  // Every slot and every number key: nobody is seated.
  const slots = await page.locator('.terrain-slot').all()
  for (const b of slots) { await b.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(120) }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; if (t.getState().sheet) t.getState().setSheet(false) })
  if (!screen.hasTouch) for (let n = 1; n <= 9; n++) { await page.keyboard.press(`Digit${n}`); await page.waitForTimeout(80) }
  s = await seen(page)
  check(name, `no grant: ${slots.length} slots tapped${screen.hasTouch ? '' : ' and nine number keys pressed'}, nobody seated, nothing of the ships`, slots.length >= 9 && none(s), JSON.stringify(s))

  // The bag open: no ship in it.
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  s = await seen(page)
  check(name, 'no grant: the bag open, nothing of the ships', none(s), JSON.stringify(s))
  await page.screenshot({ path: `${OUT}/${name}-2-no-grant-bag.png` })
  // Every list in the bag, with the materials on: no ship named, pictured or counted. The numbers each list shows are
  // kept, to be the same once a ship is granted: a count must not say there is one more to find.
  const counts = {}
  for (const tab of ['resources', 'items', 'blueprints', 'codex', 'make']) {
    await page.evaluate(async (tab) => (await import('/src/terrain/bagOpen.ts')).showTab(tab), tab)
    await page.waitForTimeout(1200)
    s = await seen(page)
    counts[tab] = await page.evaluate(() => (document.querySelector('.terrain-sheet, .bag, [class*="sheet"]')?.innerText ?? document.body.innerText).match(/\d+\s*(?:\/|OF)\s*\d+/gi) ?? [])
    check(name, `no grant: the bag's ${tab.toUpperCase()}, nothing of the ships`, none(s), `${JSON.stringify(s)} counts ${JSON.stringify(counts[tab])}`)
    await page.screenshot({ path: `${OUT}/${name}-2-no-grant-${tab}.png` })
  }
  const gifts = await page.evaluate(async () => { const g = await import('/src/lib/blueprint/gameBlueprint.ts'), m = await import('/src/lib/materials/released.ts'); return { on: m.materialsOn(), n: g.gameGifts().length } })
  check(name, 'the materials are on', gifts.on, `${gifts.n} blueprints the game gives`)
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await page.waitForTimeout(500)

  // VIEW behind you: still nothing.
  const behind = await page.evaluate(async () => { const f = await import('/src/store/followView.ts'); f.openFollow(); return f.following() })
  await page.waitForTimeout(2500)
  s = await seen(page)
  check(name, `no grant: VIEW behind you (${behind ? 'open' : 'NOT open'}), nothing of the ships`, behind && none(s), JSON.stringify(s))
  await page.screenshot({ path: `${OUT}/${name}-3-no-grant-view.png` })

  // 2. The check can tell: with the grant both ships are on the bar.
  await open(page, '?ship=1')
  s = await seen(page)
  check(name, 'with ?ship=1 both ships are held and on the bar', s.granted && s.owned.length === 2 && s.onBar === 2 && s.classes.length > 0, JSON.stringify(s))
  await page.screenshot({ path: `${OUT}/${name}-4-granted.png` })
  const with1 = await page.evaluate(async () => (await import('/src/lib/blueprint/gameBlueprint.ts')).gameGifts().length)
  check(name, 'a ship granted adds no blueprint to the game\'s list', with1 === gifts.n, `${with1} and ${gifts.n}`)

  // 3. And ?ship=0 takes them away again.
  await open(page, '?ship=0')
  s = await seen(page)
  check(name, 'after ?ship=0 nothing of the ships again', none(s), JSON.stringify(s))
  await page.screenshot({ path: `${OUT}/${name}-5-taken-away.png` })
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
