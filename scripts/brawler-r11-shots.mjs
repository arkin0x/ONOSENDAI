/**
 * brawler-r11-shots.mjs: Brawler round 11 on a device with nothing set up but `?ship=1&swarm=1` (preview grants), seated
 * in the Brawler in a lit room dug in a surveyed chunk:
 *   r11-pad-warmup      the WORK PAD button held 1 s: its bar filling, the ring at the cross
 *   r11-pad-marker      back in the seat with the pad out: the marker beside UTILITY
 *   r11-utility-report  UTILITY open: REPORT above ULTRASURVEY
 *   r11-hotbar          the Sailfin, Skiff and Brawler side by side on the bar (and r11-hotbar-strip, the bar alone)
 *   r11-strafe-{off,right,left}  in the cockpit, the two dashboard strafe lights at rest and sliding each way
 *   r11-bag-mining, r11-bag-blueprints  the bag's MINING and BLUEPRINTS tabs
 * SHOT_SCREEN picks one screen (390x844 or 1440x900). In LOCAL with a throwaway key; every socket is answered here, so
 * nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-r11-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-r11-shots'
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
  if (process.env.DPR) opts.deviceScaleFactor = Number(process.env.DPR)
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
    for (let i = 0; i < 6; i++) document.querySelector('.bp-unlock__close')?.click()
  })
  await dismiss()
  await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
  const shot = async (what, settle = true) => { if (settle) await page.waitForTimeout(Number(process.env.SETTLE_MS ?? 0)); await page.screenshot({ path: `${OUT}/r11-${what}-${name}.png`, timeout: 90000 }) }
  const sit = () => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const s = (await import('/src/store/useShip.ts')).useShip
    if (s.getState().seated?.id === BRAWLER.id) return BRAWLER.id
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${s.getState().seated?.id ?? 'not seated'}`
  })
  const tap = async (loc) => { if (opts.hasTouch) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }) }

  const sat = await sit()
  check(name, 'seated in the Brawler', sat === 'brawler', sat)
  await dismiss()

  // The chunk surveyed, then a dark room: every chunk held solid Gridstone but a room round the ship (as
  // held-light-shots.mjs seals its cave), so no light comes in from outside.
  const room = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const here = s.world.locate(at[0], at[1], at[2])
    if (here?.slot && !here.slot.surveyed) { await t.useTerrain.getState().survey(here.slot.key); await new Promise((r) => setTimeout(r, 1500)) }
    const open = (x, y, z) => Math.abs(x - at[0]) <= 7 && Math.abs(y - at[1]) <= 5 && Math.abs(z - at[2]) <= 10
    let n = 0
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768).fill(1)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (open(32 * slot.off[0] + x, 32 * slot.off[1] + y, 32 * slot.off[2] + z)) b[x | (z << 5) | (y << 10)] = 0
      s.world.setBlocks(slot.key, b.slice(), b)
      n++
    }
    s.version++
    t.useTerrain.setState({})
    return { chunks: n }
  })
  console.log(`[${name}] room ${JSON.stringify(room)}`)
  await page.waitForTimeout(8000)
  await dismiss()

  const ev = (fn, arg) => page.evaluate(fn, arg)
  // A real press and lift (a touch on a phone, the mouse on a desk), held between: through CDP, as a finger is.
  const cdp = await ctx.newCDPSession(page)
  let pressAt = null
  const still = async (sel) => {
    let a = null
    for (let i = 0; i < 40; i++) {
      const b = await page.locator(sel).boundingBox()
      const done = await page.evaluate((sel) => document.querySelector(sel)?.getAnimations().every((x) => x.playState === 'finished') ?? false, sel)
      if (done && a && b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5) return b
      a = b
      await page.waitForTimeout(250)
    }
    return a
  }
  const touch = async (sel, type) => {
    if (type === 'pointerdown') {
      const r = await still(sel)
      pressAt = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      if (opts.hasTouch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pressAt.x, y: pressAt.y, id: 1 }] })
      else { await page.mouse.move(pressAt.x, pressAt.y); await page.mouse.down() }
    } else if (opts.hasTouch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    else await page.mouse.up()
  }
  const overlaps = (sel) => page.evaluate((sel) => {
    const a = document.querySelector(sel)?.getBoundingClientRect()
    if (!a) return ['missing']
    const out = []
    for (const el of document.querySelectorAll('.terrain-act, .seat-pad-mark, .ultra-hud, .terrain-hotbar, [data-chat-avoid], .ship-hud, .throttle')) {
      if (el === document.querySelector(sel) || el.contains(document.querySelector(sel)) || document.querySelector(sel).contains(el)) continue
      const b = el.getBoundingClientRect()
      if (!b.width || !b.height) continue
      if (getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).opacity === '0') continue
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(String(el.className).slice(0, 60))
    }
    return out
  }, sel)

  // The room widened for the WORK PAD (16 x 16 behind the ship), as the store tests dig it (store/__tests__/brawlerPadFloor.test.ts).
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession, at = t.offsetOf(s, t.headNow())
    for (let x = -24; x <= 24; x++) for (let y = -3; y <= 8; y++) for (let z = -24; z <= 24; z++) s.world.setCs(at[0] + x, at[1] + y, at[2] + z, 0)
    s.version++
    t.useTerrain.setState({})
  })
  await page.waitForTimeout(6000)
  await ev(async () => { (await import('/src/lib/ships/shipGlow.ts')).setShipGlowOn(true) })

  const PART = process.env.PART ?? 'ab'
  const WARM_ONLY = !!process.env.WARM_ONLY
  if (PART.includes('a')) {
  // 1. The WORK PAD held: UTILITY open, the button held 1 s and let go: nothing set down. Held again: at 1 s its bar half
  // full and the ring at the cross half round (the picture), and at 2 s set down.
  await tap(page.locator('.terrain-act--utility'))
  await page.waitForTimeout(2000)
  const padNow = () => ev(async () => { const w = await import('/src/store/workPadStore.ts'); return { since: w.usePadHold.getState().since, placed: !!w.useWorkPad.getState().placed } })
  // When the press and the lift reached the page (this renderer is slow: what counts is the page's own clock).
  await page.evaluate(() => { window.__padT = {}; for (const t of ['pointerdown', 'pointerup']) window.addEventListener(t, () => { window.__padT[t] = performance.now() }, true) })
  await touch('.terrain-act--pad', 'pointerdown')
  await page.waitForTimeout(600)
  await touch('.terrain-act--pad', 'pointerup')
  const held = await page.evaluate(() => Math.round(window.__padT.pointerup - window.__padT.pointerdown))
  let st = await padNow()
  check(name, `let go after ${held} ms (under 2 s): the warm-up ends, nothing set down`, held < 2000 && st.since === null && !st.placed, JSON.stringify(st))
  await page.waitForTimeout(2000)
  st = await padNow()
  check(name, 'and nothing is set down after', st.since === null && !st.placed, JSON.stringify(st))
  await touch('.terrain-act--pad', 'pointerdown')
  await page.waitForTimeout(1000)
  st = await padNow()
  check(name, 'held again 1 s: warming', st.since !== null && !st.placed, JSON.stringify(st))
  const drawn = await page.evaluate(() => new Promise((r) => { const t0 = performance.now(); const f = () => { const ok = !!document.querySelector('.hold-ring') && !!document.querySelector('.terrain-act--pad.is-holding'); if (ok || performance.now() - t0 > 600) r(ok); else requestAnimationFrame(f) }; f() }))
  check(name, 'the ring at the cross and the bar on its button drawn', drawn)
  await shot('pad-warmup', false)
  await page.waitForTimeout(2500)
  await touch('.terrain-act--pad', 'pointerup')
  st = await ev(async () => ({ placed: !!(await import('/src/store/workPadStore.ts')).useWorkPad.getState().placed, seated: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null, message: (await import('/src/store/useTerrain.ts')).useTerrain.getState().message }))
  check(name, 'held 2 s: set down', st.placed, JSON.stringify(st))
  await page.waitForTimeout(2000)
  if (WARM_ONLY) { await ctx.close(); continue }

  // 2. Back in the seat with the pad out: the marker beside UTILITY; gone while UTILITY is open.
  const back = await sit()
  await page.waitForTimeout(1500)
  await dismiss()
  check(name, 'back in the seat', back === 'brawler', back)
  check(name, 'pad marker shown', (await page.locator('[data-pad-mark]').count()) === 1)
  await shot('pad-marker')
  console.log(`[${name}] pad marker overlaps: ${JSON.stringify(await overlaps('[data-pad-mark]'))}`)

  // 3. UTILITY open: REPORT above ULTRASURVEY, the marker gone.
  await tap(page.locator('.terrain-act--utility'))
  await page.waitForTimeout(700)
  check(name, 'UTILITY open: REPORT shown, the marker hidden', (await page.locator('.terrain-act--report').count()) === 1 && (await page.locator('[data-pad-mark]').count()) === 0)
  await shot('utility-report')
  console.log(`[${name}] REPORT overlaps: ${JSON.stringify(await overlaps('.terrain-act--report'))}`)
  await tap(page.locator('.terrain-act--report'))
  await page.waitForTimeout(1200)
  const report = await ev(async () => (await import('/src/terrain/surveyCardState.ts')).useSurveyCard.getState().report)
  check(name, 'REPORT tapped: the report opens', report !== null, String(report))
  await shot('report-open')
  await ev(async () => { (await import('/src/terrain/surveyCardState.ts')).resetSurveyCards() })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  // Stowed at once, no warm-up.
  await ev(async () => { (await import('/src/store/workPadStore.ts')).holdWorkPad() })
  check(name, 'a press with the pad out stows it at once', !(await ev(async () => !!(await import('/src/store/workPadStore.ts')).useWorkPad.getState().placed)))
  await ev(async () => { (await import('/src/store/workPadStore.ts')).releaseWorkPad() })
  await page.waitForTimeout(1500)

  }
  if (PART.includes('b')) {
  // 5. The strafe lights: first person, at rest, then sliding right, then left.
  await ev(async () => { (await import('/src/store/followView.ts')).closeFollow() })
  await page.waitForTimeout(2500)
  await shot('strafe-off')
  for (const [key, side] of [['KeyD', 'right'], ['KeyA', 'left']]) {
    await page.keyboard.down(key)
    await page.waitForTimeout(900)
    await shot(`strafe-${side}`)
    await page.keyboard.up(key)
    await page.waitForTimeout(1500)
  }

  // 4. The three ships side by side on the bar.
  await ev(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { SAILFIN, SKIFF, BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const { withShip } = await import('/src/lib/terrain/terrainDb.ts')
    let inv = t.getState().inventory
    for (const k of [SAILFIN, SKIFF]) inv = withShip(inv, k, 'granted')
    const bar = [...inv.hotbar]
    const others = bar.filter((x) => ![SAILFIN.itemId, SKIFF.itemId, BRAWLER.itemId].includes(x))
    const next = [SAILFIN.itemId, SKIFF.itemId, BRAWLER.itemId, ...others].slice(0, bar.length)
    t.setState({ inventory: { ...inv, hotbar: next } })
  })
  await page.waitForTimeout(2500)
  // Out of the seat, none of the three chosen: each icon as it sits on the bar.
  await ev(async () => { (await import('/src/store/useShip.ts')).exitShip() })
  await ev(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(4) })
  await page.waitForTimeout(2500)
  await shot('hotbar')
  await page.locator('.terrain-hotbar').screenshot({ path: `${OUT}/r11-hotbar-strip-${name}.png` })

  // 6. The bag: MINING (TOOLS, VEHICLES, MATERIALS, BLOCKS) and BLUEPRINTS (TOOLS, VEHICLES, MATERIALS, SHARDS, ...).
  await ev(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().gainAmmoCans(2) })
  await ev(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: true }); (await import('/src/terrain/bagOpen.ts')).useBagOpen.setState({ tab: 'resources' }) })
  await page.waitForTimeout(1500)
  const heads = await page.evaluate(() => [...document.querySelectorAll('.bagsection, [class*="bagsection"]')].map((h) => h.textContent?.trim().split(/\s+/)[0]).filter(Boolean))
  console.log(`[${name}] MINING sections: ${JSON.stringify(heads)}`)
  await shot('bag-mining')
  // The ships' own blueprints held, as a player who made them would hold them (only in this page; nothing is written).
  await ev(async () => {
    const { SHIP_GIFTS, giftRecord } = await import('/src/lib/blueprint/gameBlueprint.ts')
    const bp = (await import('/src/store/useBlueprints.ts')).useBlueprints
    const me = bp.getState().owner
    const add = []
    for (const g of SHIP_GIFTS) { const rec = await giftRecord(g, {}); add.push({ rowKey: `${me}/${rec.id}`, owner: me, lookup: g.lookup, record: rec, source: 'game', prizeKind: g.prize.type, at: Math.floor(Date.now() / 1000) - 600 }) }
    const have = new Set(bp.getState().cards.map((c) => c.rowKey))
    bp.setState({ cards: [...bp.getState().cards, ...add.filter((c) => !have.has(c.rowKey))] })
  })
  await ev(async () => { (await import('/src/terrain/bagOpen.ts')).useBagOpen.setState({ tab: 'blueprints', blueprintsList: 'vehicles' }) })
  await page.waitForTimeout(2000)
  const tabs = await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '').filter((t) => /^(TOOLS|VEHICLES|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT) ?\d+$/.test(t)))
  check(name, 'BLUEPRINTS: TOOLS, VEHICLES, MATERIALS, SHARDS first', /^TOOLS/.test(tabs[0] ?? '') && /^VEHICLES/.test(tabs[1] ?? '') && /^MATERIALS/.test(tabs[2] ?? '') && /^SHARDS/.test(tabs[3] ?? ''), JSON.stringify(tabs))
  await shot('bag-blueprints')
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
