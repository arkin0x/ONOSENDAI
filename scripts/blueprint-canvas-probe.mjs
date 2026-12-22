/**
 * blueprint-canvas-probe.mjs: does a blueprint drawn on the graphics card's canvas hold the page, against one the
 * processor draws? In one page, on a phone's screen with the processor slowed four times, the NEW BLUEPRINT notice of
 * eight blueprints, then the EXAMINE sheet, come up TIMES times each way in turn, and it prints the longest task of
 * each and the frames drawn. It also counts drawings while a notice rests, waits under a dialog and is put away: none
 * may be made. A throwaway key in LOCAL mode; every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5462), then
 *   node scripts/blueprint-canvas-probe.mjs [http://localhost:5462/] [out dir]     (TIMES=6, W=1440, SLOW=1)
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5462/', OUT = process.argv[3] ?? '/tmp/blueprint-canvas'
const WIDE = process.env.W === '1440', SLOW = Number(process.env.SLOW ?? 4), TIMES = Number(process.env.TIMES ?? 6)
mkdirSync(OUT, { recursive: true })
const sk = new Uint8Array(32).fill(11), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext(WIDE ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.setDefaultTimeout(180_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ }
  window.__long = []
  window.__drawn = 0
  window.__how = 'cpu'
  // Which canvas a blueprint is given: the first asking decides it for that canvas.
  const { getContext } = HTMLCanvasElement.prototype
  HTMLCanvasElement.prototype.getContext = function (kind, how) {
    if (kind !== '2d' || !this.closest?.('.bp-unlock, .bp-ex')) return getContext.call(this, kind, how)
    window.__drawn++
    return getContext.call(this, kind, window.__how === 'cpu' ? { willReadFrequently: true } : undefined)
  }
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ at: e.startTime, ms: e.duration }) }).observe({ entryTypes: ['longtask'] })
}, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  ;(await import('/src/store/padMode.ts')).enterTerrainMode()
  ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
})
for (let i = 0; i < 60; i++) {
  if (await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return !!s && s.kept === 'ready' && s.world.slots.length > 0 })) break
  await page.waitForTimeout(1000)
}
// The game's own blueprints, with a stand-in for the prize's picture: only their drawings are measured.
await page.evaluate(async () => {
  const g = await import('/src/lib/blueprint/gameBlueprint.ts'), me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
  for (const gift of g.GAME_GIFTS) await g.grantGiftReward(gift, me, async () => ({ iso: 'data:image/png;base64,iVBORw0KGgo=' }))
  const u = (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock
  u.setState({ queue: [] })
  window.__raise = async (n) => {
    const cards = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.slice(0, 8)
    u.setState({ queue: cards.map((c) => ({ rowKey: c.rowKey, owner: me, found: 'You found a blueprint', played: false, batch: 1000 + n })) })
    return cards.length
  }
  window.__clear = () => u.setState({ queue: [] })
  window.__examine = async (on) => {
    const cards = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards
    u.setState({ examineFor: on ? cards[cards.length - 1].rowKey : null })
  }
})
const cdp = await ctx.newCDPSession(page)
if (SLOW > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW })
await page.waitForTimeout(5000)
const r = Math.round
/** One showing: longest task and frames drawn within `ms` of `show`. */
const measure = async (how, show, ms) => {
  const t = await page.evaluate((how) => { window.__how = how; window.__drawn = 0; return performance.now() }, how)
  await show()
  await page.waitForTimeout(ms)
  return page.evaluate((t) => { const l = window.__long.filter((e) => e.at >= t - 5).map((e) => e.ms); return { longest: Math.max(0, ...l), over: l.filter((x) => x > 100).length, sum: l.reduce((a, x) => a + x, 0), drawn: window.__drawn, canvases: document.querySelectorAll('.bp-unlock canvas, .bp-ex canvas').length } }, t)
}
const drawnIn = async (ms) => { await page.evaluate(() => { window.__drawn = 0 }); await page.waitForTimeout(ms); return page.evaluate(() => window.__drawn) }
const say = (what, rows) => { for (const how of ['gpu', 'cpu']) { const x = rows.filter((q) => q.how === how); console.log(`${what}, ${how}: longest ${x.map((q) => r(q.longest)).join(', ')} ms; over 100 ms ${x.map((q) => q.over).join(', ')}; in long tasks ${x.map((q) => r(q.sum)).join(', ')} ms; drawn ${x.map((q) => q.drawn).join(', ')}; canvases ${x.map((q) => q.canvases).join(', ')}`) } }
const notices = [], sheets = []
let bad = 0
for (let i = 0; i < TIMES; i++) for (const how of i % 2 ? ['cpu', 'gpu'] : ['gpu', 'cpu']) {
  notices.push({ how, ...await measure(how, () => page.evaluate((n) => window.__raise(n), notices.length), 6000) })
  if (i === 0 && how === 'cpu') {
    const rest = await drawnIn(3000)
    await page.screenshot({ path: `${OUT}/notice.png`, timeout: 180_000 })
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'over'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); document.body.append(d) })
    await page.waitForTimeout(1500)
    const under = await drawnIn(3000), upUnder = await page.locator('.bp-unlock').count()
    await page.evaluate(() => document.getElementById('over').remove())
    await page.waitForTimeout(2500)
    await page.locator('.bp-unlock__close').first().click({ force: true })
    await page.waitForTimeout(1000)
    const away = await drawnIn(3000), up = await page.locator('.bp-unlock').count()
    console.log(`the notice of eight, drawings in 3 s: at rest ${rest}, under a dialog ${under} (notices up: ${upUnder}), put away ${away} (notices up: ${up})`)
    if (rest || under || away || up || upUnder) bad++
  }
  await page.evaluate(() => window.__clear())
  await page.waitForTimeout(1500)
}
say('notice', notices)
if (!notices.every((n) => n.canvases === 1)) { console.log('a notice was missing, or had more than one canvas'); bad++ }
await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
await page.waitForTimeout(1500)
await page.locator('.terrain-sheet__tab', { hasText: 'BLUEPRINTS' }).first().click({ force: true })
await page.waitForTimeout(3000)
for (let i = 0; i < TIMES; i++) for (const how of i % 2 ? ['cpu', 'gpu'] : ['gpu', 'cpu']) {
  sheets.push({ how, ...await measure(how, () => page.evaluate(() => window.__examine(true)), 6000) })
  if (i === 0) await page.screenshot({ path: `${OUT}/examine-${how}.png`, timeout: 180_000 })
  await page.evaluate(() => window.__examine(false))
  await page.waitForTimeout(1500)
}
say('examine', sheets)
if (!sheets.every((s) => s.canvases > 0)) { console.log('an EXAMINE sheet did not open'); bad++ }
await browser.close()
if (bad) process.exit(1)
console.log('done')
