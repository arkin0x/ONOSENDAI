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
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [390, 1440]) for (const when of ['v2', 'now', 'now-again', 'line-changed']) {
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
  await page.waitForFunction(() => window.__scene && window.__camera && window.__gl, null, { timeout: 120000 })
  // The far dots' own buffers and material (FarShardDots.tsx), sized as it sizes them, a row for each width it draws, held
  // before the eye in the live scene: near, as a far shard's dot is as dim as the headlamp leaves it there.
  console.log(W, when, JSON.stringify(await page.evaluate(async () => {
    const far = await import('/src/scene/FarShardDots.tsx'); const { sizeDisc } = await import('/src/scene/pointDisc.ts'); const cull = await import('/src/scene/farCull.ts')
    const three = await import((await (await fetch('/src/scene/wellMirror.ts')).text()).match(/from "([^"]*three\.js[^"]*)"/)[1])
    const widths = []; for (let k = cull.DOT_STEPS_MIN; k <= cull.DOT_STEPS_MAX; k++) widths.push(k)
    const buf = far.dotBuffers(256); const colors = [[1, 0.35, 0.3], [0.35, 1, 0.5], [0.45, 0.6, 1], [1, 0.9, 0.4]]
    let n = 0
    for (let r = 0; r < widths.length; r++) for (let i = 0; i < 20; i++) {
      buf.positions.set([(i - 9.5) * 0.08, 0.9 - r * 0.1, -4], n * 3); buf.colors.set(colors[i % 4], n * 3); buf.sizes[n] = widths[r]; n++
    }
    for (const name of ['position', 'aColor', 'aSteps']) buf.geometry.getAttribute(name).needsUpdate = true
    buf.geometry.setDrawRange(0, n)
    const m = far.dotMaterial(); m.depthTest = false; const pts = new three.Points(buf.geometry, m); pts.frustumCulled = false; pts.renderOrder = 9999
    pts.onBeforeRender = () => sizeDisc(m, window.__gl.getPixelRatio(), innerHeight)
    window.__scene.add(pts); pts.matrixAutoUpdate = false
    const follow = () => { window.__camera.updateMatrixWorld(); pts.matrix.copy(window.__camera.matrixWorld); pts.matrixWorldNeedsUpdate = true; requestAnimationFrame(follow) }; follow()
    return { widths, dots: n, stepPx: cull.DOT_STEP_PX }
  })))
  await page.waitForTimeout(4000)
  await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${when}.png` })
  await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${when}-dots.png`, clip: { x: W / 2 - 150, y: size.h / 2 - 160, width: 300, height: 200 } })
} finally { await browser.close() }
}
