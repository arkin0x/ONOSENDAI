/**
 * ship-refuel-shots.mjs: the refuel plate (hud/ShipRefuel.tsx, store/shipFuel.ts), on a phone held upright with a finger
 * (390 by 844) and a desktop with a mouse (1440 by 900), in the granted Sailfin.
 *   f1-half     in the seat with the tank half full, three Glowcores
 *   f2-low      the tank low
 *   f3-behind   low, seen from behind the ship: what is left runs along the plate's foot
 *   f4-topped   pressed at 0.99: 1.99 in the tank, the gauge full, one Glowcore fewer, and the plate dim until it is back at 1
 *   f5-none     half full and none left: dim, no button
 *   f6-empty    empty, the throttle up: crawling
 *
 * Nothing reaches a relay (view-behind-shots.mjs says how), and nothing is signed: LOCAL.
 *
 * Usage: start the dev server, then node scripts/ship-refuel-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/ship-refuel-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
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
  await page.waitForTimeout(3000)
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

  const tank = (left, cores) => page.evaluate(([k, v]) => { localStorage.setItem(k, v) }, [`onosendai:ship-fuel-test:${pk}:sailfin`, JSON.stringify({ left: Math.round(left * 1e6), cores })])
  await tank(0.55, 3)
  const seated = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(1101)
    if (i < 0) return 'no ship on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check(name, 'seated', !/no/.test(seated), seated)
  const say = () => page.evaluate(async () => {
    const f = (await import('/src/store/shipFuel.ts'))
    const b = document.querySelector('.ship-refuel'), r = b?.getBoundingClientRect()
    const over = r ? document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2)[0]?.closest('.ship-refuel') === b : false
    return { ...f.shipFuel, plate: b?.textContent ?? null, dead: b?.disabled ?? null, low: b?.classList.contains('is-low') ?? null, box: r ? [r.x, r.y, r.width, r.height].map(Math.round) : null, over, speed: (await import('/src/lib/ships/flight.ts')).shipFlight.speed, wide: document.documentElement.scrollWidth <= innerWidth }
  })
  const shot = async (step) => { await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/${step}-${name}.png`, timeout: 90000 }); const s = await say(); console.log(`[${name}] ${step} ${JSON.stringify(s)}`); return s }
  const half = await shot('f1-half')
  check(name, 'the plate is up, three Glowcores, and can be pressed', half.plate?.startsWith('3') && half.dead === false && half.low === false && half.over && half.wide)
  await tank(0.14, 3)
  check(name, 'low', (await shot('f2-low')).low === true)
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await page.waitForTimeout(2500)
  const behind = await shot('f3-behind')
  check(name, 'from behind, what is left on its foot', behind.over && await page.evaluate(() => {
    // The line lies inside the plate, and its lit part is as long as what is left.
    const p = document.querySelector('.ship-refuel')?.getBoundingClientRect(), l = document.querySelector('.ship-refuel__left')?.getBoundingClientRect(), i = document.querySelector('.ship-refuel__left i')?.getBoundingClientRect()
    return !!p && !!l && !!i && l.left >= p.left && l.right <= p.right && l.top >= p.top && l.bottom <= p.bottom && Math.abs(i.width / l.width - 0.14) < 0.02
  }))
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await page.waitForTimeout(2500)
  await tank(0.99, 3)
  await page.waitForTimeout(600)
  const press = () => opts.hasTouch ? page.tap('.ship-refuel', { force: true }) : page.keyboard.press('r')
  await press()
  const topped = await shot('f4-topped')
  const inIt = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), `onosendai:ship-fuel-test:${pk}:sailfin`)
  check(name, 'one press at 0.99: 1.99, the gauge full, one fewer, the plate dead in its place', topped.gauge === 1 && topped.plate?.startsWith('2') && topped.dead === true && String(topped.box) === String(half.box), JSON.stringify(await inIt()))
  await press(); await page.waitForTimeout(1500)
  const still = await inIt()
  check(name, 'pressed again, nothing', still.left === 1990000 && still.cores === 2, JSON.stringify(still))
  await tank(0.5, 0)
  const none = await shot('f5-none')
  check(name, 'none left: dead', none.dead === true && none.plate?.startsWith('0'))
  await tank(0, 1)
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(3))
  await page.waitForTimeout(6000)
  const empty = await shot('f6-empty')
  check(name, 'empty: it crawls', empty.empty && empty.speed > 5 && empty.speed <= 6.01, String(empty.speed))
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
