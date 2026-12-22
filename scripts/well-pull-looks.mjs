/**
 * well-pull-looks.mjs - how a 32-core well's pull looks at its weakest and strongest, the triangle after a jump, and a walk
 * past the core as frames for a clip. The page's frames are run one by one on a clock of their own, so what is drawn is
 * what a phone draws at 60 or 30 frames a second, however slow the runner is. LOCAL: a fresh key, every socket answered
 * here, every other host blocked; the well is put in the page by hand, and nothing is signed for a relay or published.
 *
 * Usage: node scripts/well-pull-looks.mjs [http://127.0.0.1:5173/] [out dir] [weak-390 strong-390 jump-390 past-390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-pull-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
const JOBS = WIDTHS.length ? WIDTHS : ['weak-390', 'weak-1440', 'strong-390', 'strong-1440', 'jump-390', 'jump-1440', 'past-390']
for (const JOB of JOBS) for (let tries = 0, ok = false; tries < 4 && !ok; tries++) {
const [SCENE, W] = JOB.split('-')
const size = W === '390' ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  // Once __manual, no frame runs but by __step(ms): the page's clock (performance.now) and its animations go by that alone.
  await page.addInitScript(() => {
    const ask = window.requestAnimationFrame.bind(window), real = performance.now.bind(performance)
    let shift = 0, at = null, ids = 0; const live = new Map()
    performance.now = () => at ?? real() - shift
    window.requestAnimationFrame = (f) => { const id = ++ids; live.set(id, f); if (at === null) ask(() => { if (at !== null) return; const g = live.get(id); if (g) { live.delete(id); g(performance.now()) } }); return id }
    window.cancelAnimationFrame = (id) => { live.delete(id) }
    window.__manual = () => { at = performance.now() }
    window.__step = (ms) => {
      at += ms
      for (const a of document.getAnimations()) { if (a.playState === 'running') a.pause(); if (a.currentTime !== null) a.currentTime = Number(a.currentTime) + ms }
      const now = [...live]; live.clear(); for (const [, f] of now) f(at)
    }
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
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(1500)
  // The well by hand, its middle `ahead`, `up` and `aside` (toward the middle of the room) of where you are; and plain ground (fixtures/wellGround.ts).
  const spot = { weak: { ahead: 0, up: 0, aside: 930 }, strong: { ahead: 85, up: 45, aside: 30 }, jump: { ahead: 0, up: -40, aside: 0 }, past: { ahead: 30, up: -40, aside: 15 } }[SCENE]
  const put = await page.evaluate(async ({ spot, pk, ground, path }) => {
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const h = cs.position
    const f = walkLookDirection().forward
    const lx = Math.abs(f.x) > Math.abs(f.z) ? Math.sign(f.x) : 0, lz = lx === 0 ? Math.sign(f.z) || -1 : 0
    const inRoom = (v) => Number(v & 4095n)
    if ([h.x, h.y, h.z].some((v) => inRoom(v) < 220 || inRoom(v) > 3876)) return null
    const lateral = lx === 0 ? h.x : h.z; const s = inRoom(lateral) < 2048 ? 1 : -1
    const at = { x: h.x + BigInt(lx * spot.ahead + (lx === 0 ? s * spot.aside : 0)), y: h.y + BigInt(spot.up), z: h.z + BigInt(lz * spot.ahead + (lx === 0 ? 0 : s * spot.aside)) }
    const w = { owner: pk, id: 'looks', at, plane: cs.plane, cores: 32, strength: '1', placed: 1, createdAt: 1, out: false }
    const { wellKey } = await import('/src/lib/gravityWell/wellRules.ts'); const { wellField } = await import('/src/store/wellHold.ts')
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells; const owners = [{ owner: pk, wells: [w] }]
    G.setState({ owners }); G.subscribe((st) => { if (st.owners !== owners) G.setState({ owners }) })
    const lab = { key: wellKey(w), at, plane: cs.plane, cores: 32, strength: 1 }
    const set = wellField.set.bind(wellField); wellField.set = (_l, now, _i) => set([lab], now, true); wellField.set([], performance.now(), true)
    if (ground) {
      const g = await import('/src/store/fixtures/wellGround.ts'); const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems; const mine = []
      for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [n, make] of [['a', g.swellGround], ['b', g.terraceGround]]) mine.push({ key: `t${n}${i}${k}`, type: 'shard', plane: cs.plane, height: 84, mine: false, shard: { ...make(), id: `t${n}`, extent: 32 }, at: { x: h.x + BigInt(i * 64 - 10), y: h.y - 2n, z: h.z + BigInt(k * 64) } })
      S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
    }
    // A path of lines alone, 8 wide, straight ahead over the core: walked on, and seen through.
    if (path) {
      const { swellGround } = await import('/src/store/fixtures/wellGround.ts')
      const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems; const mine = []
      for (let n = 0; n < 6; n++) {
        const a = n * 16 - 8, b = a + 16; const P = (d, side) => [lx * d - lz * side, 0, lz * d + lx * side]
        const vertices = [P(a, -4), P(b, -4), P(b, 4), P(a, 4)].map((p) => ({ p, c: [0.05, 0.17, 0.16] }))
        mine.push({ key: `path${n}`, type: 'shard', plane: cs.plane, height: 84, mine: false, shard: { ...swellGround(), name: 'Path', id: `path${n}`, mode: 'lines', extent: 128, vertices, faces: [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]] }, at: { x: h.x, y: h.y - 1n, z: h.z } })
      }
      S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
    }
    const { useWalk } = await import('/src/store/useWalk.ts'); useWalk.getState().setGravity(false); useWalk.getState().enter()
    return { s, lx, lz }
  }, { spot, pk, ground: SCENE === 'weak' || SCENE === 'strong', path: SCENE === 'past' })
  if (!put) { console.log(JOB, 'home is at the edge of its room: another key'); continue }
  await page.waitForTimeout(6000)
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  // Looking down at it a little, as you would: dragged there, a bit at a time.
  if (SCENE === 'past') {
    await page.keyboard.press('Digit1')  // the pickaxe in hand: no outline of a piece to place in the way
    const pitch = () => page.evaluate(() => { const V = window.__camera.position.constructor; const e = window.__camera.matrixWorld.elements; return Math.asin(-new V(e[8], e[9], e[10]).normalize().y) * 180 / Math.PI })
    for (let k = 0, way = 1; k < 14 && Math.abs((await pitch()) + 27) > 3; k++) {
      const was = await pitch(); await page.mouse.move(195, 420); await page.mouse.down(); await page.mouse.move(195, 420 + way * 20, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(700)
      if (Math.abs((await pitch()) + 27) > Math.abs(was + 27)) way = -way
    }
    console.log(JOB, 'looking down', (await pitch()).toFixed(1))
  }
  await page.evaluate(async () => { const [h, p] = await Promise.all([import('/src/store/wellHold.ts'), import('/src/store/wellPull.ts')]); window.__w = { ...h, P: p.useWellPull }; (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); window.__manual() })
  /** What is drawn: how many streaks, the strongest, all of them summed, and those that cross the middle of the view (within 40 px of it). */
  const now = () => page.evaluate(({ w, h }) => {
    const { wellHold, wellWalker, wellField, P } = window.__w; const m = window.__scene.getObjectByName('well-current'), n = m?.visible ? m.geometry.instanceCount : 0
    let sum = 0, max = 0, mid = 0
    if (n) {
      const g = m.geometry.attributes, V = window.__camera.position.constructor
      const px = (a, i) => { const v = new V(a.array[3 * i], a.array[3 * i + 1], a.array[3 * i + 2]).applyMatrix4(m.matrixWorld).project(window.__camera); return [v.x * w / 2, v.y * h / 2, v.z] }
      for (let i = 0; i < n; i++) {
        const al = g.aAlpha.array[i]; sum += al; max = Math.max(max, al); const a = px(g.aHead, i), b = px(g.aTail, i); if (al < 0.03 || a[2] > 1 || b[2] > 1) continue
        const dx = b[0] - a[0], dy = b[1] - a[1]; const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(a[0] + dx * t, a[1] + dy * t) < 40) mid++
      }
    }
    return { held: wellHold.active, core: wellWalker.onCore, ground: wellWalker.grounded, speed: +Math.hypot(...wellWalker.v).toFixed(1), pull: +wellField.pulls[0].toFixed(3), lit: P.getState().warned.size, streaks: n, sum: +sum.toFixed(2), max: +max.toFixed(2), mid, mark: document.querySelectorAll('.pullmark').length }
  }, size)
  const step = async (ms = 1000 / 60) => { await page.evaluate((ms) => window.__step(ms), ms); await page.waitForTimeout(4) }
  const shot = async (n) => { console.log(JOB, n, JSON.stringify(await now())); await page.waitForTimeout(150); await page.screenshot({ timeout: 90000, path: `${OUT}/${n}.png` }) }
  const log = []
  if (SCENE === 'weak' || SCENE === 'strong') {
    if (SCENE === 'weak') { for (let i = 0; i < 40; i++) await step(); await page.keyboard.down('w') }
    let taken = 0
    for (let i = 0; i < 260 && taken < 3; i++) {
      await step(); const s = await now(); log.push(s)
      if (SCENE === 'weak' ? i === 60 + 25 * taken : s.held && s.speed > 14 + 14 * taken) await shot(`${W}-8-${SCENE}-${++taken}`)
      if (s.core) break
    }
    if (SCENE === 'weak') await page.keyboard.up('w')
  }
  if (SCENE === 'jump') {
    for (let i = 0; i < 240; i++) { await step(); if ((await now()).core && i > 40) break }
    for (let i = 0; i < 40; i++) await step()
    await shot(`${W}-9-jump-0-on-the-core`)
    let lit = -1
    for (let i = 0; i < 200; i++) {
      if (i === 0 || i === 62) { await page.keyboard.down(' '); await page.waitForTimeout(30); await page.keyboard.up(' ') }
      await step(); const s = await now(); log.push(s)
      if (i === 30) await shot(`${W}-9-jump-1-in-the-air`)
      if (s.lit && lit < 0) { lit = i; await shot(`${W}-9-jump-2-lit-again`) }
      if (lit >= 0 && i === lit + 6) await shot(`${W}-9-jump-3-a-tenth-later`)
      if (s.core && i > 75) break
    }
    console.log(JOB, 'lit again after', lit < 0 ? 'never' : `${((lit + 1) / 60).toFixed(2)} s`)
  }
  if (SCENE === 'past') {
    for (let i = 0; i < 40; i++) await step()
    await page.keyboard.down('w')
    for (let i = 0; i < 90; i++) { await step(1000 / 30); await step(1000 / 30); log.push(await now()); await page.screenshot({ timeout: 90000, path: `${OUT}/clip-${String(i).padStart(3, '0')}.png` }) }
    await page.keyboard.up('w')
  }
  console.log(JOB, 'every frame: streaks', log.map((s) => s.streaks).join(' ')); console.log(JOB, 'their strength summed', log.map((s) => s.sum).join(' '))
  console.log(JOB, 'over the middle', log.map((s) => s.mid).join(' ')); console.log(JOB, 'lit', log.map((s) => s.lit).join('')); console.log(JOB, 'core', log.map((s) => +s.core).join('')); console.log(JOB, 'speed', log.map((s) => s.speed).join(' '), 'sent', sent)
  ok = true
} catch (e) { console.log(JOB, 'FAILED', String(e).slice(0, 500)) } finally { await browser.close() }
}
