/**
 * portal-fall-shots.mjs - out of a portal past the tour you fall at once, as after any press (store/usePortals.ts
 * enterPortal): a window 3 gibsons ahead leads to a place 12 over a floor, and a hop that is cancelled leaves you where
 * you were, its floor by then 12 lower. As it was in review (`entering` let go first, so the app opened MAIN by itself
 * and you hung in the air) and as it is. The window, the walk into it, USE and the hop's proof are the app's own. LOCAL:
 * a fresh key, every socket answered here, every other host blocked; nothing reaches a relay.
 *
 * Usage: start the dev server, then
 *   [HOW=through|cancelled] node scripts/portal-fall-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'portal-fall-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [1440, 390]) for (const when of ['hanging', 'now']) for (const how of (process.env.HOW ?? 'through,cancelled').split(',')) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } }) })
  const page = await ctx.newPage()
  // As it was: `entering` let go before WALK opens again, so the watcher (store/mainOrView.ts) opens MAIN first.
  if (when === 'hanging') await page.route(/store\/usePortals\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text(); const old = was.replace(/if \(!wasWalking\) return;?/, 'usePortals.setState({ entering: false }); if (!wasWalking) return;')
    console.log('as it was', old !== was)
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
  await page.waitForTimeout(3000)
  // A floor under you and a window 3 ahead that leads 40 gibsons to the side, where the floor is 12 lower.
  await page.evaluate(async (pk) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const sh = (await import('/src/store/useShards.ts')).useShards
    const { withConstrain } = await import('/src/lib/walkConstrain.ts'); const { positionHex } = await import('/src/lib/events.ts')
    const { walkFacing } = await import('/src/lib/walkEye.ts'); const { useWalk } = await import('/src/store/useWalk.ts')
    const plane = cs.headPlane; const h = { ...cs.position }; const f = walkFacing.forward
    const ahead = Math.abs(f.x) > Math.abs(f.z) ? [Math.sign(f.x), 0] : [0, Math.sign(f.z)]
    const box = (name, lo, hi, c) => {
      const vertices = [], faces = []
      for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c })
      for (const [a, b, cc, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, cc], [a, cc, d])
      return { id: name, name, unit: 0, extent: 32, mode: 'solid', vertices, faces, up: false, spin: 0, author: pk }
    }
    const to = { x: h.x + BigInt(-ahead[1] * 40), y: h.y, z: h.z + BigInt(ahead[0] * 40) }
    const at = (p, y) => ({ x: p.x, y: p.y + BigInt(y), z: p.z })
    const win = { ...box('Window', ahead[0] ? [-1, 0, -3] : [-3, 0, -1], ahead[0] ? [1, 6, 3] : [3, 6, 1], [0.6, 0.3, 1]), extra: { portal: true } }
    const item = (id, p, shard, tags = []) => ({ eventId: id, type: 'shard', at: p, plane, height: 12, author: pk, shard, bagId: 'bag-' + id, lookupId: 'look-' + id, createdAt: 1, inner: { id, pubkey: pk, kind: 3330, created_at: 1, content: '', tags: [['C', positionHex(p, plane)], ...tags, ['-']] } })
    const near = withConstrain(box('Near floor', [-12, -1, -12], [12, 0, 12], [0.1, 0.5, 0.5]), 'all'); const far = withConstrain(box('Far floor', [-12, -1, -12], [12, 0, 12], [0.5, 0.4, 0.1]), 'all')
    sh.setState({ discovered: { near: item('near', at(h, 0), near), far: item('far', at(to, -12), far), win: item('win', { x: h.x + BigInt(ahead[0] * 3), y: h.y, z: h.z + BigInt(ahead[1] * 3) }, win, [['portal', positionHex(to, plane), 'Lower deck']]) } })
    useWalk.getState().setGravity(true); window.__to = to; window.__h = h
  }, pk)
  await page.waitForTimeout(2500)
  const state = () => page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const w = (await import('/src/store/useWalk.ts')).useWalk.getState(); const p = (await import('/src/store/usePortals.ts')).usePortals.getState()
    const { walkFall } = await import('/src/lib/walkEye.ts')
    return { y: Number(cs.cursor.y - window.__h.y) + Math.round(walkFall.offset), side: Number(cs.cursor.x - window.__h.x + cs.cursor.z - window.__h.z), walking: cs.walking, falling: w.falling, gravity: w.gravity, offer: p.offer?.to.label ?? null, entering: p.entering, proof: cs.proof.status }
  })
  console.log(W, when, how, 'start', JSON.stringify(await state()))
  for (let k = 0; k < 12 && !(await state()).offer; k++) { await page.keyboard.down('w'); await page.waitForTimeout(150); await page.keyboard.up('w'); await page.waitForTimeout(500) }
  // Off the near floor's middle, so a hop that does not go still has it under you: taken away for that run, a lower one left.
  console.log(W, when, how, 'at the window', JSON.stringify(await state()))
  const use = page.getByRole('button', { name: /^USE/ }).first()
  if (await use.isVisible().catch(() => false)) await use.click(); else { console.log('no USE button seen'); await page.evaluate(async () => { void (await import('/src/store/usePortals.ts')).usePortals.getState().enter() }) }
  if (how === 'cancelled') {
    await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace; const sh = (await import('/src/store/useShards.ts')).useShards
      const d = sh.getState().discovered; sh.setState({ discovered: { ...d, near: { ...d.near, at: { ...d.near.at, y: d.near.at.y - 12n } } } })
      for (let k = 0; k < 400 && cs.getState().proof.status !== 'computing'; k++) await new Promise((r) => setTimeout(r, 5))
      window.__was = cs.getState().proof.status; cs.getState().cancel()
    })
    console.log('cancelled at', await page.evaluate(() => window.__was))
  }
  for (let k = 0; k < 120 && !((await state()).walking && !(await state()).entering); k++) await page.waitForTimeout(250)
  // Nothing is pressed from here.
  const seen = []; for (let k = 0; k < 8; k++) { const s = await state(); seen.push(`${s.y}${s.falling ? ' falling' : ''}`); await page.waitForTimeout(500) }
  console.log(W, when, how, 'RESULT after coming out, height every half second', JSON.stringify(seen), JSON.stringify(await state()))
  await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${how}-${when}.png` })
} finally { await browser.close() }
}
