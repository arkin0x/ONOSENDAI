/**
 * recentre-layout.mjs: the recentre button (hud/RecentreButton.tsx; arkinox, 2026-12-03).
 *
 * At 375x667, 390x844, 844x390 and a desktop: no button before a pan; after a pan (a right drag of the mouse on a
 * desktop, two fingers' pan fed to the gesture on a phone) the button shows under the plane chip, meets neither the
 * compass, the plane chip, the menu button, the top-left stack nor the pad, and stays on screen; a press (or the 0 key on
 * the desktop) puts the view back and the button goes. Nothing reaches a relay: every socket is answered here. With
 * SHOTS=<dir>, a screenshot of each size with the button showing is saved there.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/recentre-layout.mjs [http://localhost:5391/]
 * Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const SHOTS = process.env.SHOTS
const SIZES = [
  { name: '375x667', w: 375, h: 667, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '1440x900 mouse', w: 1440, h: 900, touch: false },
]
const BOXES = { button: '.recentre', compass: '.compass-3d', chip: '.planechip', menu: '.hamburger-menu', stack: '.instruments', pad: '.touchpad', hint: '.touchhint' }
const meet = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
function measure(sels) {
  return Object.fromEntries(Object.entries(sels).map(([k, sel]) => {
    const e = document.querySelector(sel)
    if (!e || getComputedStyle(e).visibility === 'hidden') return [k, null]
    const r = e.getBoundingClientRect()
    return [k, r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null]
  }))
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (m) => { bad++; console.log(`FAIL ${m}`) }
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForSelector('.planechip', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(4000)
  const label = size.name
  if (await page.$('.recentre')) fail(`${label}: button before any pan`)
  const rig0 = await page.evaluate(() => window.__rig?.())
  if (size.touch) {
    // Two fingers' pan, fed as the page's touches would feed it (scene/ViewFly.ts installFlyTouches).
    await page.evaluate(async () => {
      const { panGesture } = await import('/src/scene/ViewFly.ts')
      panGesture.down(91, 100, 300, 0); panGesture.down(92, 260, 300, 600)
      for (let i = 1; i <= 10; i++) { panGesture.move(91, 100 + i * 8, 300); panGesture.move(92, 260 + i * 8, 300) }
      await new Promise((r) => setTimeout(r, 300))
      panGesture.up(91); panGesture.up(92)
    })
  } else {
    // A right drag of the mouse on the scene.
    await page.mouse.move(size.w / 2, size.h / 2)
    await page.mouse.down({ button: 'right' })
    for (let i = 1; i <= 10; i++) await page.mouse.move(size.w / 2 + i * 12, size.h / 2)
    await page.mouse.up({ button: 'right' })
  }
  await page.waitForTimeout(600)
  const rig1 = await page.evaluate(() => window.__rig?.())
  if (rig0 && rig1 && Math.hypot(rig1.target[0] - rig0.target[0], rig1.target[1] - rig0.target[1], rig1.target[2] - rig0.target[2]) < 0.1) fail(`${label}: the pan did not move the view`)
  const r = await page.evaluate(`(${measure.toString()})(${JSON.stringify(BOXES)})`)
  if (!r.button) { fail(`${label}: no button after a pan`); await ctx.close(); continue }
  for (const k of Object.keys(r)) if (k !== 'button' && meet(r.button, r[k])) fail(`${label}: button meets ${k}`)
  if (r.button.r > size.w || r.button.b > size.h || r.button.l < 0 || r.button.t < 0) fail(`${label}: off screen`)
  // Under the plane chip; on a phone on its side, to the left of the compass, its foot level with the chip's.
  if (r.chip && size.h > 520 && r.button.t < r.chip.b) fail(`${label}: not under the plane chip`)
  if (r.chip && size.h <= 520 && (r.button.r > r.chip.l || Math.abs(r.button.b - r.chip.b) > 1)) fail(`${label}: not beside the compass with its foot on the chip's`)
  console.log(`${label}: button ${JSON.stringify(r.button)}; chip ${JSON.stringify(r.chip)}`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/recentre-${size.name.replace(/\W+/g, '-')}.png` })
  // A cursor move keeps the pan: the button stays.
  await page.evaluate(async () => {
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const s = useCyberspace.getState(); const a = s.axes().right
    s.moveCursor({ axis: a.axis, dir: a.dir })
  })
  await page.waitForTimeout(500)
  if (!(await page.$('.recentre'))) fail(`${label}: a cursor move took the pan away`)
  if (size.touch) await page.tap('.recentre').catch(async () => { await page.evaluate(() => document.querySelector('.recentre')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))) })
  else await page.keyboard.press('Digit0')
  // Software GL draws few frames a second here: give the 400 ms ease time to finish.
  await page.waitForTimeout(2000)
  if (await page.$('.recentre')) fail(`${label}: button still there after recentre`)
  const rig2 = await page.evaluate(() => window.__rig?.())
  const cursor = await page.evaluate(async () => { const { useCyberspace } = await import('/src/store/useCyberspace.ts'); return useCyberspace.getState().cursorOffset() })
  if (rig2 && Math.hypot(rig2.target[0] - cursor[0], rig2.target[1] - cursor[1], rig2.target[2] - cursor[2]) > 1e-3) fail(`${label}: recentred onto ${rig2.target} but the cursor is at ${cursor}`)
  if (rig1 && rig2) console.log(`${label}: target before pan ${rig0?.target.map((v) => v.toFixed(2))}, panned ${rig1.target.map((v) => v.toFixed(2))}, recentred ${rig2.target.map((v) => v.toFixed(2))}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all good')
process.exit(bad ? 1 : 0)
