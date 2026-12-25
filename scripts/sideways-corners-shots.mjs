/**
 * sideways-corners-shots.mjs: the two top corners of a phone on its side. On the right the compass, clear of JUMP and
 * DOWN, with the tutorial's card up as VIEW gives way to MAIN. On the left, in a ship, the toast (WALL) clear
 * of the throttle, the LIVE chip, the fuel and the compass, with the card and without, and of the target markers'
 * names; then the longest toast there is.
 *   a1-view, a2-recalled, a3-main     b1-wall-card, b2-wall, b3-wall-notice, b4-long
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
  // A call into the page, again if the browser dropped its answer under load ("Resulting promise was garbage collected").
  const ev = async (fn, arg) => { for (let i = 0; ; i++) try { return await page.evaluate(fn, arg) } catch (e) { if (i > 2 || !/garbage collected/.test(e.message)) throw e; await sleep(1500) } }
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && ++loads > 1) { bad++; console.log(`[${name}] FAIL the page loaded again by itself (${loads})`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { timeout: 120_000 })
  await sleep(12_000)
  // A returning player, in MAIN, with the Sailfin.
  const ships = await ev(async () => {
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
  await ev(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  /** What stands where: the boxes of the corners and what is beside them. */
  const look = () => ev(async () => {
    const r = (sel) => { const e = document.querySelector(sel), b = e?.getBoundingClientRect(); return b && b.width && getComputedStyle(e).visibility === 'visible' ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null }
    const t = (await import('/src/store/useTutorial.ts')).useTutorial.getState()
    return { step: t.active ? t.script.steps[t.index].id : null, mode: (await import('/src/store/padMode.ts')).currentPadMode(), seated: !!(await import('/src/store/useShip.ts')).useShip.getState().seated,
      card: r('.demo.tutorial'), compass: r('.compassdock'), jump: r('.touchpad__key--jump'), down: r('.touchpad__key--down'), row: r('.statusrow'), toast: r('.hyperbar--toast'), throttle: r('.ship-throttle'), fuel: r('.ship-refuel'), chip: r('.terrain-shipkeys'), fold: r('.chipfold'),
      marks: [...document.querySelectorAll('.target')].map((e) => { const b = e.querySelector('.target__body')?.getBoundingClientRect(), a = e.querySelector('.target__arrow')?.getBoundingClientRect(); return [a, b].filter((x) => x && x.width && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none').map((x) => [x.left, x.top, x.right, x.bottom].map(Math.round)) }).flat() }
  })
  // Drawn, not only laid out: DOWN and JUMP are round, so a corner of their boxes is nobody's.
  const meet = (a, b) => !!a && !!b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 90_000 }).catch((e) => console.log(`[${name}] no picture ${what}: ${e.message.split('\n')[0]}`)); const now = await look(); console.log(`[${name}] boxes ${what} ${JSON.stringify(now)}`); return now }
  /** RECALL, then VIEW, as the card says: their buttons, or their keys. */
  const tap = async (sel, key) => {
    if (!s.hasTouch) { await page.keyboard.press(key); return }
    const at = await ev((sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b && b.width ? [b.left + b.width / 2, b.top + b.height / 2] : null }, sel)
    if (at) await page.touchscreen.tap(...at); else check(`${sel} is on the page`, false)
  }

  /** Up in its corner, clear of the card; or, where the card shares its column, right under it. */
  const placed = (at) => !!at.compass && !meet(at.compass, at.card) && (at.card && at.card[2] > at.compass[0] || at.compass[1] === 12)
  const goTo = (id) => ev(async (id) => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().goTo(id) }, id)
  await ev(async () => (await import('/src/store/useTutorial.ts')).useTutorial.getState().start({ restart: true }))
  await sleep(3000)
  // As a player goes: out in VIEW the card says RECALL, which brings the camera behind you, then VIEW, which opens MAIN, and the next card comes.
  await goTo('to-chunk'); await sleep(3500); await goTo('open-terrain'); await sleep(4000)
  const viewing = await shot('a1-view')
  await tap('.touchops__recall', 'KeyX'); await sleep(2500)
  const behind = await shot('a2-recalled')
  await tap('.terraindock__btn--viewing', 'KeyV'); await sleep(4000)
  const main = await shot('a3-main')
  if (sideways) {
    check('RECALL, then VIEW opens MAIN', viewing.mode === 'view' && main.mode === 'terrain' && main.step !== viewing.step, JSON.stringify([viewing.mode, behind.mode, main.mode, main.step]))
    for (const [when, at] of [['in VIEW', viewing], ['after RECALL', behind], ['in MAIN', main]]) check(`${when} the compass is in its place`, placed(at), JSON.stringify([at.step, at.compass, at.card, at.jump, at.down]))
    // Every other card that can be up as MAIN opens.
    for (const id of ['survey', 'mine', 'place-blocks', 'back-to-course', 'to-course', 'walk', 'gravity', 'run', 'finish', 'city', 'build-place']) {
      await goTo('to-chunk'); await sleep(2500); await goTo(id); await sleep(700)
      const was = await look()
      await ev(async () => (await import('/src/tutorial/mainView.ts')).standInMain()); await sleep(2500)
      const now = await look()
      check(`${id}, up as MAIN opens: the compass is in its place`, placed(now), JSON.stringify([was.mode, now.mode, now.step, was.card, now.card, now.compass]))
      if (!placed(now)) await shot(`x-${id}`)
    }
    await goTo('survey'); await sleep(2500)
    await ev(async () => (await import('/src/tutorial/mainView.ts')).standInMain()); await sleep(2500)
  } else { await goTo('survey'); await sleep(3000); await shot('a4-survey') }

  // Into the ship, and the toast a wall gives, held up for the picture.
  await ev(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(1101))
  })
  await sleep(4000)
  const wall = (long) => ev(async (long) => (await import('/src/store/useToast.ts')).useToast.getState().show(long
    ? { label: 'CHAIN MAY HAVE FORKED', meta: 'Another tab moved first while this one was sending. Nothing more goes out from here. Reload.', mark: 'block', sticky: true, reload: true }
    : { label: 'WALL', meta: 'Platform 4', mark: 'walk', ms: 60_000 }), long)
  for (const what of ['b1-wall-card', 'b2-wall', 'b3-wall-notice', 'b4-long']) {
    if (what === 'b2-wall') await ev(async () => (await import('/src/store/useTutorial.ts')).useTutorial.getState().end('skipped'))
    // The notice line empty, as on a phone that is online; then with one on it.
    if (what !== 'b1-wall-card') await ev(async (on) => {
      const N = await import('/src/hud/NoticeLine.tsx'), was = window.__notice ??= Object.values(N.useNotices.getState().items)[0]
      N.useNotices.setState({ items: on && was ? { probe: was } : {} })
    }, what !== 'b2-wall')
    await wall(what === 'b4-long'); await sleep(3000)
    const at = await shot(what)
    if (sideways) {
      check(`${what}: the toast is clear of the throttle, the LIVE chip, the fuel, the card and the compass`, at.seated && !!at.toast && !!at.throttle && !['throttle', 'row', 'fuel', 'card', 'compass'].some((k) => meet(at.toast, at[k])), JSON.stringify([at.toast, at.throttle, at.row, at.fuel, at.card, at.compass]))
      check(`${what}: no target marker under the toast`, !at.marks.some((m) => meet(at.toast, m)), JSON.stringify([at.toast, at.marks]))
    }
  }
  check('nothing was sent to a relay', sent === 0, String(sent))
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all checks passed')
process.exit(bad ? 1 : 0)
