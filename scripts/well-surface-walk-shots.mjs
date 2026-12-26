/**
 * well-surface-walk-shots.mjs - a gravity well's surface marks in the app itself (src/scene/wellSurface.ts): standing
 * and walking on a core of 32 gibsons in WALK, looking at your feet, with the reflection off, and in VIEW's third
 * person; as it was and as it is, at 390 and 1440 wide. The well is another owner's, set straight into this page's
 * own store and field: nothing is placed, signed or published. "As it was" is drawn through the new code with the
 * marks off and a mesh as coarse as the old one (the old 40 by 20 ball is gone from the code).
 * LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then
 *   node scripts/well-surface-walk-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|412|390 ...]
 * WHEN=after draws only as it is. UP=8 sets the core's top that many gibsons under you (3 when left out) and
 * adds a picture from there, before the walk begins.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-surface-walk-shots', ...WIDTHS] = process.argv
const CORES = Number(process.env.CORES ?? 32)
const UP = Number(process.env.UP ?? 3)
mkdirSync(OUT, { recursive: true })
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [390, 1440]) for (const when of (process.env.WHEN ?? 'before,after').split(',')) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : W === 412 ? { w: 412, h: 915, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  if (when === 'before') await page.route(/scene\/wellCore\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    const old = was.replace(/function surfaceAmount\(rc\) \{/, 'function surfaceAmount(rc) { return 0;').replace(/quads: \d+/g, 'quads: 10')
    console.log('as it was', old !== was && /return 0;/.test(old))
    await route.fulfill({ response: r, body: old })
  })
  page.on('pageerror', (e) => console.log('page error', e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) console.log('console', m.text().slice(0, 1200)) })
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
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(3000)
  // Another owner's well, its core's top two gibsons under your feet: into the store (what is drawn) and the field (what pulls).
  console.log(W, when, 'well', JSON.stringify(await page.evaluate(async ([cores, up]) => {
    const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const { useGravityWells } = await import('/src/store/useGravityWells.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    const h = headNow()
    const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at: { x: h.x, y: h.y - BigInt(cores + up), z: h.z }, plane: cs.plane, cores, strength: '1', placed: 1, createdAt: 1, out: false }
    const set = () => {
      wellField.set([{ key: `${placementKey(well)}|1`, at: well.at, plane: well.plane, cores, strength: 1, instant: true }], performance.now())
      useGravityWells.setState((s) => ({ owners: [{ owner: well.owner, wells: [well] }], version: s.version + 1 }))
    }
    set()
    // The store's own reads may clear it: kept as set while the pictures are taken.
    window.__keepWell = setInterval(() => { if (useGravityWells.getState().owners[0]?.owner !== well.owner) set() }, 500)
    return { cores, below: cores + up, plane: cs.plane }
  }, [CORES, UP])))
  if (process.env.UP) {
    // From above, looking down at it: WALK without gravity keeps your height.
    await page.evaluate(async (px) => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false); w.getState().enter(); (await import('/src/lib/walkLook.ts')).walkLookBy(0, px) }, Math.round(size.w * 55 / 360))
    await page.waitForTimeout(7000)
    await page.screenshot({ timeout: 120000, path: `${OUT}/${size.w}-${when}-above.png` })
    console.log(W, when, 'above', UP)
    await page.evaluate(async (px) => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, -px) }, Math.round(size.w * 55 / 360))
    await page.waitForTimeout(1500)
  }
  await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(true); w.getState().enter() })
  await page.waitForTimeout(12000)
  const where = () => page.evaluate(async () => {
    const m = await import('/src/scene/wellMirror.ts'); const { wellWalker } = await import('/src/store/wellHold.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const w = m.mirrorWellsForTest().find((x) => x.shown); const c = window.__camera
    if (!w) return { well: false, walking: cs.walking }
    const cores = Math.round(w.mat.uniforms.uGib.value * w.rc)
    return { walking: cs.walking, onCore: wellWalker.onCore, coreGibsons: cores, eyeOverSurface: +(((c.position.distanceTo(w.centre) - w.rc) * w.mat.uniforms.uGib.value)).toFixed(3), marks: w.mat.uniforms.uDetail.value, reflecting: +w.mat.uniforms.uReflOn.value.toFixed(2) }
  })
  const shot = async (name) => {
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    await page.screenshot({ timeout: 120000, path: `${OUT}/${size.w}-${when}-${name}.png` })
    console.log(W, when, name, JSON.stringify(await where()))
  }
  await shot('walk')
  // Walking on: the same view a few gibsons further.
  await page.keyboard.down('w'); await page.waitForTimeout(2500); await page.keyboard.up('w')
  await page.waitForTimeout(1500)
  await shot('walk-on')
  // Looking at your feet.
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 260) })
  await page.waitForTimeout(2500)
  await shot('walk-feet')
  // The reflection off.
  await page.evaluate(async () => { (await import('/src/scene/wellMirror.ts')).wellMirrorSwitch.on = false })
  await page.waitForTimeout(2500)
  await shot('reflection-off')
  await page.evaluate(async () => { (await import('/src/scene/wellMirror.ts')).wellMirrorSwitch.on = true; (await import('/src/lib/walkLook.ts')).walkLookBy(0, -260) })
  // VIEW: third person.
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await page.waitForTimeout(7000)
  await shot('view')
  console.log('events refused by the stub:', sent)
} finally { await browser.close() }
}
