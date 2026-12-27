/**
 * boundary-text-shots.mjs: the words on an hX boundary wall, looked at straight on (owner, 2026-12-27: "the h13+
 * boundary walls don't let you look at the text on them directly, or it rearranges the text so it's never in the
 * center of your field of view (reticle) and it's kinda annoying").
 *
 * Opens the app in LOCAL with a throwaway key, stands STEPS gibsons short of a 2^17 line on x (an h17 or higher
 * boundary) in WALK, faces the wall, then turns so the reticle is on the middle of the label nearest it, and shoots.
 * With CLIP=1 it then turns the view slowly across the wall, left to right and back, a frame a step, for a clip.
 * Prints, for each shot, the label aimed at and how far the view's centre is from it.
 *
 * Nothing reaches a relay: every other host is blocked and every socket is answered here; no EVENT is ever sent.
 *
 *   node scripts/boundary-text-shots.mjs http://localhost:5341/ <out dir> [tag]
 *   Env: SIZES=412x915,915x412 (the default), STEPS=6, CLIP=1 (frames into <out dir>/clip-<tag>-<size>/)
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5341/'
const OUT = process.argv[3] ?? 'boundary-text'
const TAG = process.argv[4] ?? 'shot'
const STEPS = BigInt(process.env.STEPS ?? 6)
const SIZES = (process.env.SIZES ?? '412x915,915x412').split(',').map((s) => { const [w, h] = s.split('x').map(Number); return { name: s, w, h } })
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(URL)
  await page.waitForFunction(() => !!window.__camera && !!window.__store, null, { timeout: 120000 }).catch(() => {})
  await page.waitForTimeout(4000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const stood = await page.evaluate(async (steps) => {
    const tut = await import('/src/store/useTutorial.ts')
    if (tut.useTutorial.getState().active) tut.useTutorial.getState().end?.('skipped')
    if (tut.tutorialRunFor?.()) tut.useTutorial.setState({ active: false })
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const s = useCyberspace.getState()
    const p0 = s.position
    const mid = (v) => ((v >> 13n) << 13n) + 4096n
    // STEPS short of the next 2^17 line on x; y and z in the middle of their 2^13 spans, far from any other line.
    const p = { x: (((p0.x >> 17n) + 1n) << 17n) - BigInt(steps), y: mid(p0.y), z: mid(p0.z) }
    useCyberspace.setState({ position: { ...p }, cursor: { ...p }, anchor: { ...p } })
    ;(await import('/src/store/padMode.ts')).enterWalk({ noFall: true })
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 1, y: 0, z: 0 })
    return { at: `${p.x}, ${p.y}, ${p.z}`, walking: useCyberspace.getState().walking }
  }, Number(STEPS))
  console.log(`${size.name}: stood ${JSON.stringify(stood)}`)
  await page.waitForTimeout(6000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})

  /**
   * Where the view's centre meets the x wall, the label nearest it (the wall's own label grid, read from its
   * uniforms), and, if `aim`, faces the middle of that label. Returns the label's middle and the view centre's miss
   * from it, gibsons along and up the wall.
   */
  const label = (aim, pick) => page.evaluate(async ([aim, pick]) => {
    const m = window.__scene.getObjectByName('hx-boundary-wall')
    if (!m || !m.visible) return { shown: false }
    const u = m.material.uniforms
    const f = u.uStrength.value.findIndex((x) => x > 0)
    const c = window.__camera
    c.updateMatrixWorld(); m.updateWorldMatrix(true, false)
    const inv = m.matrixWorld.clone().invert()
    const eye = c.getWorldPosition(c.position.clone()).applyMatrix4(inv)
    const ahead = c.getWorldPosition(c.position.clone()).add(c.getWorldDirection(c.position.clone())).applyMatrix4(inv).sub(eye).normalize()
    const plane = u.uCentre.value[f].x
    const t = (plane - eye.x) / ahead.x
    const hit = [eye.z + ahead.z * t, eye.y + ahead.y * t]
    const tile = [u.uTile.value.x, u.uTile.value.y]
    const anchor = u.uAnchor ? [u.uAnchor.value[f].x, u.uAnchor.value[f].y] : [0, 0]
    const centreOf = (gu, gv) => {
      const row = Math.floor(gv / tile[1]), shift = (row - 2 * Math.floor(row / 2)) * 0.5 * tile[0]
      return [(Math.floor((gu - shift) / tile[0]) + 0.5) * tile[0] + shift - anchor[0], (row + 0.5) * tile[1] - anchor[1]]
    }
    // The label at the view's centre, or `pick` (a label's middle, the one first aimed at) to aim at that one again.
    const lc = pick ?? centreOf(hit[0] + anchor[0], hit[1] + anchor[1])
    if (aim) (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: plane - eye.x, y: lc[1] - eye.y, z: lc[0] - eye.z })
    return { shown: true, height: u.uHeights.value[f], label: lc.map((v) => +v.toFixed(3)), miss: [hit[0] - lc[0], hit[1] - lc[1]].map((v) => +v.toFixed(3)), distance: +(plane - eye.x).toFixed(2) }
  }, [aim, pick])
  const first = await label(true, null)
  console.log(`${size.name}: first look ${JSON.stringify(first)}`)
  for (let i = 0; i < 3; i++) { await page.waitForTimeout(1500); await label(true, first.label) }
  await page.waitForTimeout(2500)
  const aimed = await label(false, first.label)
  console.log(`${size.name}: aimed ${JSON.stringify(aimed)}`)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}.png` })
  console.log(`${size.name}: ${OUT}/${TAG}-${size.name}.png`)

  if (process.env.CLIP === '1') {
    const dir = `${OUT}/clip-${TAG}-${size.name}`
    mkdirSync(dir, { recursive: true })
    const t0 = Date.now()
    // Across the wall and back: the view turned about up, 20 degrees each side of the label, a frame every 4 degrees.
    const base = await page.evaluate(() => { const c = window.__camera; c.updateMatrixWorld(); const d = c.getWorldDirection(c.position.clone()); return [d.x, d.y, d.z] })
    const yaws = []
    for (let a = 0; a <= 20; a += 4) yaws.push(a)
    for (let a = 16; a >= -20; a -= 4) yaws.push(a)
    for (let a = -16; a <= 0; a += 4) yaws.push(a)
    let n = 0
    for (const deg of yaws) {
      await page.evaluate(async ([deg, aimAt]) => {
        // Turn about cyberspace y from the label's direction (in the wall's frame, which is cyberspace's axes).
        const m = window.__scene.getObjectByName('hx-boundary-wall'), c = window.__camera
        c.updateMatrixWorld(); m.updateWorldMatrix(true, false)
        const inv = m.matrixWorld.clone().invert()
        const eye = c.getWorldPosition(c.position.clone()).applyMatrix4(inv)
        const plane = m.material.uniforms.uCentre.value[m.material.uniforms.uStrength.value.findIndex((x) => x > 0)].x
        const d = [plane - eye.x, aimAt[1] - eye.y, aimAt[0] - eye.z]
        const r = deg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r)
        ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: d[0] * cs - d[2] * sn, y: d[1], z: d[0] * sn + d[2] * cs })
      }, [deg, first.label])
      await page.waitForTimeout(100)
      await page.screenshot({ path: `${dir}/f${String(n++).padStart(4, '0')}.png`, scale: 'css' })
    }
    console.log(`${size.name}: ${n} clip frames in ${dir}, ${((Date.now() - t0) / 1000).toFixed(0)} s (base ${base.map((v) => v.toFixed(2))})`)
  }
  await ctx.close()
}
await browser.close()
