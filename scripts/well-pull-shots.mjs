/**
 * well-pull-shots.mjs - being pulled by a gravity well: the red triangle on the wells' chip and beside the well in the open
 * chip (hud/AuroraChip.tsx), and the streaks that run past you into it (scene/WellCurrent.tsx), over authored ground.
 * One moment of the fall is held for its picture: every frame loop on the page waits, however slowly the picture is taken.
 * (Stopping the page's clock instead left some browsers never answering.) LOCAL: a fresh key, every socket answered here,
 * every other host blocked; nothing is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/well-pull-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
import { streakWidths, wearStreaks } from './streakWidth.mjs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-pull-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [1440, 390]) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  // Held, every frame loop on the page waits, and what was drawn last stays: a picture of one moment, however long it takes.
  await page.addInitScript(() => { const ask = window.requestAnimationFrame.bind(window); window.__hold = false; window.requestAnimationFrame = (f) => ask(function go(t) { if (window.__hold) ask(go); else f(t) }) })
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
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let k = 0; k < 60; k++) {
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts[196] ?? 0) > 0) break
    await page.waitForTimeout(500)
  }
  // Two wells: one ahead, 26 gibsons off and a little up; one far to the side, that does not reach you.
  console.log('placed', JSON.stringify(await page.evaluate(async () => {
    const { headNow } = await import('/src/store/useTerrain.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const cs = C.getState()
    const w = await import('/src/store/useGravityWells.ts')
    const h = headNow(); const f = walkLookDirection().forward
    const lx = Math.abs(f.x) > Math.abs(f.z) ? Math.sign(f.x) : 0, lz = lx === 0 ? Math.sign(f.z) || -1 : 0
    const put = async (d, side, up, cores) => {
      const at = { x: h.x + BigInt(lx * d - lz * side), y: h.y + BigInt(up), z: h.z + BigInt(lz * d + lx * side) }
      let why = w.beginWellPlacing(at, cs.plane, h)
      for (let k = 0; why && k < 20; k++) { await new Promise((r) => setTimeout(r, 500)); why = w.beginWellPlacing(at, cs.plane, h) }
      return { why, placed: w.placeWell(cores, '1', h) }
    }
    const near = await put(12, 0, 3, 4)
    await new Promise((r) => setTimeout(r, 1500))
    const far = await put(-10, 10, 1, 1)
    const { swellGround } = await import('/src/store/fixtures/wellGround.ts')
    window.__pull = { lx, lz, h, ground: !!swellGround }
    return { near, far }
  }), (k, v) => (typeof v === 'bigint' ? String(v) : v)))
  // Ground all round, authored (fixtures/wellGround.ts): nine tiles, as a landscape has.
  await page.evaluate(async () => {
    const g = await import('/src/store/fixtures/wellGround.ts'); const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const h = headNow()
    const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems
    const mine = []
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [n, make] of [['a', g.swellGround], ['b', g.terraceGround]]) mine.push({ key: `t${n}${i}${k}`, type: 'shard', plane: cs.plane, height: 84, mine: false, shard: { ...make(), id: `t${n}`, extent: 32 }, at: { x: h.x + BigInt(i * 64 - 10), y: h.y - 2n, z: h.z + BigInt(k * 64) } })
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
  })
  // From 26 gibsons off the first, 60 or so from the second (a 1-core well reaches 32).
  await page.evaluate(async () => {
    (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(4)
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const { lx, lz, h } = window.__pull
    const at = { x: h.x - BigInt(lx * 14), y: h.y + 2n, z: h.z - BigInt(lz * 14) }
    C.setState({ position: { ...at }, cursor: { ...at } })
    const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false); w.getState().enter()
  })
  await page.waitForTimeout(8000)
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  const now = () => page.evaluate(async () => {
    const { wellHold, wellWalker, wellField } = await import('/src/store/wellHold.ts'); const p = (await import('/src/store/wellPull.ts')).useWellPull.getState()
    const c = window.__scene.getObjectByName('well-current')
    return { held: wellHold.active, onCore: wellWalker.onCore, speed: +Math.hypot(...wellWalker.v).toFixed(2), pulls: [...wellField.pulls.slice(0, wellField.n)].map((x) => +x.toFixed(3)), told: p.wells.size, streaks: c?.visible ? c.geometry.instanceCount : 0, chip: (() => { const e = document.querySelector('.statchip--aurora'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) })(), mark: document.querySelectorAll('.pullmark').length }
  })
  const shot = async (n) => { const t = Date.now(); try { await page.screenshot({ timeout: 60000, path: `${OUT}/${n}.png` }); console.log('shot', n, Date.now() - t, 'ms') } catch (e) { console.log('shot', n, 'FAILED', e.message.split('\n')[0]) } }
  const held = async (n) => { console.log(size.w, n, JSON.stringify(await now())); await shot(`${size.w}-${n}`); await page.evaluate(() => { window.__hold = false }) }
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
  await page.keyboard.down('w')
  // Held from inside the page the moment both wells pull and enough streaks are in view.
  const got = await page.evaluate(async () => {
    const { useWellPull } = await import('/src/store/wellPull.ts')
    for (let i = 0; i < 1500; i++) { const c = window.__scene.getObjectByName('well-current'); if (c?.visible && c.geometry.instanceCount > 12 && useWellPull.getState().wells.size > 1) { window.__hold = true; return true } await new Promise((r) => setTimeout(r, 5)) }
    return false
  })
  console.log('held in the fall', got)
  // The same held moment with the streaks as wide as they were, and as they are.
  for (const before of [true, false]) {
    await wearStreaks(page, before)
    // One frame more, drawn with them.
    await page.evaluate(() => new Promise((r) => { window.__hold = false; requestAnimationFrame(() => requestAnimationFrame(() => { window.__hold = true; r() })) }))
    if (before) await shot(`${size.w}-pulled-before`)
    const w = await streakWidths(page); console.log(size.w, before ? 'streaks before' : 'streaks now', JSON.stringify(w))
    if (!before && w.over > 0) { console.log('FAIL a streak is over three pixels wide'); process.exitCode = 1 }
  }
  await held('pulled')
  await page.keyboard.up('w')
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/hud/statusPanels.ts')).setStatusPanel('auroras', true) })
  await page.waitForTimeout(1500)
  await held('chip-open')
} finally { await browser.close() }
}
