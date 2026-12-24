/**
 * sideways-corners-shots.mjs: the two top corners of a phone on its side. On the right the compass, clear of JUMP and
 * DOWN, with the tutorial's card up in MAIN, in VIEW and in MAIN again. On the left, in a ship, the toast (WALL) clear
 * of the throttle, the LIVE chip and the fuel, with the card and without.
 *   a1-main, a2-view, a3-main-again     b1-wall-card, b2-wall
 * Upright and on a desktop nothing is asked of them: their boxes are logged ("boxes"), to hold two versions side by side.
 *
 * Nothing reaches a relay: every request but the dev server's is refused, every socket is answered here, and LOCAL is set.
 *
 * Usage: start the dev server, then node scripts/sideways-corners-shots.mjs [http://localhost:5311/] [out dir]   ONLY=915x320,915x412,412x915,1440x900 (some of them)
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/sideways-corners-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const screen = (width, height, touch) => ({ name: `${width}x${height}`, viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 })
const SCREENS = [screen(915, 320, true), screen(915, 412, true), screen(412, 915, true), screen(1440, 900, false)].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
if (!SCREENS.length) { console.log(`no size ${process.env.ONLY}`); process.exit(1) }
let bad = 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const local = /^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/, localWs = /^wss?:\/\/(localhost|127\.0\.0\.1)/

// The dev server finds its packages as pages ask for them and then loads the page again: all done here first.
for (let i = 0; i < 2; i++) {
  const ctx = await browser.newContext({ serviceWorkers: 'block' })
  await ctx.route((u) => !local.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (localWs.test(ws.url())) ws.connectToServer() })
  const page = await ctx.newPage()
  await page.addInitScript(() => { try { localStorage.setItem('onosendai:live', '0') } catch {} })
  await page.goto(URL, { timeout: 120_000 })
  await sleep(20_000)
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    if (!t.getState().active) await t.getState().enter()
    await new Promise((r) => setTimeout(r, 8000))
    tu.getState().start({ restart: true })
  }).catch((e) => console.log(`warming up: ${e.message.split('\n')[0]}`))
  await sleep(12_000)
  await ctx.close()
}

for (const s of SCREENS) {
  const { name, ...opts } = s, sideways = s.hasTouch && s.viewport.width > s.viewport.height
  const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`[${name}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
  await ctx.route((u) => !local.test(u.toString()), (r) => r.abort())
  let sent = 0, loads = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (localWs.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) } })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && ++loads > 1) { bad++; console.log(`[${name}] FAIL the page loaded again by itself (${loads})`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { timeout: 120_000 })
  await sleep(12_000)
  // A returning player, in MAIN, with the Sailfin.
  const ships = await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const T = await import('/src/store/useTerrain.ts'), t = T.useTerrain
    if (!t.getState().active) await t.getState().enter()
    await T.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    const { withShip } = await import('/src/lib/terrain/terrainDb.ts'), { SAILFIN } = await import('/src/lib/ships/shipDef.ts')
    let inv = withShip(t.getState().inventory, SAILFIN)
    if (!inv.hotbar.includes(SAILFIN.itemId)) { const hotbar = [...inv.hotbar]; const free = hotbar.indexOf(0); hotbar[free < 0 ? 8 : free] = SAILFIN.itemId; inv = { ...inv, hotbar } }
    t.setState({ inventory: inv })
    return Object.keys(t.getState().inventory.ships ?? {})
  })
  if (ships.join() !== 'sailfin') { console.log(`[${name}] stopped before any picture`); process.exit(1) }
  await sleep(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  /** What stands where: the boxes of the corners and what is beside them. */
  const look = () => page.evaluate(async () => {
    const r = (sel) => { const e = document.querySelector(sel), b = e?.getBoundingClientRect(); return b && b.width && getComputedStyle(e).visibility === 'visible' ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null }
    const t = (await import('/src/store/useTutorial.ts')).useTutorial.getState()
    return { step: t.active ? t.script.steps[t.index].id : null, mode: (await import('/src/store/padMode.ts')).currentPadMode(), seated: !!(await import('/src/store/useShip.ts')).useShip.getState().seated,
      card: r('.demo.tutorial'), compass: r('.compassdock'), jump: r('.touchpad__key--jump'), down: r('.touchpad__key--down'), row: r('.statusrow'), toast: r('.hyperbar--toast'), throttle: r('.ship-throttle'), fuel: r('.ship-refuel'), chip: r('.terrain-shipkeys'), fold: r('.chipfold') }
  })
  // Drawn, not only laid out: DOWN and JUMP are round, so a corner of their boxes is nobody's.
  const meet = (a, b) => !!a && !!b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 90_000 }).catch((e) => console.log(`[${name}] no picture ${what}: ${e.message.split('\n')[0]}`)); const now = await look(); console.log(`[${name}] boxes ${what} ${JSON.stringify(now)}`); return now }
  /** VIEW pressed as a player does: the button, or its key. */
  const view = async () => {
    if (!s.hasTouch) { await page.keyboard.press('KeyV'); return }
    const at = await page.evaluate(() => { const b = document.querySelector('.terraindock__btn--view')?.getBoundingClientRect(); return b ? [b.left + b.width / 2, b.top + b.height / 2] : null })
    if (at) await page.touchscreen.tap(...at); else console.log(`[${name}] no VIEW button`)
  }

  await page.evaluate(async () => {
    const t = (await import('/src/store/useTutorial.ts')).useTutorial
    t.getState().start({ restart: true }); t.getState().goTo('survey')
  })
  await sleep(4000)
  await page.evaluate(async () => (await import('/src/tutorial/mainView.ts')).standInMain())
  await sleep(4000)
  const first = await shot('a1-main')
  await view(); await sleep(4000)
  const viewing = await shot('a2-view')
  await view(); await sleep(4000)
  const again = await shot('a3-main-again')
  if (sideways) {
    check('VIEW, and back in MAIN, on the same card', viewing.mode !== first.mode && again.mode === first.mode && again.step === first.step, JSON.stringify([first.mode, viewing.mode, again.mode, again.step]))
    check('in VIEW the compass is clear of the card', !meet(viewing.compass, viewing.card), JSON.stringify([viewing.compass, viewing.card]))
    for (const [when, at] of [['in MAIN', first], ['back in MAIN', again]]) {
      check(`${when} the compass is up in its corner, clear of the card`, !!at.compass && at.compass[1] === 12 && !meet(at.compass, at.card), JSON.stringify([at.compass, at.card, at.jump, at.down]))
    }
  }

  // Into the ship, and the toast a wall gives, held up for the picture.
  await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(1101))
  })
  await sleep(4000)
  const wall = () => page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.getState().show({ label: 'WALL', meta: 'Platform 4', mark: 'walk', ms: 60_000 }))
  for (const what of ['b1-wall-card', 'b2-wall']) {
    if (what === 'b2-wall') await page.evaluate(async () => (await import('/src/store/useTutorial.ts')).useTutorial.getState().end('skipped'))
    await wall(); await sleep(3000)
    const at = await shot(what)
    if (sideways) check(`${what}: the toast is clear of the throttle, the LIVE chip, the fuel and the card`, at.seated && !!at.toast && !!at.throttle && !['throttle', 'row', 'fuel', 'card'].some((k) => meet(at.toast, at[k])), JSON.stringify([at.toast, at.throttle, at.row, at.fuel, at.card]))
  }
  check('nothing was sent to a relay', sent === 0, String(sent))
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all checks passed')
process.exit(bad ? 1 : 0)
