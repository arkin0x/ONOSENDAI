/**
 * well-speed-shots.mjs: a wild well's SPEED in its details (owner, 2026-12-29: "I want to see the speed in Gibson's per
 * second of a wild well in the well stats - in the codex and on the card overlay chip"), at 390x844 and 1440x900: the
 * room chip's DETAILS with how fast it goes now, read again as its clock moves on (the number one width, nothing under
 * it moving), and the CODEX's WELLS row with its slowest to fastest.
 *
 * The well is the nearest real small one, its copy set down ahead of you under the real one's id (so DETAILS opens) and
 * the real one watched in the store only: nothing is signed or published. The wild wells' clock is held for each
 * picture. In LOCAL with a throwaway key; every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server, then node scripts/well-speed-shots.mjs [http://localhost:5173/] [out dir]
 * ONLY=390x844 for one size.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5173/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/well-speed-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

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
    // The copy under the real one's id, so its row's DETAILS opens on the real well's facts.
    const near = { ...W.recentred(real, h.x + at('x'), h.y + at('y'), h.z + at('z'), t0), id: real.id, copy: true }
    const ww = (await import('/src/store/useWildWells.ts')).useWildWells
    ww.setState({ wells: [...ww.getState().wells, near] })
    const me = cs.identity.pubkey
    const { WILD_WATCH_PREFIX } = await import('/src/lib/wildWells/watch.ts')
    const rec = { v: 1, watched: { [real.id]: { at: t0 - 3_600_000, block: 930_000 } } }
    localStorage.setItem(WILD_WATCH_PREFIX + me, JSON.stringify(rec))
    ;(await import('/src/store/wildWatch.ts')).useWildWatch.setState({ owner: me, record: rec })
    window.__real = real
    return { id: real.id, P: real.P }
  })
  check(name, 'a wild well set down ahead', !!made, JSON.stringify(made))
  if (!made) { await ctx.close(); continue }
  await page.waitForTimeout(2500)
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', true))
  await page.waitForTimeout(1500)
  await page.locator('.welllist__row--wild button', { hasText: 'DETAILS' }).first().click()
  await page.waitForTimeout(1500)
  const read = () => page.evaluate(() => {
    const v = document.querySelector('.auroralist [data-speed="live"], .welllist__card [data-speed="live"]')
    if (!v) return null
    const facts = [...v.closest('.codexwatch__facts').querySelectorAll('.codexwatch__fact')]
    const i = facts.indexOf(v.closest('.codexwatch__fact'))
    // A fact is display: contents (one table's row): what is under SPEED is measured by its label.
    const r = v.getBoundingClientRect(), next = facts[i + 1]?.querySelector('.codexwatch__label').getBoundingClientRect()
    const cs = getComputedStyle(v)
    return { text: v.textContent, labels: facts.map((f) => f.querySelector('.codexwatch__label').textContent), w: Math.round(r.width * 10) / 10, nextTop: next && Math.round(next.top), color: cs.color, nums: cs.fontVariantNumeric }
  })
  const a = await read()
  await page.evaluate(() => document.querySelector('.welllist__details, .welllist__card')?.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(500)
  await shot('1-chip-details-speed')
  check(name, 'the chip\'s DETAILS: SPEED after ORBIT, in g/s, white, tabular figures', !!a && a.labels.join() === 'Pull,Effect,Orbit,Speed,Since,Drifted,Distance,Home' && /^\d+\.\d g\/s$/.test(a.text) && a.color === 'rgb(255, 255, 255)' && /tabular-nums/.test(a.nums), JSON.stringify(a))
  // Its clock moved on, step by step: the number changes, its width and what is under it never.
  const seen = [a]
  for (let k = 1; k <= 6; k++) {
    // You go along with it (its copy set down where it was, at the new time), so its pull still reaches you.
    await page.evaluate(async (k) => {
      const t = window.__t0 + (k / 24) * window.__real.P * 1000
      ;(await import('/src/store/wildClock.ts')).setWildClockForTest(() => t)
      const W = await import('/src/lib/wildWells/wildWells.ts')
      const ww = (await import('/src/store/useWildWells.ts')).useWildWells
      const was = ww.getState().wells.find((w) => w.copy)
      const p = new Float64Array(6), v = new Float64Array(6)
      W.stateAt(was, window.__tc ?? window.__t0, p, v)
      const c = (b, o) => b + BigInt(Math.round(o))
      const near = { ...W.recentred(window.__real, c(was.bx, p[0]), c(was.by, p[1]), c(was.bz, p[2]), t), id: window.__real.id, copy: true }
      ww.setState({ wells: [...ww.getState().wells.filter((w) => w !== was), near] })
      window.__tc = t
    }, k)
    await page.waitForTimeout(450)
    seen.push(await read())
  }
  await shot('2-chip-details-speed-later')
  const texts = new Set(seen.map((s) => s?.text))
  check(name, 'read again as it goes: another speed, one width, nothing under it moved', texts.size > 1 && new Set(seen.map((s) => s?.w)).size === 1 && new Set(seen.map((s) => s?.nextTop)).size === 1, JSON.stringify(seen.map((s) => [s?.text, s?.w, s?.nextTop])))
  await page.evaluate(async () => (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', false))
  await page.waitForTimeout(1000)

  // The CODEX's WELLS: its slowest to fastest.
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.locator('[data-section="wells"]').first().click().catch(() => {})
  await page.waitForTimeout(1500)
  const cx = await page.evaluate(async () => {
    const row = document.querySelector('.codexwatch__row--well'); if (!row) return null
    row.scrollIntoView({ block: 'center' })
    const facts = [...row.querySelectorAll('.codexwatch__fact')].map((f) => [f.querySelector('.codexwatch__label').textContent, f.querySelector('.codexwatch__value').textContent])
    const { speedRangeWords } = await import('/src/lib/wildWells/watch.ts')
    return { facts, want: speedRangeWords(window.__real) }
  })
  await page.waitForTimeout(600)
  await shot('3-codex-wells-speed')
  const sp = cx?.facts.find((f) => f[0] === 'Speed')
  check(name, 'the CODEX: SPEED after ORBIT, slowest to fastest', !!sp && sp[1] === cx.want && /^\d+\.\d( to \d+\.\d)? g\/s$/.test(sp[1]) && cx.facts.map((f) => f[0]).indexOf('Speed') === 3, JSON.stringify(cx))
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
