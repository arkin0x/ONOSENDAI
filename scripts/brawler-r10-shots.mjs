/**
 * brawler-r10-shots.mjs: Brawler round 10 on a device with nothing set up but `?ship=1&swarm=1` (preview grants), seated
 * in the Brawler inside a dark room of Gridstone in a surveyed chunk:
 *   r10-glow-{on,off}-{first,third}   its lights glowing onto the blocks round it, and switched off (lib/ships/shipGlow.ts)
 *   r10-glow-pad-foot                 stood on the WORK PAD beside it (scene/ships/ParkedShip.tsx): still glowing
 *   r10-glow-pad-seat                 back in the frozen seat, VIEW behind: still glowing
 *   r10-key-launch, r10-key-gather    F, then Q, held: its menu open, the hold lit
 *   r10-key-fold, r10-key-released    F let go: folding, then the buttons at rest
 * and checks BACK folds HARDPOINT and UTILITY in a real browser (one tap, never opened again), and the frame rate with
 * the glow on and off (FPS_S seconds each, twice). SHOT_SCREEN picks one screen (390x844 or 1440x900). In LOCAL with a
 * throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-r10-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-r10-shots'
const FPS_S = Number(process.env.FPS_S ?? 8)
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
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/r10-${what}-${name}.png`, timeout: 90000 }) }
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

  const glow = (on) => page.evaluate(async (on) => { (await import('/src/lib/ships/shipGlow.ts')).setShipGlowOn(on) }, on)
  const glowN = () => page.evaluate(async () => (await import('/src/lib/ships/shipGlow.ts')).shipGlowUniforms.shipGlowN.value)
  const view = async (third) => {
    await page.evaluate(async (third) => { const f = await import('/src/store/followView.ts'); if (third) f.openFollow(); else f.closeFollow() }, third)
    await page.waitForTimeout(3000)
  }
  const fps = (s) => page.evaluate((s) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < s * 1000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)) }; requestAnimationFrame(f) }), s)

  // FPS_ONLY: only the frame rate, VIEW behind, the glow on and off in turn three times (FPS_S seconds each).
  if (process.env.FPS_ONLY) {
    await view(true)
    const runs = { on: [], off: [] }
    for (const on of [true, false, true, false, true, false]) { await glow(on); await page.waitForTimeout(1000); runs[on ? 'on' : 'off'].push(await fps(FPS_S)) }
    const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)
    console.log(`[${name}] FPS glow on ${runs.on.map((x) => x.toFixed(2)).join(', ')} (avg ${avg(runs.on)}); off ${runs.off.map((x) => x.toFixed(2)).join(', ')} (avg ${avg(runs.off)})`)
    await ctx.close()
    continue
  }
  for (const third of [false, true]) {
    await view(third)
    const v = third ? 'third' : 'first'
    await glow(true); await page.waitForTimeout(1500)
    const n = await glowN()
    check(name, `${v}: six lights glowing`, n === 6, `${n}`)
    await shot(`glow-on-${v}`)
    await glow(false); await page.waitForTimeout(1500)
    check(name, `${v}: switched off, none`, (await glowN()) === 0)
    await shot(`glow-off-${v}`)
    await glow(true)
  }

  // The frame rate in the room, VIEW behind, the glow on and off, twice each (a software renderer: a worst case).
  if (name === '1440x900' || process.env.FPS_ALL) {
    const runs = { on: [], off: [] }
    for (const on of [true, false, true, false]) { await glow(on); await page.waitForTimeout(800); runs[on ? 'on' : 'off'].push(await fps(FPS_S)) }
    await glow(true)
    const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)
    console.log(`[${name}] FPS glow on ${runs.on.map((x) => x.toFixed(2)).join(', ')} (avg ${avg(runs.on)}); off ${runs.off.map((x) => x.toFixed(2)).join(', ')} (avg ${avg(runs.off)})`)
  }

  // The keys: F held opens HARDPOINT with LAUNCH lit; let go, it folds. Q opens UTILITY with GATHER lit.
  await view(false)
  const menus = () => page.evaluate(async () => ({ hp: (await import('/src/store/useSeatWeapon.ts')).useWeaponMenu.getState(), ut: (await import('/src/store/useSeatUtility.ts')).useUtilityMenu.getState(), lit: (await import('/src/store/seatKeys.ts')).useSeatKeys.getState().lit }))
  await page.keyboard.down('KeyF')
  await page.waitForTimeout(700)
  let m = await menus()
  const litLaunch = await page.locator('.terrain-act--launch.is-keyed').count()
  check(name, 'F held: HARDPOINT open, LAUNCH lit', m.hp.open && m.lit.join() === 'launch' && litLaunch === 1, JSON.stringify(m))
  await shot('key-launch')
  await page.keyboard.up('KeyF')
  await page.waitForTimeout(40)
  await shot('key-fold')
  m = await menus()
  check(name, 'F let go: folding', !m.hp.open, JSON.stringify(m))
  await page.waitForTimeout(800)
  m = await menus()
  check(name, 'F let go: at rest', !m.hp.open && !m.hp.folding && (await page.locator('.terrain-act--launch').count()) === 0, JSON.stringify(m))
  await shot('key-released')
  await page.keyboard.down('KeyQ')
  await page.waitForTimeout(700)
  m = await menus()
  check(name, 'Q held: UTILITY open, GATHER lit', m.ut.open && m.lit.join() === 'gather' && (await page.locator('.terrain-act--gather.is-keyed').count()) === 1, JSON.stringify(m))
  await shot('key-gather')
  await page.keyboard.up('KeyQ')
  await page.waitForTimeout(800)
  m = await menus()
  check(name, 'Q let go: at rest', !m.ut.open && !m.ut.folding, JSON.stringify(m))

  // BACK in a real browser (a real tap, its microtasks between the listeners): one tap folds, never opened again.
  for (const which of ['hardpoint', 'utility']) {
    const btn = which === 'hardpoint' ? page.locator('.terrain-act--weapon:not(.terrain-act--utility)') : page.locator('.terrain-act--utility')
    await tap(btn); await page.waitForTimeout(500)
    m = await menus()
    const opened = which === 'hardpoint' ? m.hp.open : m.ut.open
    await tap(btn); await page.waitForTimeout(500)
    m = await menus()
    const closed = which === 'hardpoint' ? !m.hp.open : !m.ut.open
    check(name, `${which.toUpperCase()}: tapped open, BACK tapped: folded and stays folded`, opened && closed, JSON.stringify(m))
  }

  // NO_PAD: stop here (a big screen in a software renderer is too slow for the rest).
  if (process.env.NO_PAD) { await ctx.close(); continue }
  // The room widened for the WORK PAD (16 x 16 under the ship).
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession, at = t.offsetOf(s, t.headNow())
    for (let x = -12; x <= 12; x++) for (let y = -5; y <= 5; y++) for (let z = -12; z <= 12; z++) s.world.setCs(at[0] + x, at[1] + y, at[2] + z, 0)
    s.version++
    t.useTerrain.setState({})
  })
  await page.waitForTimeout(6000)
  // The WORK PAD: set down (you on foot beside it), then back in the frozen seat: the glow stays with the ship.
  const deployed = await page.evaluate(async () => (await import('/src/store/workPadStore.ts')).toggleWorkPad())
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow() })
  await page.waitForTimeout(3000)
  check(name, 'on foot by the pad: its ship still glows', deployed && (await glowN()) === 6, `${await glowN()}`)
  await shot('glow-pad-foot')
  const back = await sit()
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow() })
  await page.waitForTimeout(3000)
  const frozen = await page.evaluate(async () => (await import('/src/lib/ships/drive.ts')).shipDrive.frozen)
  check(name, 'back in the frozen seat: still glowing', back === 'brawler' && frozen && (await glowN()) === 6, `${back} ${frozen} ${await glowN()}`)
  await shot('glow-pad-seat')
  await page.evaluate(async () => { (await import('/src/store/workPadStore.ts')).stowWorkPad() })
  await page.waitForTimeout(1500)
  // Out of the seat: no glow.
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).useShip.setState({ seated: null }) })
  await page.waitForTimeout(1500)
  check(name, 'out of the ship: no glow', (await glowN()) === 0, `${await glowN()}`)
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
