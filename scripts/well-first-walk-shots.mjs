/**
 * well-first-walk-shots.mjs - the first WALK after a page load, over nothing, with gravity on and a gravity well in reach:
 * the well takes you and gravity stays on. A well is placed and the page is loaded again; the app opens MAIN, walking, by
 * itself. As it was (store/walkFluid.ts wellsReachNow without its clock, store/mainOrView.ts not saying the app opened it, so nothing waits for the wells)
 * and as it is. LOCAL: a fresh key, every socket answered here,
 * every other host blocked; nothing is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/well-first-walk-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-first-walk-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [1440, 390]) for (const when of ['before', 'after']) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  if (when === 'before') await page.route(/store\/walkFluid\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    const old = was.replace(/wellField\.io\[NOW\] = performance\.now\(\);?/, '')
    console.log('as it was', old !== was)
    await route.fulfill({ response: r, body: old })
  })
  if (when === 'before') await page.route(/store\/mainOrView\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text(); const old = was.replace(/viewOrMain\(\{\s*byApp: true\s*\}\)/, 'viewOrMain()')
    console.log('as it was, the start', old !== was)
    await route.fulfill({ response: r, body: old })
  })
  page.on('pageerror', (e) => console.log('page error', e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) console.log('console', m.text().slice(0, 400)) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(1000)
  const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let k = 0; k < 60; k++) {
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts[196] ?? 0) > 0) break
    await page.waitForTimeout(500)
  }
  const placed = await page.evaluate(async () => {
    const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const w = await import('/src/store/useGravityWells.ts'); const h = headNow()
    const at = { x: h.x + 6n, y: h.y + 3n, z: h.z }
    let why = w.beginWellPlacing(at, cs.plane, h)
    for (let k = 0; why && k < 20; k++) { await new Promise((r) => setTimeout(r, 500)); why = w.beginWellPlacing(at, cs.plane, h) }
    const said = w.placeWell(1, '1', h)
    await new Promise((r) => setTimeout(r, 4000))
    return { why, said, wells: w.wellsActive(w.useGravityWells.getState()) }
  })
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
  await page.reload({ waitUntil: 'load' })
  // What turns WALK on and gravity off, when, and what the field held by then.
  await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace; const w = (await import('/src/store/useWalk.ts')).useWalk
    const { wellField } = await import('/src/store/wellHold.ts'); window.__said = []
    const say = (what) => window.__said.push(`${Math.round(performance.now())} ${what} walking ${cs.getState().walking} gravity ${w.getState().gravity} wells ${wellField.n} clock ${Math.round(wellField.io[0])} ${(new Error().stack ?? '').split('\n').slice(3, 9).map((l) => l.trim().replace(/^at /, '').replace(/\(.*\/src\//, '(').replace(/\?[^:]*/, '')).join(' < ')}`)
    say('start'); cs.subscribe((s, p) => { if (s.walking !== p.walking) say('walk') }); w.subscribe((s, p) => { if (s.gravity !== p.gravity) say('gravity') })
    const { wellHold, wellWalker } = await import('/src/store/wellHold.ts'); let was = ''
    // Each change of the hold, and where the walker, the well and its strength stand then.
    setInterval(() => {
      const c = cs.getState(); const f = wellField; const from = (window.__from ??= { ...c.cursor })
      const line = `held ${wellHold.active} core ${wellWalker.onCore} known ${wellHold.known?.(c.cursor)} head ${c.atHead()} zoom ${c.scaleExp} at ${c.cursor.x - from.x},${c.cursor.y - from.y},${c.cursor.z - from.z} ramp ${f.n ? `${f.from[0].toFixed(2)}>${f.to[0]}` : '-'}`
      if (line !== was) { was = line; window.__said.push(`${Math.round(performance.now())} ${line} p ${[...wellWalker.p].map((v) => v.toFixed(2))} well ${f.n ? [f.cx[0], f.cy[0], f.cz[0], f.R[0], f.near[0], f.plane[0], c.plane, f.factor(0, performance.now()).toFixed(2)] : ''}`) }
    }, 30)
    let n = wellField.n; setInterval(() => { if (wellField.n !== n) { n = wellField.n; say('wells') } }, 20)
  })
  await page.waitForTimeout(14000)
  const said = async () => { for (const l of await page.evaluate(() => window.__said.splice(0))) console.log('   ', l) }
  const now = () => page.evaluate(async () => {
    const { wellField, wellHold, wellWalker } = await import('/src/store/wellHold.ts'); const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    return { walking: cs.walking, gravity: (await import('/src/store/useWalk.ts')).useWalk.getState().gravity, wells: wellField.n, clock: Math.round(wellField.io[0]), held: wellHold.active, onCore: wellWalker.onCore }
  })
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  console.log(W, when, 'placed', JSON.stringify(placed), 'loaded', JSON.stringify(await now()))
  await said()
  // The app opens MAIN, walking, by itself: nothing is pressed.
  await page.waitForTimeout(6000)
  console.log(W, when, 'after', JSON.stringify(await now()))
  await said()
  await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${when}.png` })
  console.log('events refused by the stub:', sent)
} finally { await browser.close() }
}
