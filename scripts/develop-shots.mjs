/**
 * develop-shots.mjs: DEVELOP's gesture on SURVEY (owner, 2026-11-28: "when
 * you press and hold the survey button, the SMASH button fades away quickly
 * and you see a 'DEVELOP' button slide up from the survey button; sliding
 * your finger up switches the DEVELOP button to be active and restarts the
 * timer. The develop timer is 10 seconds instead of 5. Once complete, the
 * chunk flashes bright and now has a blue outline, and you can start
 * building"), at a phone upright (390x844), with a video: a real touch held
 * on SURVEY, DEVELOP risen in SMASH's place, the finger slid up (10 s), back
 * down (5 s) and up again, held to the end, the flash, the plot's blue
 * outline, blocks placed on the plot, and its survey card.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every
 * socket is answered here (EOSE, OK); LOCAL is set before load.
 *
 * Usage: start the dev server (npx vite --port 5299), then
 *   node scripts/develop-shots.mjs [http://localhost:5299/] [out dir]
 * Exit 1 if a step did not happen.
 */
import { chromium } from 'playwright'
import { mkdirSync, renameSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5299/'
const OUT = process.argv[3] ?? '/tmp/develop-shots'
mkdirSync(OUT, { recursive: true })
const W = 390, H = 844
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, recordVideo: { dir: OUT, size: { width: W, height: H } } })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
let n = 0
const shot = async (name) => { n++; await page.screenshot({ path: `${OUT}/${W}x${H}-${String(n).padStart(2, '0')}-${name}.png` }) }
const cdp = await ctx.newCDPSession(page)
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] })
const centre = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }, sel)
const hold = () => page.evaluate(async () => { const h = (await import('/src/terrain/surveyHold.ts')).useSurveyHold.getState(); return { since: h.since, mode: h.mode, offer: h.offer, key: h.key } })
const slide = async (from, to, steps = 8) => { for (let i = 1; i <= steps; i++) { await touch('touchMove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps); await page.waitForTimeout(25) } }

await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
})
await page.waitForTimeout(800)
const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
if (!entered) problems.push('TERRAIN did not open')
await page.waitForTimeout(4000)
await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ hint: 3 }) })
await page.evaluate(() => { const later = [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? '')); later?.click() })
// The look tipped down a little, so the chunk's lower edges are in view.
await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 60) })
// The layers round you read (answered empty here), so DEVELOP may be offered (DECK-0009 §3.10a rule 1).
await page.evaluate(async () => { const t = await import('/src/store/terrainShare.ts'); await t.readNear(true) })
await page.waitForTimeout(1500)
const offered = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const k = t.surveyTarget(); return { key: k, offered: t.developOffered(k) } })
console.log('target', JSON.stringify(offered))
if (!offered.offered) problems.push('DEVELOP is not offered on the empty chunk here')
await shot('survey-offered')

// 1. A real touch held on SURVEY: SMASH fades, DEVELOP rises out of SURVEY into SMASH's place.
const sv = await centre('.terrain-act--survey')
if (!sv) problems.push('no SURVEY button')
await touch('touchStart', sv.x, sv.y)
await page.waitForTimeout(350)
await shot('held-develop-risen')
const h1 = await hold()
if (h1.since === null || h1.mode !== 'survey' || !h1.offer) problems.push(`the survey hold did not start with DEVELOP offered: ${JSON.stringify(h1)}`)
const dv = await centre('.terrain-act--develop')
if (!dv) problems.push('DEVELOP did not rise')
const smashOpacity = await page.evaluate(() => getComputedStyle(document.querySelector('.terrain-act--smash')).opacity)
if (smashOpacity !== '0') problems.push(`SMASH did not fade: opacity ${smashOpacity}`)

// 2. Slid up onto DEVELOP: active, the ring DEVELOP's 10 seconds.
await slide(sv, dv)
await page.waitForTimeout(1200)
await shot('slid-up-develop-active')
const h2 = await hold()
if (h2.mode !== 'develop') problems.push(`sliding up did not switch to DEVELOP: ${JSON.stringify(h2)}`)

// 3. Slid back down: SURVEY again (5 s); then up again, DEVELOP restarted at 10 s.
await slide(dv, sv)
await page.waitForTimeout(700)
await shot('slid-down-survey-again')
const h3 = await hold()
if (h3.mode !== 'survey') problems.push(`sliding down did not go back to SURVEY: ${JSON.stringify(h3)}`)
await slide(sv, dv)
const upAt = Date.now()
await page.waitForTimeout(4000)
await shot('develop-half-way')

// 4. Held to the end: the chunk flashes bright (a still takes about a second in this renderer, longer than the flash: the
// video holds it), then keeps a blue outline.
while ((await hold()).since !== null && Date.now() - upAt < 14000) await page.waitForTimeout(100)
await touch('touchEnd')
await page.waitForTimeout(1500)
const after = await page.evaluate(async (key) => {
  const t = await import('/src/store/useTerrain.ts')
  const sh = await import('/src/store/terrainShare.ts')
  const s = t.terrainSession
  return { revision: s.revisions.get(key), shown: sh.shownRevision(key), message: t.useTerrain.getState().message, outlines: null }
}, offered.key)
console.log('after', JSON.stringify(after))
if (after.revision?.revision !== 0) problems.push(`the chunk was not developed: ${JSON.stringify(after)}`)
await shot('plot-blue-outline')
// Turned towards a corner of the plot: its blue edges meet there.
for (const dx of [120, 120]) {
  await page.evaluate(async (dx) => { (await import('/src/lib/walkLook.ts')).walkLookBy(dx, 0) }, dx)
  await page.waitForTimeout(1200)
  await shot('plot-outline-turned')
}
await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(-240, 0) })
await page.waitForTimeout(800)

// 5. Building on the plot: a few blocks carried and placed in open air.
await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  t.useTerrain.setState({ inventory: db.carriedInto(db.carriedInto(t.useTerrain.getState().inventory, 3, 40), 5, 6) })
  const s = t.terrainSession
  const w = t.offsetOf(s, t.headNow())
  const st = t.useTerrain.getState()
  const slot3 = st.inventory.hotbar.indexOf(3)
  if (slot3 >= 0) st.selectSlot(slot3)
  let placed = 0
  for (let x = -3; x <= 3; x++) for (let z = 8; z <= 12; z++) if (t.useTerrain.getState().place(null, { cell: [w[0] + x, w[1] - 6, w[2] + z], eye: null })) placed++
  const slot5 = t.useTerrain.getState().inventory.hotbar.indexOf(5)
  if (slot5 >= 0) t.useTerrain.getState().selectSlot(slot5)
  for (let x = -1; x <= 1; x++) for (let y = -5; y <= -4; y++) if (t.useTerrain.getState().place(null, { cell: [w[0] + x, w[1] + y, w[2] + 10], eye: null })) placed++
  return placed
}).then((p) => { console.log('placed', p); if (!p) problems.push('nothing could be placed on the plot') })
await page.waitForTimeout(2500)
await shot('building-on-plot')

// 6. The plot's survey card.
await page.evaluate((key) => { void import('/src/terrain/surveyCardState.ts').then((m) => m.openSurveyCard(key)) }, offered.key).catch((e) => problems.push(`the card did not open: ${e.message}`))
await page.waitForTimeout(2500)
await shot('plot-card')

const video = page.video()
await ctx.close()
if (video) { const p = await video.path(); renameSync(p, `${OUT}/${W}x${H}-develop-gesture.webm`) }
await browser.close()
if (problems.length) { console.log('PROBLEMS:\n' + problems.join('\n')); process.exit(1) }
console.log('ok')
