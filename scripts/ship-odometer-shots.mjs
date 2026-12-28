/**
 * ship-odometer-shots.mjs: TRIP and ODO in each ship's display (hud/ShipOdometer.tsx, store/shipOdometer.ts), in the
 * granted Sailfin and Skiff, on a phone upright (390 by 844), on its side (915 by 412) and a desktop (1440 by 900).
 *   <ship>-1-small   a few seconds flown: small numbers
 *   <ship>-2-large   a long trip and a large odometer: TRIP 98.7K, ODO 12.3M
 * Checks: the two numbers are up, the five-figure box keeps its width and place as the numbers grow, nothing of the
 * app's own stands over them, and they stay out of the clear middle.
 *
 * Nothing reaches a relay (every socket is answered here), and nothing is signed: LOCAL, a throwaway key.
 *
 * Usage: start the dev server, then node scripts/ship-odometer-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/ship-odometer-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '915x412', viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
const SHIPS = [{ id: 'sailfin', item: 1101 }, { id: 'skiff', item: 1100 }].filter((s) => !process.env.SHIP || s.id === process.env.SHIP)
let bad = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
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
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(6000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

  for (const ship of SHIPS) {
    const seated = await page.evaluate(async (item) => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain
      const i = t.getState().inventory.hotbar.indexOf(item)
      if (i < 0) return 'no ship on the bar'
      ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
      return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
    }, ship.item)
    check(name, `${ship.id} seated`, seated === ship.id, seated)
    if (seated !== ship.id) continue
    // A few seconds on the first step, then stopped.
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1))
    await page.waitForTimeout(3000)
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(0))
    const say = () => page.evaluate(async () => {
      const o = (await import('/src/store/shipOdometer.ts')).shipOdometer
      const el = document.querySelector('.ship-odo'), r = el?.getBoundingClientRect()
      const ns = [...document.querySelectorAll('.ship-odo__n')].map((n) => { const b = n.getBoundingClientRect(); return { text: n.textContent, box: [b.x, b.y, b.width, b.height].map(Math.round) } })
      // Anything of the app's own over the box: a visible element, not the box's, not the scene's canvas, not a full-screen layer.
      const over = []
      if (r) for (const e of document.querySelectorAll('body *')) {
        if (el.contains(e) || e.contains(el) || e.tagName === 'CANVAS') continue
        const b = e.getBoundingClientRect(), cs = getComputedStyle(e)
        if (!b.width || !b.height || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
        if (b.width >= innerWidth * 0.9 && b.height >= innerHeight * 0.9) continue
        // An empty slot that draws nothing (the prize strip's, with no prize here): when it holds something, that is checked.
        if (e instanceof HTMLElement && e.tagName !== 'IMG' && !e.textContent?.trim() && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.backgroundImage === 'none' && cs.borderStyle === 'none') continue
        if (b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top && e.children.length === 0) over.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`)
      }
      // How far its nearest corner is from the screen's middle, as a share of the height.
      const mid = r ? Math.hypot(Math.max(0, Math.max(r.left - innerWidth / 2, innerWidth / 2 - r.right)), Math.max(0, Math.max(r.top - innerHeight / 2, innerHeight / 2 - r.bottom))) / innerHeight : null
      return { trip: o.trip, odo: o.odo, box: r ? [r.x, r.y, r.width, r.height].map(Math.round) : null, ns, over: [...new Set(over)].slice(0, 8), mid }
    })
    const shot = async (step) => { await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/${ship.id}-${step}-${name}.png`, timeout: 90000 }); const s = await say(); console.log(`[${name}] ${ship.id} ${step} ${JSON.stringify(s)}`); return s }
    const small = await shot('1-small')
    check(name, `${ship.id}: TRIP counted a few seconds of flight`, small.trip > 1 && small.trip < 200, String(small.trip))
    check(name, `${ship.id}: two numbers up, nothing over them`, small.ns.length === 2 && small.over.length === 0, small.over.join(' '))
    check(name, `${ship.id}: out of the clear middle`, small.mid !== null && small.mid > 0.18, String(small.mid))
    // A long trip, and a large odometer kept (a granted ship's is kept on the device: store/shipOdometer.ts).
    await page.evaluate(async (k) => {
      ;(await import('/src/store/shipOdometer.ts')).shipOdometer.trip = 98_765
      await (await import('/src/lib/kvStore.ts')).kvUpdate(k, () => '12345678')
    }, `onosendai:ship-odo-test:${pk}:${ship.id}`)
    const large = await shot('2-large')
    check(name, `${ship.id}: large numbers written short`, large.ns[0]?.text.trim() === '98.7K' && /^12\.[34]M$/.test(large.ns[1]?.text.trim() ?? ''), large.ns.map((n) => n.text).join(' | '))
    check(name, `${ship.id}: the box kept its width and place`, String(large.box) === String(small.box), `${small.box} -> ${large.box}`)
    check(name, `${ship.id}: nothing over the large numbers`, large.over.length === 0, large.over.join(' '))
    // Out, ready for the next.
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).exitShip())
    await page.waitForTimeout(800)
  }
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
