/**
 * well-compass-shots.mjs - the 3D compass on either side of a gravity well whose core stands across two chunks (owner,
 * 2026-12-20: "the position of the gravity well and myself in the 3d compass jumps incorrectly when i am spinning around
 * the gravity well"): you on one side of the core and then on the other, as the compass was (its two changed lines put
 * back as the page loads) and as it is. LOCAL: a fresh key, every socket answered here, every other host blocked; nothing
 * is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/well-compass-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-compass-shots', ...WIDTHS] = process.argv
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
  if (when === 'before') await page.route(/scene\/compassGravity\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    const old = was.replace(/wellHold\.active \? CHUNK_KEEP : 0/, '0').replace(/held \? wellWalker\.p\[c\] : 0/, '0')
    console.log('the old compass', old !== was)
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
  await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })
  // A 1-core well in the middle of the border between two chunks, the nearest one on x.
  await page.evaluate(async () => {
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const c = C.getState().cursor
    window.__at = { x: c.x & ~31n, y: (c.y & ~31n) + 16n, z: (c.z & ~31n) + 16n }
    const { wellField } = await import('/src/store/wellHold.ts')
    wellField.set([{ key: 'shot', at: window.__at, plane: C.getState().plane, cores: 1, strength: 1 }], performance.now(), true)
    C.setState({ cursor: { ...window.__at, x: window.__at.x + 2n } })
    const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(true); w.getState().enter()
  })
  for (const [side, dx] of [['right', 2n], ['left', -2n]]) {
    await page.evaluate(async (dx) => { (await import('/src/store/useCyberspace.ts')).useCyberspace.setState({ cursor: { ...window.__at, x: window.__at.x + BigInt(dx) } }) }, String(dx))
    await page.waitForTimeout(6000)
    console.log(W, when, side, JSON.stringify(await page.evaluate(async () => { const { wellHold, wellWalker } = await import('/src/store/wellHold.ts'); const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor; const a = window.__at; return { held: wellHold.active, core: wellWalker.onCore, off: [c.x - a.x, c.y - a.y, c.z - a.z].map(Number) } })))
    await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${when}-${side}.png` })
    const s = W === 390 ? 128 : 160
    await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${when}-${side}-close.png`, clip: { x: W - s - 14, y: 12, width: s + 2, height: s + 2 } })
  }
  console.log('events refused by the stub:', sent)
} finally { await browser.close() }
}
