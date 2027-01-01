/**
 * marker-blueprint-rail-shots.mjs: the size row over the Region Marker's EXAMINE blueprint reaches all seven sizes on
 * every screen (owner, 2027-01-01: "I love the tabs at the top of the blueprint, that is a perfect solution. Only
 * problem is I can't scroll to the right to the 7-voidpearl tab"). On each screen it opens the blueprint from the bag's
 * BLUEPRINTS and checks that the row lies inside the card and the screen, that every tile keeps its full 80px with its
 * name and count inside it (owner: "the fix is that you can scroll the tabs, not making them always fit on screen"),
 * and, where seven do not fit, that the row scrolls (by a finger's swipe, by the wheel and by ] up to the Sector, kept
 * in view) with a chevron over the edge that has more; where they fit, all seven in view.
 *   <screen>-rail        the card's top with the row, as it opens
 *   <screen>-sector      the row scrolled to the Sector, chosen
 * Screens: 412x915, 915x412, 832x1000, 1000x832, 1024x768, 1440x900, a narrow desktop window (600x800) and the
 * narrowest phone (320x568).
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/marker-blueprint-rail-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=412x915 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/marker-blueprint-rail-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const lines = []
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; const l = `[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`; console.log(l); lines.push(l) }

const touch = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, ...touch },
  { name: '915x412', viewport: { width: 915, height: 412 }, ...touch },
  { name: '832x1000', viewport: { width: 832, height: 1000 }, ...touch },
  { name: '1000x832', viewport: { width: 1000, height: 832 }, ...touch },
  { name: '1024x768', viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '600x800', viewport: { width: 600, height: 800 }, deviceScaleFactor: 1 },
  { name: '320x568', viewport: { width: 320, height: 568 }, ...touch },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  if (opts.hasTouch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (what) => {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    await page.screenshot({ path: `${OUT}/${name}-${what}.png`, timeout: 180000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
    console.log(`[${name}] shot ${what}`)
  }
  await page.goto(URL)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { check(name, 'TERRAIN opened', false); await ctx.close(); continue }
  await page.waitForTimeout(2500)

  // The Marker's blueprint, as the game gives it (its gift), then its row in the bag's BLUEPRINTS.
  const rowKey = await page.evaluate(async () => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const has = () => useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:region-marker'))
    if (has()) return has().rowKey
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const views = await g.MARKER_GIFT.draw()
    useBlueprints.getState().addGame({ lookup: g.MARKER_GIFT.lookup, record: await g.giftRecord(g.MARKER_GIFT, views) })
    return has()?.rowKey ?? null
  })
  await page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, rowKey)
  await page.waitForTimeout(1500)
  const row = await page.evaluate(async (rowKey) => {
    const sel = `li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`
    for (const word of [/^\s*BLUEPRINTS\s*$/, /^\s*TOOLS/, /^\s*OBTAINED/]) {
      if (document.querySelector(sel)) break
      ;[...document.querySelectorAll('button, [role=tab]')].find((b) => word.test(b.textContent ?? ''))?.click()
      await new Promise((r) => setTimeout(r, 800))
    }
    const li = document.querySelector(sel)
    li?.scrollIntoView({ block: 'center' })
    return li ? li.querySelector('.bp-items__settings')?.textContent ?? '' : null
  }, rowKey)
  check(name, 'the blueprint\'s row gives its sizes', !!row && /SIZES 7, Chunk to Sector/.test(row), JSON.stringify(row))
  await page.waitForTimeout(600)
  const opened = await page.evaluate(async (rowKey) => {
    const li = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`)
    if (!li) return false
    let ex = [...li.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
    if (!ex) { [...li.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
    ex?.click()
    return !!ex
  }, rowKey)
  check(name, 'EXAMINE opened', opened)
  await page.waitForTimeout(4000)
  const tiles = await page.locator('.bp-ex__size').allTextContents()
  check(name, 'seven sizes, smallest first', tiles.length === 7 && /^CHUNK/.test(tiles[0]) && /^SECTOR/.test(tiles[6]), JSON.stringify(tiles))

  const rail = () => page.evaluate(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width } }
    const row = document.querySelector('.bp-ex__sizerow'), card = document.querySelector('.bp-ex__card'), box = document.querySelector('.bp-ex__sizerail')
    const tiles = [...document.querySelectorAll('.bp-ex__size')]
    const R = r(box), C = r(card)
    return {
      over: row.scrollWidth - row.clientWidth > 1, scroll: Math.round(row.scrollLeft),
      inCard: R.l >= C.l - 0.5 && R.r <= C.r + 0.5 && C.l >= -0.5 && C.r <= innerWidth + 0.5,
      widths: tiles.map((t) => Math.round(r(t).w)),
      inView: tiles.map((t) => { const x = r(t); return x.l >= R.l - 0.5 && x.r <= R.r + 0.5 }),
      spill: tiles.filter((t) => [...t.querySelectorAll('span')].some((s) => s.scrollWidth > t.clientWidth + 0.5 || r(s).l < r(t).l - 0.5 || r(s).r > r(t).r + 0.5)).map((t) => t.textContent),
      on: document.querySelector('.bp-ex__size.is-on .bp-ex__sizename')?.textContent ?? '',
      more: [...document.querySelectorAll('.bp-ex__sizemore')].map((m) => m.className.replace(/.*--/, '')),
    }
  })
  const topShot = async (what) => {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    const card = await page.locator('.bp-ex__card').boundingBox()
    const clip = { x: 0, y: 0, width: opts.viewport.width, height: Math.min(opts.viewport.height, Math.round((card?.y ?? 0) + 330)) }
    await page.screenshot({ path: `${OUT}/${name}-${what}.png`, clip, timeout: 180000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
    console.log(`[${name}] shot ${what}`)
  }
  let s = await rail()
  check(name, 'the row inside the card, the card inside the screen', s.inCard)
  check(name, 'every tile its full 80px', s.widths.every((w) => w === 80), JSON.stringify(s.widths))
  check(name, 'every name and count inside its tile', s.spill.length === 0, JSON.stringify(s.spill))
  await topShot('rail')
  if (!s.over) {
    check(name, 'all seven in view, no chevrons', s.inView.every(Boolean) && s.more.length === 0, JSON.stringify(s.inView))
    await page.locator('.bp-ex__size').nth(6).click()
    await page.waitForTimeout(1500)
    s = await rail()
    check(name, 'the Sector chosen by its tile', s.on === 'SECTOR', s.on)
  } else {
    check(name, 'where seven cannot fit: a chevron over the edge with more', s.more.includes('right'), JSON.stringify(s.more))
    const box = await page.locator('.bp-ex__sizerow').boundingBox()
    // A finger's swipe to the left, as a phone's touch screen sends it (a press, moves, a lift).
    const cdp = await ctx.newCDPSession(page)
    const y = Math.round(box.y + box.height / 2), x0 = Math.round(box.x + box.width * 0.75)
    if (opts.hasTouch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] })
      for (let k = 1; k <= 12; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - k * 14, y }] }); await page.waitForTimeout(16) }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await cdp.send('Input.synthesizeScrollGesture', { x: x0, y, xDistance: -160, yDistance: 0, gestureSourceType: 'mouse', speed: 800 })
    }
    await page.waitForTimeout(700)
    const swiped = (await rail()).scroll
    check(name, 'a swipe scrolls the row', swiped > 0, String(swiped))
    await page.evaluate(() => { document.querySelector('.bp-ex__sizerow').scrollLeft = 0 })
    await page.waitForTimeout(300)
    // A mouse wheel turned down over it.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(500)
    const wheeled = (await rail()).scroll
    check(name, 'a wheel scrolls the row', wheeled > 0, String(wheeled))
    await page.evaluate(() => { document.querySelector('.bp-ex__sizerow').scrollLeft = 0 })
    await page.waitForTimeout(300)
    // ] up to the Sector: it comes into view by itself.
    for (let k = 0; k < 6; k++) { await page.keyboard.press('BracketRight'); await page.waitForTimeout(250) }
    await page.waitForTimeout(900)
    s = await rail()
    check(name, '] reaches the Sector and keeps it in view', s.on === 'SECTOR' && s.inView[6], JSON.stringify(s))
    check(name, 'at the end, the chevron moves to the other edge', s.more.includes('left') && !s.more.includes('right'), JSON.stringify(s.more))
  }
  await topShot('sector')
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(bad ? `${bad} checks FAILED` : 'all checks ok')
process.exit(bad ? 1 : 0)
