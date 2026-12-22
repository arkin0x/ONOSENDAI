/**
 * well-eye-shots.mjs - what you see standing on a plain ball a gravity well holds you on: on top of it, at its side and
 * underneath, each a page loaded with you there. Prints how high the camera is over your feet's point, along your up.
 * LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then node scripts/well-eye-shots.mjs [http://127.0.0.1:5173/] [out dir] [top side below]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-eye-shots', ...ONLY] = process.argv
mkdirSync(OUT, { recursive: true })
const R = 60, cores = 8, strength = 2, SUB = 3, size = { w: 390, h: 844, touch: true }
/** Where the ball's middle is from you: you stand a step over its skin, a little off its corner points. */
const PLACES = { top: [3, -R - 1, 2], side: [-R - 1, 3, 2], below: [3, R + 1, 2] }
for (const [NAME, from] of Object.entries(PLACES)) for (let tries = 0, ok = ONLY.length > 0 && !ONLY.includes(NAME); tries < 5 && !ok; tries++) {
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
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
  const hold = () => page.evaluate(async () => {
    const [hold, w, f, c, F, T] = await Promise.all([import('/src/store/wellHold.ts'), import('/src/store/useWalk.ts'), import('/src/store/walkFluid.ts'), import('/src/store/useCyberspace.ts'), import('/src/store/fluidSwitch.ts'), import('/src/store/useToast.ts')])
    window.__m = { ...hold, ...w, fluidState: f.fluidState, C: c.useCyberspace, F: F.useFluidWalk, T: T.useToast }
  })
  await hold()
  const home = await page.evaluate(() => { const p = window.__m.C.getState().position; return [p.x, p.y, p.z].map(String) })
  if (home.some((v) => { const inRoom = Number(BigInt(v) & 4095n); return inRoom > 4096 - 2 * R - 40 || inRoom < 2 * R + 40 })) { console.log(NAME, 'home is at the edge of its room: another key'); continue }
  const install = (o) => page.evaluate(async ({ R, SUB, cores, strength, from, late, home }) => {
    const { swellGround } = await import('/src/store/fixtures/wellGround.ts')
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const S = (await import('/src/store/useShards.ts')).useShards
    const { wellField } = await import('/src/store/wellHold.ts')
    const h = C.getState().position; const room = (v) => ((v >> 12n) << 12n) + 1000n
    const mid = from === 'room' ? { x: room(h.x), y: room(h.y), z: room(h.z) } : { x: BigInt(home[0]) + BigInt(from[0]), y: BigInt(home[1]) + BigInt(from[1]), z: BigInt(home[2]) + BigInt(from[2]) }
    const g = (1 + Math.sqrt(5)) / 2
    let v = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]]
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    const unit = (p) => { const l = Math.hypot(...p); return p.map((x) => x / l) }
    v = v.map(unit)
    for (let n = 0; n < SUB; n++) {
      const seen = new Map(); const half = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!seen.has(k)) { seen.set(k, v.length); v.push(unit(v[a].map((x, i) => (x + v[b][i]) / 2))) } return seen.get(k) }
      f = f.flatMap(([a, b, c]) => { const x = half(a, b), y = half(b, c), z = half(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]] })
    }
    const vertices = v.map((p, n) => { const t = p.map((x) => Math.round(x * R * 120)); const w = t.map((x) => Math.floor(x / 120)); return { p: w, t: t.map((x, a) => x - w[a] * 120), c: n % 3 ? [0.12, 0.13, 0.16] : [0.3, 0.34, 0.4] } })
    const plane = C.getState().plane
    const item = { key: 'lab-ball', type: 'shard', plane, height: 84, mine: false, shard: { ...swellGround(), id: 'lab-ball', name: 'Ball', extent: 128, vertices, faces: f }, at: mid }
    const was = S.getState().worldItems
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), item], discovered: { ...st.discovered } }))
    const lab = { key: 'lab-well', at: mid, plane, cores, strength }
    window.__lab = { mid, R, facets: f.length }
    await new Promise((r) => setTimeout(r, late))
    const set = wellField.set.bind(wellField); wellField.set = (list, now, instant) => set([...list, lab], now, instant)
    wellField.set([], performance.now(), late === 0)
    return { faces: f.length, wells: wellField.n }
  }, { R, SUB, cores, strength, home, ...o })
  await page.evaluate(() => { window.__m.useWalk.getState().setGravity(true); localStorage.setItem('onosendai:walkGravity', 'on') }); await page.waitForTimeout(500)
  await page.reload({ waitUntil: 'load' }); await hold(); await install({ from, late: 900 })
  await page.waitForTimeout(13000)
  const s = await page.evaluate(async () => {
    const { wellHold, wellWalker, wellView, C, fluidState } = window.__m; const { walkEye } = await import('/src/lib/walkEye.ts'); const { mid, R } = window.__lab; const c = C.getState(), f = fluidState().frac, x = c.axes()
    const P = ['x', 'y', 'z'].map((a) => Number(c.cursor[a] - mid[a]) + f[a]); const u = wellView.turned ? [...wellView.up] : [0, 1, 0]
    const r = [x.right, x.up, x.out].map((d) => u[{ x: 0, y: 1, z: 2 }[d.axis]] * d.dir); const cam = window.__camera.position
    return { walking: c.walking, held: wellHold.active, ground: wellWalker.grounded, up: u.map((v) => +v.toFixed(2)), overBall: +(Math.hypot(...P) - R).toFixed(2), eyeOverFeet: +((cam.x - walkEye.x) * r[0] + (cam.y - walkEye.y) * r[1] + (cam.z - walkEye.z) * r[2]).toFixed(3) }
  })
  console.log(NAME, JSON.stringify(s), 'sent', sent)
  await page.screenshot({ timeout: 120000, path: `${OUT}/390-${NAME}.png` })
  ok = s.held && s.ground
} catch (e) { console.log(NAME, 'FAILED', String(e).slice(0, 600)) } finally { await browser.close() }
}
