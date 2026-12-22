/**
 * far-dots-shots.mjs - shards too far off to be more than a dot (scene/FarShardDots.tsx), with no gravity well: the disc
 * shader as v2 has it, as this branch has it (twice, for how much two loads differ by themselves), and with the reflection's
 * share written into the size line, which the far dots then no longer replace. The same key and shards each time. LOCAL.
 */
import { chromium } from 'playwright'
import { getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-mirror-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [1440, 390]) for (const when of ['v2', 'now', 'now-again', 'line-changed']) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  if (when === 'v2' || when === 'line-changed') await page.route(/scene\/pointDisc\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    const own = 'vPx = max(vPx * uViewShare, min(vPx, 1.5));'
    const old = when === 'v2' ? was.replace(own, '') : was.replace(own, '').replace('uMaxPx * uDpr);', 'uMaxPx * uDpr) * uViewShare;')
    console.log(when, 'changed', old !== was)
    await route.fulfill({ response: r, body: old })
  })
  page.on('pageerror', (e) => console.log('page error', e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) console.log('console', m.text().slice(0, 400)) })
  const sk = new Uint8Array(32).fill(7); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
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
  await page.evaluate(async () => {
    const { swellGround } = await import('/src/store/fixtures/wellGround.ts')
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false })
    ;(await import('/src/store/padMode.ts')).switchMode('hop')
    await new Promise((r) => setTimeout(r, 3000))
    C.setState({ scaleExp: 9 })
    const cs = C.getState(); const c = cs.cursor
    const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems
    const { constrain, ...plain } = swellGround()
    const colors = [[1, 0.35, 0.3], [0.35, 1, 0.5], [0.45, 0.6, 1], [1, 0.9, 0.4]]
    const mine = []
    // Sixteen sizes, one gibson to about ninety, in a sheet round the cursor: a dot's width follows its shard's.
    for (let i = -12; i <= 12; i++) for (let k = -8; k <= 8; k++) {
      const n = Math.abs(i * 17 + k); const r = 1.35 ** (n % 16); const t = Math.round(r * 120)
      const v = [[t, 0, 0], [-t, 0, 0], [0, t, 0], [0, -t, 0], [0, 0, t], [0, 0, -t]].map((p) => { const w = p.map((x) => Math.floor(x / 120)); return { p: w, t: p.map((x, a) => x - w[a] * 120), c: colors[n % 4] } })
      mine.push({ key: `far${i}:${k}`, type: 'shard', plane: cs.plane, height: 84, mine: true, shard: { ...plain, id: `far${n % 16}:${n % 4}`, extent: 128, vertices: v, faces: [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]] }, at: { x: c.x + BigInt(i * 200), y: c.y + BigInt(k * 200), z: c.z } })
    }
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
  })
  await page.waitForTimeout(8000)
  // Nearer by one: a shard that was a dot stays one up to twice its size, and is drawn as wide as it is.
  await page.evaluate(async () => { (await import('/src/store/useCyberspace.ts')).useCyberspace.setState({ scaleExp: 8 }) })
  await page.waitForTimeout(9000)
  console.log(W, when, JSON.stringify(await page.evaluate(async () => { const { farCull } = await import('/src/scene/farCull.ts'); const s = {}; for (let i = 0; i < farCull.dotCount; i++) { const k = farCull.dots[i].dotSteps; s[k] = (s[k] ?? 0) + 1 } return { dots: farCull.dotCount, boxes: farCull.boxCount, steps: s } })))
  await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${when}.png` })
} finally { await browser.close() }
}
