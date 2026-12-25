/**
 * ship-launch-fixes-shots.mjs: two of the launch's small fixes in the app with `?ship=1`, on a phone (390x844) and a
 * computer (1280x800). The Sailfin's hotbar slot seated and out (its label, the exit mark, what the mark lies on), and
 * the throttle with an empty tank (`&fuel=0`: no step lit, the step asked for kept) and after a Glowcore.
 * In LOCAL with a throwaway key; every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/ship-launch-fixes-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-launch-fixes-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // A phone on its side: for the pictures of the display and the refuel button there.
  { name: '844x390', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '667x375', viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '667x331', viewport: { width: 667, height: 331 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, only: _only, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  /** The app in GO with the granted ships, at `query`. */
  const start = async (query) => {
    const page = await ctx.newPage()
    page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
    page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
    await page.goto(`${URL}${query}`)
    await page.waitForTimeout(9000)
    for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
    await page.waitForTimeout(2000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    })
    await page.waitForTimeout(800)
    await page.evaluate(async () => {
      ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
      ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
      const t = await import('/src/store/useTerrain.ts')
      if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
      await t.syncTerrain()
      ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    })
    await page.waitForTimeout(5000)
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
    return page
  }
  const press = (page) => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
    if (i < 0) return -1
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return i
  })
  /** The Sailfin's slot: its label, its marks and whether any of them lie on each other. */
  const slot = (page, i) => page.evaluate((i) => {
    const s = document.querySelector(`.terrain-hotbar [data-hotbar-slot="${i}"]`); if (!s) return null
    const r = (e) => (e ? e.getBoundingClientRect() : null), hit = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const out = s.querySelector('.terrain-slot__out'), num = s.querySelector('.terrain-slot__num'), count = s.querySelector('.terrain-slot__count')
    const b = s.getBoundingClientRect()
    return { label: s.getAttribute('aria-label'), cls: s.className.replace(/terrain-slot(--\w+)?\s?/g, '').trim(), mark: !!out, markOnNumber: hit(r(out), r(num)), markOnCount: hit(r(out), r(count)), markInside: !out || (r(out).left >= b.left && r(out).right <= b.right && r(out).top >= b.top && r(out).bottom <= b.bottom), line: getComputedStyle(s).getPropertyValue('--terrain-line').trim(), words: [...s.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(''), box: { x: b.left, y: b.top, width: b.width, height: b.height } }
  }, i)
  const bar = async (page, id) => {
    const b = await page.evaluate(() => { const e = document.querySelector('.terrain-hotbar'); const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 60), width: Math.min(innerWidth, r.width + 16), height: r.height + 72 } })
    await page.screenshot({ path: `${OUT}/${id}-${name}.png`, clip: b, timeout: 90000 })
    await page.screenshot({ path: `${OUT}/${id}-${name}-whole.png`, timeout: 90000 })
  }

  // 1. Seated and out.
  {
    const page = await start('?ship=1')
    const i = await press(page)
    const seated = await slot(page, i)
    await bar(page, 's1-seated')
    console.log(`[${name}] seated: ${JSON.stringify(seated)}`)
    check(name, 'seated: the slot says "Get out of The Sailfin"', !!seated && /^Get out of The Sailfin\b/.test(seated.label), seated?.label)
    check(name, 'seated: the exit mark is in the slot, on neither the number nor the count, and no word with it', !!seated && seated.mark && seated.markInside && !seated.markOnNumber && !seated.markOnCount && seated.words === '')
    await press(page)
    const out = await slot(page, i)
    await bar(page, 's2-out')
    console.log(`[${name}] out: ${JSON.stringify(out)}`)
    check(name, 'out: the slot says "Get in ..." and has no mark; it is a chosen slot', !!out && /^Get in The Sailfin\b/.test(out.label) && !out.mark && /\bis-on\b/.test(out.cls) && !/is-seated/.test(out.cls), out?.label)
    await page.close()
  }
  // 2. An empty tank: the steps dark, the step asked for kept; a Glowcore in, and it flies at that step again.
  {
    const page = await start('?ship=1&fuel=0')
    await press(page)
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).setThrottle(2) }); await page.waitForTimeout(3500)
    const read = () => page.evaluate(async () => {
      const s = (await import('/src/store/useShip.ts')).useShip.getState(), f = (await import('/src/lib/ships/flight.ts')).shipFlight
      const lever = document.querySelector('.ship-throttle'), chip = document.querySelector('.terrain-shipkeys')
      const shows = (e) => !!e && e.getClientRects().length > 0
      return { step: s.step, empty: s.empty, speed: Math.round(f.speed * 10) / 10, fuel: Math.round(f.fuel * 1000) / 1000,
        lever: shows(lever) ? { cls: lever.className, lit: lever.querySelectorAll('.ship-throttle__notch.is-lit').length, notch: getComputedStyle(lever.querySelector('.ship-throttle__notch:not(.is-zero)')).stroke, at: lever.getAttribute('data-step') } : null,
        chip: shows(chip) ? { cls: chip.className.replace(/terrain-gravity |chamfered ?/g, ''), lit: chip.querySelectorAll('.terrain-shipkeys__pips .is-lit').length, kept: chip.querySelectorAll('.terrain-shipkeys__pips .is-kept').length, pip: getComputedStyle(chip.querySelector('.terrain-shipkeys__pips span')).backgroundColor } : null }
    })
    const dry = await read()
    await page.screenshot({ path: `${OUT}/e1-empty-${name}.png`, timeout: 90000 })
    console.log(`[${name}] empty: ${JSON.stringify(dry)}`)
    const part = dry.lever ?? dry.chip
    check(name, 'empty: the tank is empty and the ship crawls', dry.empty && dry.speed <= 6.5, `${dry.speed}`)
    check(name, 'empty: no step is lit, and the step asked for is kept', !!part && part.lit === 0 && dry.step === 2 && /is-empty/.test(part.cls))
    if (opts.hasTouch) await page.tap('.ship-refuel', { force: true, timeout: 5000 }).catch((e) => console.log(`[${name}] refuel tap: ${e.message.split('\n')[0]}`)); else await page.keyboard.press('r')
    await page.waitForTimeout(6000)
    const full = await read()
    await page.screenshot({ path: `${OUT}/e2-refuelled-${name}.png`, timeout: 90000 })
    console.log(`[${name}] refuelled: ${JSON.stringify(full)}`)
    const again = full.lever ?? full.chip
    check(name, 'refuelled: the steps are lit again at the step left, and the ship picks its speed up', !full.empty && full.step === 2 && !!again && again.lit === 2 && !/is-empty/.test(again.cls) && full.speed > 12, `${full.speed}`)
    await page.close()
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
