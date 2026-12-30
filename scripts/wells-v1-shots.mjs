/**
 * wells-v1-shots.mjs: the wild wells under their V1 name (2.66.0; owner, 2026-12-30: "ship wells v1"), at 390x844 and
 * 1440x900. You at your spawn in dataspace (a throwaway key whose spawn is in dataspace): the nearest real V1 small well,
 * a copy set down ahead of you under its id so its pull reaches you and the room chip lists it; then the CODEX's WELLS
 * with a mixed list: that well, watched under the name, in WATCHING, and a draft-era watch (no name) listed once under
 * MOVED. Nothing is signed or published: LOCAL, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then node scripts/wells-v1-shots.mjs [http://localhost:5173/] [out dir]
 * ONLY=390x844 for one size.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5173/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/wells-v1-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

/** A throwaway key whose spawn is in dataspace: the coordinate's lowest bit, the plane, is 0. */
function dataspaceKey() {
  for (;;) { const sk = generateSecretKey(); const pk = getPublicKey(sk); if ((parseInt(pk.slice(-1), 16) & 1) === 0) return { sk, pk } }
}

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
  const { sk, pk } = dataspaceKey()
  const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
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

  const made = await page.evaluate(async () => {
    const clk = await import('/src/store/wildClock.ts')
    const t0 = Date.now()
    clk.setWildClockForTest(() => t0)
    const W = await import('/src/lib/wildWells/wildWells.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const h = cs.position
    const real = W.nearestSmall(h.x, h.y, h.z, cs.plane, t0, 8)
    if (!real) return null
    const p = new Float64Array(6), v = new Float64Array(6)
    W.stateAt(real, t0, p, v)
    const far = Math.round(Math.hypot(Number(real.bx - h.x) + p[0], Number(real.by - h.y) + p[1], Number(real.bz - h.z) + p[2]))
    const { forward: f, right: r } = walkLookDirection()
    const d = real.reach * 0.42
    const at = (k) => BigInt(Math.round(d * (f[k] + 0.3 * r[k]) + (k === 'y' ? d * 0.18 : 0)))
    const near = { ...W.recentred(real, h.x + at('x'), h.y + at('y'), h.z + at('z'), t0), id: real.id, copy: true }
    const ww = (await import('/src/store/useWildWells.ts')).useWildWells
    ww.setState({ wells: [...ww.getState().wells, near] })
    // A mixed list: this well watched under the name, and a draft-era watch (no name) of another region.
    const me = cs.identity.pubkey
    const { WILD_WATCH_PREFIX } = await import('/src/lib/wildWells/watch.ts')
    const side = 1n << BigInt(W.TIERS[0].n)
    const oldId = `${W.TIERS[0].n}:${real.bx + side},${real.by},${real.bz}:${real.plane}`
    const rec = { v: 1, watched: { [oldId]: { at: t0 - 5 * 86_400_000, block: 929_000 }, [real.id]: { at: t0 - 3_600_000, block: 930_000, name: 'v1' } } }
    localStorage.setItem(WILD_WATCH_PREFIX + me, JSON.stringify(rec))
    ;(await import('/src/store/wildWatch.ts')).useWildWatch.setState({ owner: me, record: rec })
    const { wildCode } = await import('/src/lib/wildWells/wellCode.ts')
    window.__ids = { real: real.id, old: oldId }
    return { plane: cs.plane, code: wildCode(real.id), oldCode: wildCode(oldId), reach: real.reach, far }
  })
  check(name, 'at spawn in dataspace, the nearest V1 well set down ahead', !!made && made.plane === 0, JSON.stringify(made))
  if (!made) { await ctx.close(); continue }
  await page.waitForTimeout(2500)
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', true))
  await page.waitForTimeout(1500)
  const chip = await page.evaluate(() => [...document.querySelectorAll('.welllist__row--wild')].map((r) => r.textContent))
  await shot('1-v1-well-and-chip')
  check(name, 'the chip lists the V1 well, watched', chip.length > 0 && chip.some((t) => t.includes(made.code) && t.includes('UNWATCH')), JSON.stringify(chip))
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', false))
  await page.waitForTimeout(1000)

  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.locator('[data-section="wells"]').first().click().catch(() => {})
  await page.waitForTimeout(1800)
  const cx = await page.evaluate(async () => {
    const moved = [...document.querySelectorAll('.codexwatch__row--moved')].map((r) => r.textContent)
    const watching = [...document.querySelectorAll('.codexwatch__row--well[data-well]')].map((r) => r.getAttribute('data-well'))
    document.querySelector('.codexwatch__row--moved')?.scrollIntoView({ block: 'center' })
    const { WILD_WATCH_PREFIX, readWildWatch } = await import('/src/lib/wildWells/watch.ts')
    const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    // As kept (lib/kvStore.ts: the prefix moved out of localStorage) and as the store holds it.
    const { kvGet } = await import('/src/lib/kvStore.ts')
    const kept = readWildWatch(kvGet(WILD_WATCH_PREFIX + me))
    const held = (await import('/src/store/wildWatch.ts')).useWildWatch.getState().record
    return { moved, watching, keptIds: Object.keys(kept.watched), off: Object.keys(kept.off ?? {}), heldIds: Object.keys(held.watched), heldOff: Object.keys(held.off ?? {}) }
  })
  await page.waitForTimeout(600)
  await shot('2-codex-moved')
  check(name, 'the CODEX: the V1 well in WATCHING, the old one once under MOVED, then taken off', cx.watching.length === 1 && cx.moved.length === 1 && cx.moved[0].includes('Moved by the update') && cx.moved[0].includes(made.oldCode) && cx.keptIds.length === 1 && cx.off.length === 1 && cx.heldIds.length === 1 && cx.heldOff.length === 1, JSON.stringify(cx))
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
process.exit(bad ? 1 : 0)
