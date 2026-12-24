/**
 * tutorial-ship-shots.mjs: the tutorial and the Sailfin (tutorial/mainView.ts onFoot). On a phone held upright and on
 * its side and on a desktop, by a returning player:
 *   a1-flying     in the seat, the throttle up
 *   a2-restarted  RESTART TUTORIAL pressed in the menu
 *   b1-<step>     a step on foot, the ship boarded there: the card, the throttle and the fuel
 *   b2-<step>     the same, once the player is out again
 *   c-…           (BAG=1; GLOW=1 only what glows in the seat; GRAVITY=1 for a player with gravity on, GRAVITY=seat for one who switches it on in the seat) the bag, its MINING and ITEMS as the cards name them, and the Voidsiren in hand and played
 *
 * Nothing reaches a relay: every request but the dev server's is refused, every socket is answered here, and LOCAL is set.
 *
 * Usage: start the dev server, then node scripts/tutorial-ship-shots.mjs [http://localhost:5311/] [out dir]   ONLY=412x915,915x412,915x320,1440x900,390x844,1366x600 (some of them)
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/tutorial-ship-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const phone = (width, height) => ({ name: `${width}x${height}`, viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
const desktop = (width, height) => ({ name: `${width}x${height}`, viewport: { width, height }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 })
const SCREENS = [
  phone(412, 915), phone(915, 412), phone(915, 320), desktop(1440, 900), phone(390, 844), desktop(1366, 600),
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
if (!SCREENS.length) { console.log(`no size ${process.env.ONLY}`); process.exit(1) }
/** Steps boarded on: the walk steps, and two that hold gravity off. */
const STEPS = (process.env.STEPS ?? 'open-terrain,survey,walk,gravity,run').split(',')
let bad = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The dev server finds its packages as pages ask for them and then loads the page again: all done here first, tutorial and TERRAIN with it.
for (let i = 0; i < 2; i++) {
  const ctx = await browser.newContext({ serviceWorkers: 'block' })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) ws.connectToServer() })
  const page = await ctx.newPage()
  await page.addInitScript(() => { try { localStorage.setItem('onosendai:live', '0') } catch {} })
  await page.goto(URL, { timeout: 120_000 })
  await sleep(20_000)
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    if (!t.getState().active) await t.getState().enter()
    await new Promise((r) => setTimeout(r, 8000))
    tu.getState().start({ restart: true })
  }).catch((e) => console.log(`warming up: ${e.message.split('\n')[0]}`))
  await sleep(12_000)
  await ctx.close()
}

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  let sent = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) } })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  let loads = 0
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && ++loads > 1) { bad++; console.log(`[${name}] FAIL the page loaded again by itself (${loads})`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { timeout: 120_000 })
  await sleep(12_000)
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  const later = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const main = () => page.evaluate(async () => (await import('/src/tutorial/mainView.ts')).standInMain())
  /** The ship's slot tapped, as a finger or a click does. */
  const slot = () => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(1101))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null
  })
  const throttle = (n) => page.evaluate(async (n) => (await import('/src/store/useShip.ts')).setThrottle(n), n)
  const say = () => page.evaluate(async () => {
    const S = await import('/src/store/useShip.ts'), sh = S.useShip.getState(), cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const t = (await import('/src/store/useTutorial.ts')).useTutorial.getState(), w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const f = (await import('/src/store/shipFuel.ts')).shipFuel
    const r = (sel) => { const e = document.querySelector(sel), b = e?.getBoundingClientRect(); return b && b.width && getComputedStyle(e).visibility === 'visible' ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null }
    const a = t.anchor, d = (p) => p && [p.x - cs.position.x, p.y - cs.position.y, p.z - cs.position.z].map(Number)
    return {
      step: t.active ? t.script.steps[t.index].id : null, done: t.done, seated: sh.seated?.id ?? null, throttle: sh.step, speed: Math.round((await import('/src/lib/ships/flight.ts')).shipFlight.speed), parked: S.shipParked(),
      gravity: w.gravity, choice: S.gravityChoice(), falling: w.falling, walking: cs.walking, view: cs.viewing(), mode: (await import('/src/store/padMode.ts')).currentPadMode(), fuel: +f.gauge.toFixed(3), fromAnchor: a ? d(a) : null, moves: cs.events.length,
      card: r('.demo.tutorial'), lever: r('.ship-throttle') ?? r('.terrain-shipkeys'), refuel: r('.ship-refuel'),
    }
  })
  const meet = (a, b) => !!a && !!b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 90_000 }).catch((e) => console.log(`[${name}] no picture ${what}: ${e.message.split('\n')[0]}`)); const s = await say(); console.log(`[${name}] ${what} ${JSON.stringify(s)}`); return s }

  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  check(name, 'GO opened', entered)
  // The ship these pictures are about, and no other.
  const ships = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { withShip } = await import('/src/lib/terrain/terrainDb.ts'), { SAILFIN } = await import('/src/lib/ships/shipDef.ts')
    let inv = withShip(t.getState().inventory, SAILFIN)
    if (!inv.hotbar.includes(SAILFIN.itemId)) { const hotbar = [...inv.hotbar]; const free = hotbar.indexOf(0); hotbar[free < 0 ? 8 : free] = SAILFIN.itemId; inv = { ...inv, hotbar } }
    t.setState({ inventory: inv })
    return { ids: Object.keys(t.getState().inventory.ships ?? {}), granted: (await import('/src/lib/ships/shipGrant.ts')).shipGranted(), bar: t.getState().inventory.hotbar }
  })
  check(name, 'the Sailfin alone', ships.ids.join() === 'sailfin' && !ships.granted, JSON.stringify(ships))
  if (ships.ids.join() !== 'sailfin' || ships.granted) { console.log('stopped before any picture'); process.exit(1) }
  await sleep(5000); await later()

  if (!process.env.STEPS_ONLY) {
    // GRAVITY=seat: a player with gravity on, the tutorial up and holding it off, who boards.
    if (process.env.GRAVITY === 'seat') {
      await page.evaluate(async () => {
        ;(await import('/src/store/walkGravity.ts')).saveGravity(true); (await import('/src/store/useWalk.ts')).useWalk.setState({ gravity: true })
        const t = (await import('/src/store/useTutorial.ts')).useTutorial
        t.getState().start({ restart: true }); t.getState().goTo('survey')
      })
      await sleep(3000); await main(); await sleep(400)
    }
    check(name, 'in the seat', (await slot()) === 'sailfin')
    await throttle(2); await sleep(3500)
    const flying = await shot('a1-flying')
    check(name, 'flying', flying.speed > 0)
    // GRAVITY=1: gravity on for getting out, and an earlier run left on a card that does not hold it off. GRAVITY=seat: on a card that does, switched on in the seat.
    if (process.env.GRAVITY === 'seat') {
      await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
      // The card's own cross: the menu has RESTART TUTORIAL only once the run is put away.
      await page.evaluate(() => document.querySelector('.demo.tutorial .modal-close').click()); await sleep(1500)
      const put = await say()
      check(name, 'the card closed in the seat, gravity on for getting out', put.step === null && put.seated === 'sailfin' && put.choice, JSON.stringify([put.step, put.seated, put.choice]))
    } else if (process.env.GRAVITY) await page.evaluate(async () => {
      const t = (await import('/src/store/useTutorial.ts')).useTutorial, { holdsGravity } = await import('/src/tutorial/terrainRoute.ts')
      ;(await import('/src/store/walkGravity.ts')).saveGravity(true); (await import('/src/store/useShip.ts')).setGravityChoice(true)
      t.setState({ index: t.getState().script.steps.findIndex((st) => !holdsGravity(st)) })
    })
    // RESTART TUTORIAL, in the menu, pressed there.
    const pressed = await page.evaluate(async () => {
      ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true)
      await new Promise((r) => setTimeout(r, 1200))
      const b = [...document.querySelectorAll('.hud button')].find((e) => /RESTART TUTORIAL/.test(e.textContent ?? ''))
      const dead = !b || b.disabled
      b?.click()
      return !dead
    })
    check(name, 'RESTART TUTORIAL can be pressed', pressed)
    await sleep(2500)
    const soon = await say(); console.log(`[${name}] just after ${JSON.stringify(soon)}`)
    await sleep(5000)
    const again = await shot('a2-restarted')
    check(name, 'the tutorial is up, and the player out of the ship, still', again.step !== null && again.seated === null && again.speed === 0, JSON.stringify([again.step, again.seated, again.speed]))
    check(name, 'laid out where the player stands', !!again.fromAnchor && again.fromAnchor.every((n) => Math.abs(n) < 3), JSON.stringify(again.fromAnchor))
    if (process.env.GRAVITY) check(name, 'gravity held off by the first card, no fall, and still on for this device', !again.gravity && !again.falling && await page.evaluate(async () => (await import('/src/store/walkGravity.ts')).loadGravity()), JSON.stringify([soon.gravity, again.gravity, again.falling]))
    check(name, 'the fuel as it was', Math.abs(again.fuel - flying.fuel) < 0.02, `${flying.fuel} ${again.fuel}`)
  } else await page.evaluate(async (gravity) => {
    const w = (await import('/src/store/useWalk.ts')).useWalk, g = await import('/src/store/walkGravity.ts'), t = (await import('/src/store/useTutorial.ts')).useTutorial
    // GRAVITY=1: a player who had gravity on, held off by the tutorial from its first card.
    if (gravity) { g.saveGravity(true); w.setState({ gravity: true }) }
    t.getState().start({ restart: true })
  }, !!process.env.GRAVITY)

  for (const id of STEPS) {
    // Seated first: a card done by standing in MAIN on foot ('walk', 'open-terrain') would be done before the ship is boarded.
    await main(); await sleep(400)
    const seated = await slot()
    await page.evaluate(async (id) => (await import('/src/store/useTutorial.ts')).useTutorial.getState().goTo(id), id)
    await sleep(4000)
    const on = await shot(`b1-${id}`)
    check(name, `${id}: boarded, seated, the step waits`, seated === 'sailfin' && on.seated === 'sailfin' && on.step === id && !on.done, JSON.stringify([seated, on.step, on.done]))
    check(name, `${id}: the card is clear of the throttle and the fuel, and nothing pulls the ship`, !!on.card && !meet(on.card, on.lever) && !meet(on.card, on.refuel) && !on.gravity, JSON.stringify([on.card, on.lever, on.refuel, on.gravity]))
    const cut = await page.evaluate(() => { const b = document.querySelector('.demo.tutorial .demo__body'); return b ? b.scrollHeight - b.clientHeight : null })
    check(name, `${id}: its words are whole`, cut !== null && cut <= 0, String(cut))
    // On a step done on foot the ship's slot glows, nothing else does, and the line under the caption keeps its room unseen.
    if (['open-terrain', 'survey', 'mine', 'place-blocks', 'walk', 'gravity', 'run'].includes(id)) {
      const seat = await page.evaluate(() => {
        const line = document.querySelector('.demo__wait > span'), slot = document.querySelector('.terrain-slot.is-seated')
        const ring = document.querySelector('.terrain-seatring'), a = slot?.getBoundingClientRect(), r = ring?.getBoundingClientRect()
        const on = ring && getComputedStyle(ring).visibility === 'visible' && getComputedStyle(ring).animationName === 'demo-pulse'
        const fits = !!a && !!r && ['left', 'top', 'right', 'bottom'].every((k) => Math.abs(a[k] - r[k]) < 0.6)
        return { ring: !!on && fits, glows: [...document.querySelectorAll('.demo-pulse')].map((e) => e.className), line: line && getComputedStyle(line).visibility, card: Math.round(document.querySelector('.demo.tutorial').getBoundingClientRect().height) }
      })
      check(name, `${id}: in the seat only the ship's slot glows, and the line is not shown`, seat.glows.length === 1 && /is-seated/.test(seat.glows[0]) && seat.line === 'hidden' && seat.ring, JSON.stringify(seat))
      // The pulse held still for the pictures, low and high; DOWN's own ring with it, to hold the two side by side.
      const hold = (at, down) => page.evaluate(([at, down]) => {
        document.querySelector('.touchpad__key--down')?.classList.toggle('demo-pulse', down)
        for (const el of document.querySelectorAll('.terrain-slot.is-seated, .terrain-seatring, .touchpad__key--down')) for (const a of el.getAnimations()) if (/pulse/.test(a.animationName ?? '')) { a.pause(); a.currentTime = at }
      }, [at, down])
      for (const [what, at] of [['low', 1390], ['high', 350], ['wide', 600]]) { await hold(at, false); await shot(`d1-${id}-seat-${what}`) }
      if (process.env.DOWN) { await hold(350, true); await shot(`d1-${id}-seat-beside-down`); await hold(350, false) }
      if (process.env.GLOW) {
        await slot(); await sleep(1200)
        const foot = await page.evaluate(() => ({ line: getComputedStyle(document.querySelector('.demo__wait > span')).visibility, card: Math.round(document.querySelector('.demo.tutorial').getBoundingClientRect().height), slot: !!document.querySelector('.terrain-slot--ship.demo-pulse, .terrain-slot.is-seated') }))
        const step = (await say()).step
        check(name, `${id}: out, the line is back, or the step went on`, step !== id || (foot.line === 'visible' && foot.card === seat.card), JSON.stringify([step, foot, seat.card]))
        continue
      }
    }
    // On to the next card with NEXT, still seated: nothing falls.
    if (process.env.NEXT) { await page.evaluate(async () => (await import('/src/store/useTutorial.ts')).useTutorial.getState().next()); await sleep(2000); const n = await shot(`b3-${id}-next`); check(name, `${id}: NEXT in the seat, nothing pulls the ship`, n.seated === null || !n.gravity, JSON.stringify([n.step, n.seated, n.gravity])) }
    if ((await say()).seated) await slot()
    await sleep(2500)
    const off = await shot(`b2-${id}`)
    check(name, `${id}: out again`, off.seated === null && (off.walking || off.view), JSON.stringify([off.step, off.done, off.gravity]))
  }
  if (process.env.BAG) {
    const goTo = (id) => page.evaluate(async (id) => (await import('/src/store/useTutorial.ts')).useTutorial.getState().goTo(id), id)
    const bag = (tab, chip) => page.evaluate(async ([tab, chip]) => (await import('/src/terrain/openBag.ts')).openBagOn(tab, chip ? { chip } : {}), [tab, chip])
    const shutBag = () => page.evaluate(async () => (await import('/src/terrain/openBag.ts')).closeBagByHand())
    const words = () => page.evaluate(() => ({ card: document.querySelector('.demo.tutorial')?.textContent?.trim().slice(0, 220) ?? null, seen: !!document.querySelector('.demo.tutorial') && getComputedStyle(document.querySelector('.demo.tutorial')).visibility !== 'hidden', sections: [...document.querySelectorAll('.terrain-sheet .bagsection, .terrain-sheet h3, .terrain-sheet [role=tab]')].map((e) => e.textContent?.trim()), slotGlow: !!document.querySelector('.terrain-hotbar .tutorial-glow') }))
    // Blocks, materials and a Voidsiren in the bag, on this page only.
    await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain, V = (await import('/src/lib/voidsiren/item.ts')).VOIDSIREN_ID, i = t.getState().inventory; const hotbar = [...i.hotbar]; hotbar[4] = 5; hotbar[5] = V; t.setState({ inventory: { ...i, voidsiren: 'made', counts: { ...i.counts, 5: 12, 2: 3, 64: 4, 65: 2 }, hotbar } }) })
    await main(); await sleep(400); await goTo('place-blocks'); await sleep(2500)
    await bag('resources'); await sleep(2500); await shot('c1-bag-mining'); console.log(`[${name}] words ${JSON.stringify(await words())}`)
    await shutBag(); await sleep(800)
    // The Voidsiren's slot: it opens to be played, and the card stands aside until it is put down.
    await page.evaluate(async () => { (await import('/src/terrain/Hotbar.tsx')).pressSlot(5) }); await sleep(9000)
    await shot('c2-voidsiren-played'); const played = await words(); console.log(`[${name}] words ${JSON.stringify(played)}`)
    await page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(false)); await sleep(2000)
    await shot('c3-voidsiren-in-hand'); const held = await words(); console.log(`[${name}] words ${JSON.stringify(held)}`)
    check(name, 'the Voidsiren in hand: the card is back, and says to pick a block', held.seen && /Pick a block/.test(held.card ?? ''), held.card ?? '')
    await goTo('inventory'); await sleep(2500); await shot('c4-items')
    const opened = await page.evaluate(async () => {
      const b = [...document.querySelectorAll('[data-panel-id="items"] .items-kinds__go')].find((b) => /KEY ITEMS/i.test(b.textContent ?? ''))
      // The dev server mounts every card twice (StrictMode), and the bag's first closing puts it back on MINING: the tab it was opened on is read as it happens.
      const bag = await import('/src/terrain/bagOpen.ts'), tabs = [], off = bag.useBagOpen.subscribe((s, p) => { if (s.tab !== p.tab) tabs.push(s.tab) })
      b?.click()
      await new Promise((r) => setTimeout(r, 1000))
      off(); bag.showTab('items')
      await new Promise((r) => setTimeout(r, 1500))
      return [b?.title ?? null, tabs[0], !!document.querySelector('.terrain-sheet')]
    })
    check(name, 'KEY ITEMS opens the bag on ITEMS, as the card says', opened[1] === 'items' && opened[2], JSON.stringify(opened))
    await shot('c5-items-in-bag'); console.log(`[${name}] words ${JSON.stringify(await words())}`)
    await shutBag()
  }
  check(name, 'nothing was sent to a relay', sent === 0, String(sent))
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all checks passed')
process.exit(bad ? 1 : 0)
