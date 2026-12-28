/**
 * well-target-shots.mjs: TARGET for gravity wells (owner, 2026-12-27), in pictures at 390x844 and 1440x900: the room
 * chip with TARGET on a wild well's row and on your own placed well's, the HUD target's marker on the wild well, the
 * marker on a well far away at the furthest zoom out, and in the Sailfin with its pointer on the well, then a minute of
 * the well's orbit later (the marker and the pointer follow it).
 *
 * The wild well is a copy of the nearest real small one, set down ahead of you with every element the same (as
 * `?wildnear=1` does): no real place is shown. The placed well is a stand-in in the chip's own store: nothing is signed
 * or published. The wild wells' clock is held for each picture. In LOCAL with a throwaway key; every socket is answered
 * here and every other host is blocked.
 *
 * Usage: start the dev server, then node scripts/well-target-shots.mjs [http://localhost:5173/] [out dir]
 * ONLY=390x844 for one size.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5173/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/well-target-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const big = (k, v) => (typeof v === 'bigint' ? String(v) : v)

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&wildwells=1`)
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
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const shot = async (id) => { await page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 }) }

  // The wild wells' clock held, and a copy of the nearest real small wild well set down ahead of you, its core a little
  // under half its reach off, a little right of ahead and up: inside its pull, the chip shows it.
  const made = await page.evaluate(async () => {
    const clk = await import('/src/store/wildClock.ts')
    const t0 = Date.now()
    clk.setWildClockForTest(() => t0)
    window.__t0 = t0
    const W = await import('/src/lib/wildWells/wildWells.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const h = cs.position
    const real = W.nearestSmall(h.x, h.y, h.z, cs.plane, t0, 8)
    if (!real) return null
    const { forward: f, right: r } = walkLookDirection()
    const d = real.reach * 0.42
    const at = (k) => BigInt(Math.round(d * (f[k] + 0.3 * r[k]) + (k === 'y' ? d * 0.18 : 0)))
    const near = W.recentred(real, h.x + at('x'), h.y + at('y'), h.z + at('z'), t0)
    // And one far off, as far as 2^24 gibsons, ahead and to the left: what the furthest zoom out still marks.
    const far = W.recentred(real, h.x + BigInt(Math.round(-(1 << 23) * r.x + (1 << 24) * f.x)), h.y + (1n << 20n), h.z + BigInt(Math.round(-(1 << 23) * r.z + (1 << 24) * f.z)), t0)
    window.__wells = { near, far }
    const ww = (await import('/src/store/useWildWells.ts')).useWildWells
    ww.setState({ wells: [...ww.getState().wells, near] })
    // Your own placed well beside you, in the chip's store (nothing signed): its row's TARGET.
    const me = cs.identity.pubkey
    const gw = (await import('/src/store/useGravityWells.ts')).useGravityWells
    const id = 'c3f1'.padEnd(64, '7')
    gw.setState({ owners: [{ owner: me, wells: [{ owner: me, id, at: { x: h.x - 20n, y: h.y + 2n, z: h.z + 6n }, plane: cs.plane, cores: 4, strength: '1', placed: Math.floor(t0 / 1000), createdAt: Math.floor(t0 / 1000), out: false }] }], off: new Set() })
    return { near: near.id, reach: real.reach, far: far.id }
  })
  check(name, 'a wild well set down ahead', !!made, JSON.stringify(made))
  if (!made) { await ctx.close(); continue }
  await page.waitForTimeout(2500)
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', true))
  await page.waitForTimeout(1500)
  const rows = await page.evaluate(() => [...document.querySelectorAll('.welllist__row')].map((li) => ({ wild: li.classList.contains('welllist__row--wild'), acts: [...li.querySelectorAll('button')].map((b) => `${(b.textContent || b.getAttribute('aria-label') || '').trim()}${b.classList.contains('is-on') ? '*' : ''}`) })))
  await shot('1-chip')
  check(name, 'the chip: TARGET on your well\'s row and on the wild well\'s', rows.some((r) => !r.wild && r.acts.includes('TARGET')) && rows.some((r) => r.wild && r.acts.join() === 'DETAILS,WATCH,TARGET'), JSON.stringify(rows))
  await page.locator('.welllist__row--wild button', { hasText: 'TARGET' }).click()
  await page.waitForTimeout(1200)
  const lit = await page.evaluate(async () => {
    const list = document.querySelector('.auroralist .presence__list'), panel = document.querySelector('.auroralist')?.getBoundingClientRect()
    // Every button whole inside the panel, and the list never scrolled sideways to show one.
    const out = [...document.querySelectorAll('.auroralist .welllist__row button')].filter((b) => { const r = b.getBoundingClientRect(); return r.right > panel.right - 4 || r.left < panel.left + 4 }).map((b) => b.textContent)
    return { on: document.querySelector('.welllist__row--wild button.is-on')?.textContent, well: (await import('/src/store/starredChunks.ts')).useStarredChunks.getState().well?.id ?? null, scrolled: list?.scrollLeft ?? -1, wide: list ? list.scrollWidth - list.clientWidth : -1, out }
  })
  await shot('2-chip-targeted')
  check(name, 'TARGET pressed: lit, and the wild well is the HUD target', lit.on?.includes('TARGET') && lit.well === made.near, JSON.stringify(lit))
  check(name, 'every button whole inside the panel, nothing scrolled sideways', lit.scrolled === 0 && lit.wide <= 0 && lit.out.length === 0, JSON.stringify(lit))
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', false))
  await page.waitForTimeout(1500)
  const marker = () => page.evaluate(() => { const m = document.querySelector('.target[data-target="starred-well"]'); if (!m) return null; const t = new DOMMatrix(getComputedStyle(m).transform); return { mode: m.dataset.mode, x: Math.round(t.m41), y: Math.round(t.m42), name: m.querySelector('.target__label')?.textContent, dist: m.querySelector('.target__dist')?.textContent, opacity: getComputedStyle(m).opacity } })
  let mk = await marker()
  await shot('3-marker-on-well')
  check(name, 'the marker on the wild well, its name and distance', !!mk && /WILD WELL/.test(mk.name ?? '') && !!mk.dist, JSON.stringify(mk))

  // Far off, at the furthest zoom out: still marked, inside the window, never faded.
  const inside = (m) => !!m && m.x >= 0 && m.x <= screen.viewport.width && m.y >= 0 && m.y <= screen.viewport.height && m.opacity === '1'
  await page.evaluate(async () => { const sc = await import('/src/store/starredChunks.ts'); const w = window.__wells.far; sc.setWellTarget({ kind: 'wild', id: w.id, well: w }, true) })
  await page.waitForTimeout(1200)
  mk = await marker()
  await shot('4-far')
  check(name, 'a well 2^24 gibsons off: marked, inside the window', inside(mk), JSON.stringify(mk))
  const zoomed = await page.evaluate(async () => { const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; C.getState().adjustScale(84); await new Promise((r) => setTimeout(r, 2500)); return C.getState().scaleExp })
  mk = await marker()
  await shot('5-far-max-zoom-out')
  check(name, `zoomed out to 2^${zoomed}: still marked, inside the window, never faded`, inside(mk), JSON.stringify(mk))
  await page.evaluate(async () => { const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; C.getState().adjustScale(-84) })
  await page.waitForTimeout(2500)

  // In the Sailfin: the near well targeted again, its pointer on it; a minute of its orbit on, both follow it.
  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 3000))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check(name, 'seated in the Sailfin', sat === 'sailfin', sat)
  if (sat === 'sailfin') {
    await page.evaluate(async () => { const sc = await import('/src/store/starredChunks.ts'); const w = window.__wells.near; sc.setWellTarget({ kind: 'wild', id: w.id, well: w }, true) })
    await page.waitForTimeout(2500)
    const read = () => page.evaluate(async () => { const { targetWay } = await import('/src/lib/ships/look/senses.ts'); const { targetScreens } = await import('/src/lib/targets.ts'); const t = targetScreens['starred-well']; return t ? { way: targetWay({ t }, new Map()), d: String(t.distance) } : null })
    const a = await read()
    mk = await marker()
    await shot('6-sailfin')
    check(name, 'in the Sailfin: the pointer reads the well', !!a?.way, JSON.stringify({ a, mk }))
    await page.evaluate(async () => (await import('/src/store/wildClock.ts')).setWildClockForTest(() => window.__t0 + 60_000))
    await page.waitForTimeout(2500)
    const b = await read()
    const mk2 = await marker()
    await shot('7-sailfin-a-minute-on')
    check(name, 'a minute of its orbit on: the marker and the pointer moved with it', !!b?.way && (b.d !== a?.d || Math.abs(b.way.turn - (a?.way?.turn ?? 0)) > 0.5), JSON.stringify({ a, b, mk, mk2 }, big))
  }
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
