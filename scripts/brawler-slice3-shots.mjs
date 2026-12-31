/**
 * brawler-slice3-shots.mjs: Brawler slice 3 on a device with nothing set up but `?ship=1&swarm=1` (preview grants):
 *   s3-ammo-bag         the bag's MINING tab with Ammo Cans held: its tile beside the ships
 *   s3-ammo-card        the Ammo Can's card, its model turning
 *   s3-ammo-empty       seated in the Brawler, rounds at none, three cans in the bag
 *   s3-ammo-loaded      FIRE held: a can opened by itself, 500 rounds more, one can fewer
 *   s3-rearcam-behind   VIEW behind the Brawler, backing but not yet at full reverse
 *   s3-rearcam-front    full reverse held: the camera swung round in front of the nose, looking back past it
 *   s3-rearcam-back     back thrust let go: swung back behind
 *   s3-rearcam-pad      the WORK PAD set down, back in the seat (frozen), VIEW behind, back thrust asked: no swing
 *   s3-rearcam-sailfin  the Sailfin at full reverse: the same swing, every ship
 * SHOT_SCREEN picks one screen (390x844 or 1440x900). In LOCAL with a throwaway key; every socket is answered here,
 * so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-slice3-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-s3-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || process.env.SHOT_SCREEN.split(',').includes(x.name))) {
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
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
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
  await page.waitForTimeout(4000)
  const dismiss = () => page.evaluate(() => {
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    // A NEW BLUEPRINT chip a wall's blocks brought: closed by its X, so the pictures show the scene.
    const chips = [...document.querySelectorAll('div, section, aside')].filter((e) => /^NEW BLUEPRINT/i.test((e.textContent ?? '').trim()) && e.querySelector('button'))
    const chip = chips.sort((a, b) => (a.textContent ?? '').length - (b.textContent ?? '').length)[0]
    for (const b of chip?.querySelectorAll('button') ?? []) if (!(b.textContent ?? '').trim()) b.click()
  })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/s3-${what}-${name}.png`, timeout: 90000 }) }
  const sit = (kind) => page.evaluate(async (kind) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const k = (await import('/src/lib/ships/shipDef.ts')).SHIP_KINDS.find((x) => x.id === kind)
    const s = (await import('/src/store/useShip.ts')).useShip
    if (s.getState().seated?.id === kind) return kind
    const i = t.getState().inventory.hotbar.indexOf(k.itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${s.getState().seated?.id ?? 'not seated'}`
  }, kind)
  const tap = async (loc) => { if (opts.hasTouch) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }) }

  // THE AMMO CAN: three in the bag, the MINING tab, its card.
  const held = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    t.useTerrain.getState().gainAmmoCans(3)
    ;(await import('/src/terrain/openBag.ts')).openBagOn('resources')
    return t.useTerrain.getState().inventory.ammoCans
  })
  await page.waitForTimeout(2500)
  await dismiss()
  const tile = page.locator('.terrain-kind--ammo')
  check(name, 'three Ammo Cans held, their tile in the bag', held === 3 && (await tile.count()) === 1, `${held}`)
  if (await tile.count()) await tile.scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await shot('ammo-bag')
  if (await tile.count()) { await tap(tile); await page.waitForTimeout(4000); await shot('ammo-card') }
  await page.keyboard.press('Escape'); await page.waitForTimeout(500)
  await page.keyboard.press('Escape'); await page.waitForTimeout(500)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; t.getState().setSheet(false) })
  await page.waitForTimeout(1200)

  // In the Brawler, rounds at none and one can: FIRE opens it by itself.
  const sat = await sit('brawler')
  check(name, 'seated in the Brawler', sat === 'brawler', sat)
  await dismiss()
  // Rounds at none; the cans are the ones gained above, through the bag's own path (so the synced count agrees).
  const before = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), d = await import('/src/lib/terrain/terrainDb.ts')
    const inv = t.useTerrain.getState().inventory
    t.useTerrain.setState({ inventory: { ...inv, rounds: 0, testRounds: 0 } })
    return d.ammoCansHeld(t.useTerrain.getState().inventory)
  })
  await page.waitForTimeout(1500)
  await shot('ammo-empty')
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  // The barrels spin up over two seconds of the gun's own clock before the first round; a slow software renderer stretches
  // that (each look at the gun counts at most 250 ms), so wait for the can to open, up to 30 s, still holding FIRE.
  const spun = await page.evaluate(async (before) => {
    const t = await import('/src/store/useTerrain.ts'), d = await import('/src/lib/terrain/terrainDb.ts'), t0 = performance.now()
    while (performance.now() - t0 < 30000 && d.ammoCansHeld(t.useTerrain.getState().inventory) >= before) await new Promise((r) => setTimeout(r, 100))
    return Math.round(performance.now() - t0)
  }, before)
  await page.waitForTimeout(600)
  const after = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'), d = await import('/src/lib/terrain/terrainDb.ts'); const inv = t.useTerrain.getState().inventory; return { rounds: d.roundsHeld(inv), cans: d.ammoCansHeld(inv) } })
  await shot('ammo-loaded')
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await page.waitForTimeout(800)
  console.log(`[${name}] the can opened after ${spun} ms of FIRE`)
  console.log(`[${name}] after FIRE: ${JSON.stringify(after)}`)
  check(name, 'FIRE with no rounds opened one can', after.cans === before - 1 && after.rounds > 300 && after.rounds <= 500, JSON.stringify({ before, ...after }))

  // THE REAR VIEW: VIEW behind, back thrust held.
  const rear = async (label) => {
    await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow() })
    await page.waitForTimeout(2500)
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdReverse(true) })
    // Early: backing, not yet at full reverse, or not long enough to swing.
    await page.waitForTimeout(250)
    const early = await page.evaluate(async () => ({ swing: (await import('/src/lib/ships/rearView.ts')).rearSwing.share, f: (await import('/src/lib/ships/flight.ts')).shipFlight.forward }))
    if (label === 'brawler') await shot('rearcam-behind')
    const front = await page.evaluate(async () => {
      const r = await import('/src/lib/ships/rearView.ts'), f = (await import('/src/lib/ships/flight.ts')).shipFlight, t0 = performance.now()
      while (performance.now() - t0 < 20000 && r.rearSwing.share < 1) await new Promise((res) => setTimeout(res, 50))
      return { swing: r.rearSwing.share, f: f.forward, ms: Math.round(performance.now() - t0) }
    })
    await page.waitForTimeout(400)
    await shot(label === 'brawler' ? 'rearcam-front' : `rearcam-${label}`)
    const hud = await page.evaluate(() => [...document.querySelectorAll('.terrain-tools--weapon button, .ship-throttle, .terrain-shipkeys')].filter((e) => e.getClientRects().length).length)
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdReverse(false) })
    console.log(`[${name}] ${label} rear view: early ${JSON.stringify(early)}, front ${JSON.stringify(front)}, hud ${hud}`)
    check(name, `${label}: full reverse swung the camera round in front`, front.swing === 1, JSON.stringify(front))
    check(name, `${label}: the HUD stays`, hud > 0)
    const back = await page.evaluate(async () => {
      const r = await import('/src/lib/ships/rearView.ts'), t0 = performance.now()
      while (performance.now() - t0 < 20000 && r.rearSwing.share > 0) await new Promise((res) => setTimeout(res, 50))
      return { swing: r.rearSwing.share, ms: Math.round(performance.now() - t0) }
    })
    if (label === 'brawler') { await page.waitForTimeout(600); await shot('rearcam-back') }
    check(name, `${label}: let go, it swung back behind`, back.swing === 0, JSON.stringify(back))
    // First person never swings.
    await page.evaluate(async () => { (await import('/src/store/followView.ts')).closeFollow(); (await import('/src/store/useShip.ts')).holdReverse(true) })
    await page.waitForTimeout(3000)
    const fp = await page.evaluate(async () => (await import('/src/lib/ships/rearView.ts')).rearSwing.share)
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdReverse(false) })
    check(name, `${label}: first person never swings`, fp === 0, `${fp}`)
    await page.waitForTimeout(2500)
  }
  await rear('brawler')

  // THE WORK PAD (owner, 2026-12-29: with it set down the ship cannot thrust): stood on it, and back in the seat with the
  // ship frozen, the rear view never swings, back thrust asked or not.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    for (let x = -18; x <= 18; x++) for (let y = -18; y <= 18; y++) for (let z = -18; z <= 18; z++) s.world.setCs(at[0] + x, at[1] + y, at[2] + z, 0)
    s.version++
    t.useTerrain.setState({})
  })
  await page.waitForTimeout(800)
  const padState = () => page.evaluate(async () => {
    const w = await import('/src/store/workPadStore.ts'), sh = await import('/src/store/useShip.ts'), d = await import('/src/lib/ships/drive.ts'), r = await import('/src/lib/ships/rearView.ts')
    return { seated: sh.useShip.getState().seated?.id ?? null, placed: !!w.useWorkPad.getState().placed, frozen: d.shipDrive.frozen, swing: r.rearSwing.share }
  })
  const deployed = await page.evaluate(async () => (await import('/src/store/workPadStore.ts')).toggleWorkPad())
  await page.waitForTimeout(2500)
  let ps = await padState()
  check(name, 'the WORK PAD set down: on foot, on the pad', deployed && ps.placed && !ps.seated, JSON.stringify(ps))
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow(); (await import('/src/store/useShip.ts')).holdReverse(true) })
  await page.waitForTimeout(2000)
  ps = await padState()
  check(name, 'stood on the pad: no swing', ps.swing === 0, JSON.stringify(ps))
  const back = await sit('brawler')
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow() })
  await page.waitForTimeout(2000)
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdReverse(true) })
  await page.waitForTimeout(2500)
  ps = await padState()
  await shot('rearcam-pad')
  check(name, 'back in the seat with the pad down: frozen, no swing', back === 'brawler' && ps.frozen && ps.swing === 0, JSON.stringify(ps))
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdReverse(false); (await import('/src/store/workPadStore.ts')).stowWorkPad(); (await import('/src/store/followView.ts')).closeFollow() })
  await page.waitForTimeout(1500)
  const sail = await sit('sailfin')
  check(name, 'seated in the Sailfin', sail === 'sailfin', sail)
  if (sail === 'sailfin') await rear('sailfin')
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
