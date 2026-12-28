/**
 * well-target-shots.mjs: TARGET for gravity wells (owner, 2026-12-27), in pictures at 360x800, 390x844, 915x412 and
 * 1440x900: the room chip with TARGET on a wild well's row, on your own placed well's and on someone else's, the CODEX's
 * details of a watched wild well with its TARGET, the HUD target's marker on the wild well, the
 * marker on a well far away at the furthest zoom out, and in the Sailfin with its pointer on the well, then a minute of
 * the well's orbit later (the marker and the pointer follow it).
 *
 * The wild well is a copy of the nearest real small one, set down ahead of you with every element the same (as
 * `?wildnear=1` does): no real place is shown. The placed well is a stand-in in the chip's own store: nothing is signed
 * or published (someone else's is a throwaway key's). The wild wells' clock is held for each picture. In LOCAL with a throwaway key; every socket is answered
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
  { name: '360x800', viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '915x412', viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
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
  const theirs = getPublicKey(generateSecretKey())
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
  const made = await page.evaluate(async (theirs) => {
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
    const s0 = Math.floor(t0 / 1000)
    gw.setState({ owners: [
      { owner: me, wells: [{ owner: me, id, at: { x: h.x - 20n, y: h.y + 2n, z: h.z + 6n }, plane: cs.plane, cores: 4, strength: '1', placed: s0, createdAt: s0, out: false }] },
      // And someone else's, a throwaway key's: its own line with TARGET.
      { owner: theirs, wells: [{ owner: theirs, id: '7e2a'.padEnd(64, '5'), at: { x: h.x + 30n, y: h.y - 4n, z: h.z - 12n }, plane: cs.plane, cores: 2, strength: '2', placed: s0 - 3600, createdAt: s0 - 3600, out: false }] },
    ], off: new Set() })
    // The real well watched, as WATCH leaves it (in the store only, nothing signed): the CODEX's WELLS lists it.
    const ww2 = await import('/src/store/wildWatch.ts')
    const rec = { v: 1, watched: { [real.id]: { at: t0 - 3_600_000, block: 930_000 } } }
    ww2.useWildWatch.setState({ owner: me, record: rec })
    window.__real = real
    return { near: near.id, reach: real.reach, far: far.id, real: real.id }
  }, theirs)
  check(name, 'a wild well set down ahead', !!made, JSON.stringify(made))
  if (!made) { await ctx.close(); continue }
  await page.waitForTimeout(2500)
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', true))
  await page.waitForTimeout(1500)
  const rows = await page.evaluate(() => [...document.querySelectorAll('.welllist__row')].map((li) => ({ wild: li.classList.contains('welllist__row--wild'), acts: [...li.querySelectorAll('button')].map((b) => `${(b.textContent || b.getAttribute('aria-label') || '').trim()}${b.classList.contains('is-on') ? '*' : ''}`) })))
  await shot('1-chip')
  check(name, 'the chip: TARGET on your well\'s row and on the wild well\'s', rows.some((r) => !r.wild && r.acts.includes('TARGET')) && rows.some((r) => r.wild && r.acts.join() === 'DETAILS,WATCH,TARGET'), JSON.stringify(rows))
  // Your well: its strengths on a line, then TARGET and PICK UP, both labelled, side by side and whole in the panel.
  const own = await page.evaluate(() => {
    const acts = [...document.querySelectorAll('.welllist__wellacts')].find((a) => a.querySelector('.welllist__pickup'))
    if (!acts) return null
    const panel = document.querySelector('.auroralist').getBoundingClientRect()
    const r = (el) => el.getBoundingClientRect()
    const t = r(acts.querySelector('.welllist__target')), p = r(acts.querySelector('.welllist__pickup')), st = r(acts.querySelector('.welllist__strengths'))
    const word = acts.querySelector('.welllist__pickup-word')
    return { pickup: acts.querySelector('.welllist__pickup').innerText.trim(), wordShown: !!word && r(word).width > 8, pair: Math.abs(t.top - p.top) < 2 && t.top >= st.bottom - 1, whole: [t, p, st].every((b) => b.left >= panel.left + 2 && b.right <= panel.right - 2) }
  })
  const sideways = screen.viewport.height <= 520 && screen.viewport.width > screen.viewport.height
  check(name, `your well: strengths, then TARGET and PICK UP${sideways ? ' (sideways: PICK UP its icon, as before)' : ', both labelled, side by side'}, whole in the panel`, !!own && own.whole && (sideways || (own.pair && own.wordShown && own.pickup === 'PICK UP')), JSON.stringify(own))
  // Someone else's well: its TARGET, pressed.
  const theirsRow = page.locator('.welllist__wellacts--theirs button', { hasText: 'TARGET' })
  check(name, 'someone else\'s well has TARGET', (await theirsRow.count()) === 1)
  if ((await theirsRow.count()) === 1) {
    await theirsRow.scrollIntoViewIfNeeded()
    await theirsRow.click()
    await page.waitForTimeout(1000)
    const on = await page.evaluate(async () => ({ lit: !!document.querySelector('.welllist__wellacts--theirs button.is-on'), well: (await import('/src/store/starredChunks.ts')).useStarredChunks.getState().well?.kind ?? null }))
    await shot('1b-chip-theirs-targeted')
    check(name, 'their TARGET pressed: lit, their well the HUD target', on.lit && on.well === 'placed', JSON.stringify(on))
    await page.evaluate(() => document.querySelector('.auroralist .presence__list')?.scrollTo({ top: 0 }))
    await page.waitForTimeout(500)
  }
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

  // The CODEX's WELLS: the watched real well's details, with TARGET; pressed, it lights. The watch kept as WATCH keeps
  // it, in the store and on this device (nothing signed), set again here in case the record was read in meanwhile.
  const watched = await page.evaluate(async () => {
    const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const { WILD_WATCH_PREFIX } = await import('/src/lib/wildWells/watch.ts')
    const ww = await import('/src/store/wildWatch.ts')
    const rec = { v: 1, watched: { [window.__real.id]: { at: window.__t0 - 3_600_000, block: 930_000 } } }
    localStorage.setItem(WILD_WATCH_PREFIX + me, JSON.stringify(rec))
    ww.useWildWatch.setState({ owner: me, record: rec })
    return Object.keys(ww.useWildWatch.getState().record.watched ?? {}).length
  })
  check(name, 'the real well watched', watched === 1, String(watched))
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.locator('[data-section="wells"]').first().click().catch(() => {})
  await page.waitForTimeout(1500)
  const codexTarget = page.locator('.codexwatch__row--well .spritecard__target')
  const had = await codexTarget.count()
  if (had) { await codexTarget.first().scrollIntoViewIfNeeded(); await codexTarget.first().click(); await page.waitForTimeout(1000) }
  const cx = await page.evaluate(async () => ({ record: Object.keys((await import('/src/store/wildWatch.ts')).useWildWatch.getState().record.watched ?? {}).length, acts: [...document.querySelectorAll('.codexwatch__row--well button')].map((b) => `${b.textContent.trim()}${b.classList.contains('is-on') ? '*' : ''}`), well: (await import('/src/store/starredChunks.ts')).useStarredChunks.getState().well?.id ?? null }))
  await shot('2b-codex-details-target')
  check(name, 'the CODEX\'s wild well details: TARGET, pressed and lit, the well the HUD target', had === 1 && cx.acts.includes('TARGET*') && cx.well === made.real, JSON.stringify(cx))
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false); const sc = await import('/src/store/starredChunks.ts'); const w = window.__wells.near; sc.setWellTarget({ kind: 'wild', id: w.id, well: w }, true) })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1500)

  // The marker: where it stands, its name and distance whole on the screen and clear of the HUD's corners.
  const marker = () => page.evaluate(async () => {
    const m = document.querySelector('.target[data-target="starred-well"]'); if (!m) return null
    const t = new DOMMatrix(getComputedStyle(m).transform)
    const b = m.querySelector('.target__body')?.getBoundingClientRect()
    const guards = (await import('/src/hooks/useCover.ts')).readGuards().map((g) => g.box)
    const under = !b ? [] : guards.filter((g) => b.left < g.right && g.left < b.right && b.top < g.bottom && g.top < b.bottom).map((g) => [g.left, g.top, g.right, g.bottom].map(Math.round))
    return { mode: m.dataset.mode, flip: m.dataset.flip, x: Math.round(t.m41), y: Math.round(t.m42), name: m.querySelector('.target__label')?.textContent, dist: m.querySelector('.target__dist')?.textContent, opacity: getComputedStyle(m).opacity, body: b && [b.left, b.top, b.right, b.bottom].map(Math.round), under }
  })
  const whole = (m) => !!m?.body && m.body[0] >= 0 && m.body[2] <= screen.viewport.width && m.body[1] >= 0 && m.body[3] <= screen.viewport.height && (m.mode === 'on' || m.under.length === 0)
  let mk = await marker()
  await shot('3-marker-on-well')
  check(name, 'the marker on the wild well, its name and distance whole on the screen', !!mk && /WILD WELL/.test(mk.name ?? '') && !!mk.dist && whole(mk), JSON.stringify(mk))

  // Far off, at the furthest zoom out: still marked, inside the window, never faded, its name whole and clear of the HUD.
  const inside = (m) => !!m && m.x >= 0 && m.x <= screen.viewport.width && m.y >= 0 && m.y <= screen.viewport.height && m.opacity === '1' && whole(m)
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
    check(name, 'in the Sailfin: the pointer reads the well, the name whole on the screen', !!a?.way && whole(mk), JSON.stringify({ a, mk }))
    await page.evaluate(async () => (await import('/src/store/wildClock.ts')).setWildClockForTest(() => window.__t0 + 60_000))
    await page.waitForTimeout(2500)
    const b = await read()
    const mk2 = await marker()
    await shot('7-sailfin-a-minute-on')
    check(name, 'a minute of its orbit on: the marker and the pointer moved with it, the name whole on the screen', !!b?.way && (b.d !== a?.d || Math.abs(b.way.turn - (a?.way?.turn ?? 0)) > 0.5) && whole(mk2), JSON.stringify({ a, b, mk, mk2 }, big))
  }
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
