/**
 * brawler-slice2-shots.mjs: the Brawler's UTILITY and WORK PAD (slice 2), on a device with nothing set up but
 * `?ship=1&swarm=1` (preview grants):
 *   s2-utility-open     UTILITY tapped: GATHER and ULTRASURVEY in its place, the dash below
 *   s2-gather           blocks the gatling loosened from the aiming wall, pulled in along GATHER's beam
 *   s2-ultra-charge     ULTRASURVEY half charged: the arc round the flight point, the 27 chunks outlined
 *   s2-ultra-result     charged: the chunks round you filled, the count of surveys left
 *   s2-pad-seat         a room dug round the ship, landed, the WORK PAD set down, from the seat
 *   s2-pad-foot         out of the ship, standing on the pad
 * SHOT_SCREEN picks one screen (390x844, 1440x900, 360x780 or 412x915; the last two take s2-utility-open only).
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-slice2-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-s2-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '360x780', viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, brief: true },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, brief: true },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || process.env.SHOT_SCREEN.split(',').includes(x.name))) {
  const { name, brief, ...opts } = screen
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
  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${(await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'}`
  })
  check(name, 'seated in the Brawler', sat.startsWith('brawler'), sat)
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/s2-${what}-${name}.png`, timeout: 90000 }) }

  // UTILITY tapped: GATHER and ULTRASURVEY in its place; nothing overlaps, everything on screen.
  const util = page.locator('.terrain-tools--weapon .terrain-act--utility')
  const rects = await page.evaluate(() => [...document.querySelectorAll('.terrain-tools--weapon > *, .terrain-hotbar, .terrain-tools--weapon')].map((e) => { const r = e.getBoundingClientRect(); return `${e.className}: ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}` }))
  console.log(`[${name}] rects: ${JSON.stringify(rects)}`)
  await shot('seat')
  try { if (opts.hasTouch) await util.tap({ timeout: 5000 }); else await util.click({ timeout: 5000 }) } catch { check(name, 'UTILITY takes a tap where it stands', false); await util.dispatchEvent('pointerdown') }
  await page.evaluate(async () => { const u = await import('/src/store/useSeatUtility.ts'), t0 = performance.now(); while (performance.now() - t0 < 5000 && !u.useUtilityMenu.getState().open) await new Promise((r) => setTimeout(r, 50)) })
  await page.waitForTimeout(1200)
  const lay = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('.terrain-tools--weapon button')].filter((b) => b.getClientRects().length && getComputedStyle(b).opacity !== '0' && getComputedStyle(b).visibility !== 'hidden')
    const boxes = vis.map((b) => { const r = b.getBoundingClientRect(); return { w: (b.textContent ?? '').trim(), l: r.left, t: r.top, r: r.right, b: r.bottom } })
    const over = []
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j]
      if (a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) over.push(`${a.w}/${c.w}`)
    }
    const off = boxes.filter((x) => x.l < 0 || x.t < 0 || x.r > innerWidth || x.b > innerHeight).map((x) => x.w)
    // The hotbar and the throttle: never under the cluster.
    const others = [...document.querySelectorAll('.ship-throttle, .terrain-hotbar, .hotbar')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect())
    const onOthers = boxes.filter((x) => others.some((o) => x.l < o.right - 1 && o.left < x.r - 1 && x.t < o.bottom - 1 && o.top < x.b - 1)).map((x) => x.w)
    return { words: boxes.map((x) => x.w), over, off, onOthers }
  })
  await shot('utility-open')
  console.log(`[${name}] utility: ${JSON.stringify(lay)}`)
  check(name, 'UTILITY opens GATHER and ULTRASURVEY, no plain SURVEY', lay.words.some((w) => w.startsWith('GATHER')) && lay.words.some((w) => w.startsWith('ULTRASURVEY')) && !lay.words.some((w) => /^SURVEY/.test(w)), JSON.stringify(lay.words))
  check(name, 'nothing overlaps, all on screen', lay.over.length === 0 && lay.off.length === 0 && lay.onOthers.length === 0, JSON.stringify(lay))
  if (brief) { await ctx.close(); continue }
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).closeUtilityMenu() })
  const PART = process.env.PART ?? 'all'


  // GATHER: the aiming wall ahead, the gatling loosens some of it, the beam pulls the drops in.
  const wall = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor
    const s = t.terrainSession, e = c.eye, l = c.look
    if (s && e && l) {
      const fl = Math.hypot(l[0], l[2]) || 1
      const at = s.world.locate(Math.round(e[0] + (l[0] / fl) * 14), Math.round(e[1]), Math.round(e[2] + (l[2] / fl) * 14))
      if (at.slot && !at.slot.own) { await t.useTerrain.getState().survey(at.slot.key); await new Promise((r) => setTimeout(r, 2500)) }
    }
    return t.useTerrain.getState().testWall(14)
  })
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  await page.waitForTimeout(6000)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await page.waitForTimeout(1500)
  const before = await page.evaluate(async () => (await import('/src/store/useQuarry.ts')).useQuarry.getState().drops.length)
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).holdGather() })
  await page.waitForTimeout(700)
  await shot('gather')
  await page.waitForTimeout(3500)
  const after = await page.evaluate(async () => {
    const q = (await import('/src/store/useQuarry.ts')).useQuarry.getState(), h = await import('/src/store/quarryHoming.ts')
    return { drops: q.drops.length, flying: h.flights.size }
  })
  await shot('gather-late')
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).releaseGather() })
  console.log(`[${name}] gather: wall ${wall}, drops before ${before}, after ${JSON.stringify(after)}`)
  check(name, 'GATHER pulled drops in and carried them', before > 0 && after.drops < before, `${before} -> ${after.drops}`)

  if (PART !== 'pad') {
  // ULTRASURVEY: charge, half way, then the result.
  await dismiss()
  const near = await page.evaluate(async () => {
    const u = await import('/src/store/useSeatUtility.ts'), t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const look = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 1, 1]].map((o) => { const sl = s.world.slotAtCs(at[0] + o[0] * 32, at[1] + o[1] * 32, at[2] + o[2] * 32); return sl ? { own: !!sl.own, sp: sl.inSpace, open: t.surveyOpenKey(sl.key, s), reach: t.slotInReach(s, sl.key), gen: !!sl.generated } : null })
    return { n: u.ultraChunks().length, look, chunks: s.world.chunks.size }
  })
  console.log(`[${name}] round: ${JSON.stringify(near)}`)
  // The clock held for a picture (a picture takes seconds here), and let go after it.
  const holdClock = (dt, what) => page.evaluate(async ([dt, what]) => {
    const u = (await import('/src/store/useSeatUtility.ts')).useUltra.getState()
    const at = what === 'burst' ? u.burstAt : u.since
    if (at === null) return false
    window.__realNow ??= performance.now.bind(performance)
    performance.now = () => at + dt
    return true
  }, [dt, what])
  const freeClock = () => page.evaluate(() => { if (window.__realNow) performance.now = window.__realNow })
  // The first: no picture until its burst, then the cubes filling as the surveys land, then the result.
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).holdUltra() })
  const queued = await page.evaluate(async () => {
    const u = await import('/src/store/useSeatUtility.ts'), t0 = performance.now()
    while (performance.now() - t0 < 12000 && u.useUltra.getState().burstAt === null) await new Promise((r) => setTimeout(r, 20))
    const q = { left: u.useUltra.getState().left, cells: u.useUltra.getState().cells.join('') }
    while (performance.now() - t0 < 30000 && u.useUltra.getState().cells.filter((c) => c === 3).length < 2 && u.useUltra.getState().left > 0) await new Promise((r) => setTimeout(r, 30))
    return q
  })
  await shot('ultra-progress')
  const done = await page.evaluate(async () => {
    const u = await import('/src/store/useSeatUtility.ts'), t0 = performance.now()
    while (performance.now() - t0 < 60000 && u.useUltra.getState().left > 0) await new Promise((r) => setTimeout(r, 250))
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    return { left: u.useUltra.getState().left, cells: u.useUltra.getState().cells.join(''), surveyed: s ? s.surveyedKeys.size : -1 }
  })
  await shot('ultra-result')
  // The second, over ground already surveyed: its charge half way, and its burst's pulse.
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).holdUltra() })
  await page.waitForTimeout(300)
  await holdClock(5000, 'charge')
  await page.waitForTimeout(300)
  await shot('ultra-charge')
  await freeClock()
  await page.evaluate(async () => {
    const u = await import('/src/store/useSeatUtility.ts'), t0 = performance.now()
    while (performance.now() - t0 < 12000 && u.useUltra.getState().burstAt === null) await new Promise((r) => setTimeout(r, 20))
  })
  await holdClock(350, 'burst')
  await page.waitForTimeout(300)
  await shot('ultra-pulse')
  await freeClock()
  console.log(`[${name}] ultrasurvey: queued ${JSON.stringify(queued)} then ${JSON.stringify(done)}`)
  check(name, 'ULTRASURVEY queued its chunks and surveyed them all', queued.left > 0 && done.left === 0, JSON.stringify({ queued, done }))

  }
  if (PART === 'ultra') { await ctx.close(); continue }
  // WORK PAD: a room dug round the ship (as the gatling would, on this device only), landed, the pad set down.
  const dug = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    if (!s) return 'no field'
    const at = t.offsetOf(s, t.headNow())
    let n = 0
    // Along whatever way is down here: a room above the ship, a floor under it.
    const d = (await import('/src/store/useWalk.ts')).walkDown(), a = { x: 0, y: 1, z: 2 }[d.axis]
    const b = [0, 1, 2].filter((i) => i !== a)
    const cell = (u, v, h) => { const c = [at[0], at[1], at[2]]; c[b[0]] += u; c[b[1]] += v; c[a] -= d.dir * h; return c }
    for (let u = -11; u <= 11; u++) for (let v = -11; v <= 11; v++) {
      for (let h = 0; h <= 7; h++) { const c = cell(u, v, h); if (s.world.setCs(c[0], c[1], c[2], 0)) n++ }
      const f = cell(u, v, -1)
      if (s.world.blockCs(f[0], f[1], f[2]) === 0 && Math.abs(u) < 3 && Math.abs(v) < 3) s.world.setCs(f[0], f[1], f[2], 1)
    }
    s.version++
    t.useTerrain.setState({})
    return n
  })
  const landed = await page.evaluate(async () => {
    const u = await import('/src/store/useSeatUtility.ts'), t0 = performance.now()
    while (performance.now() - t0 < 10000 && !u.useWorkPad.getState().landed) await new Promise((r) => setTimeout(r, 200))
    return u.useWorkPad.getState().landed
  })
  await page.waitForTimeout(800)
  const padBtn = page.locator('.terrain-tools--weapon .terrain-act--pad')
  if (await padBtn.count()) { if (opts.hasTouch) await padBtn.tap(); else await padBtn.click() }
  await page.waitForTimeout(1500)
  const pad = await page.evaluate(async () => (await import('/src/store/useSeatUtility.ts')).useWorkPad.getState().pad)
  await shot('pad-seat')
  console.log(`[${name}] pad: dug ${dug}, landed ${landed}, pad ${JSON.stringify(pad)}`)
  check(name, 'landed, the WORK PAD toggle shows and sets the pad down', landed && !!pad)
  // Out of the ship, onto the pad, gravity back: standing on it.
  await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(BRAWLER.itemId))
    await new Promise((r) => setTimeout(r, 2500))
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true)
  })
  await page.waitForTimeout(2500)
  await page.keyboard.press('KeyV').catch(() => undefined)
  await page.waitForTimeout(3000)
  await shot('pad-foot')
  const foot = await page.evaluate(async () => ({ seated: !!(await import('/src/store/useShip.ts')).useShip.getState().seated, pad: !!(await import('/src/store/useSeatUtility.ts')).useWorkPad.getState().pad }))
  check(name, 'out of the ship, the pad stays', !foot.seated && foot.pad, JSON.stringify(foot))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
