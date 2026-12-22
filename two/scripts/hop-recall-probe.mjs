/**
 * hop-recall-probe.mjs: after a hop from VIEW lands the avatar on the cursor, VIEW's slot is VIEW again (owner,
 * 2026-12-11: "if you move the cursor in view, then HOP, after the hop is successful you'll still have to "recall"
 * before you can switch out of view ... after a hop your avatar is at the cursor, so the recall should go away on its
 * own").
 *
 * 390x844, a finger. VIEW from MAIN, the cursor moved a few cells (the pad's NUDGE steps, moveCursor), HOP HERE held
 * past its bar, the proof waited for. Then VIEW's slot (VIEW or RECALL), V's way (viewSlotRecalls) and the state that
 * decides them, at once and again after the landing's glide. Shots before the hop, held, landed and after the glide.
 *
 * Never publishes: LOCAL mode, a fresh key, and every EVENT the page sends over any socket is answered with OK false.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/hop-recall-probe.mjs http://localhost:53xx/ <out dir>
 * Env: TAG=<word> for the shot names; STEPS=<n> cells to move the cursor (default 3); FLY=1 to fly first, so the view
 * is flown off as well. Exits 1 when VIEW is not back in its slot once the hop has landed.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5347/', OUT = 'hop-recall'] = process.argv.slice(2)
const TAG = process.env.TAG ?? 'probe'
const STEPS = Number(process.env.STEPS ?? 3)
mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
await ctx.routeWebSocket(/.*/, (ws) => {
  const server = ws.connectToServer()
  ws.onMessage((msg) => {
    try { const m = JSON.parse(String(msg)); if (Array.isArray(m) && m[0] === 'EVENT') { console.log('blocked an EVENT'); ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])); return } } catch { /* pass */ }
    server.send(msg)
  })
  server.onMessage((msg) => ws.send(msg))
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
await page.waitForFunction(() => !!window.__store && !!window.__scene && !!window.__camera, null, { timeout: 120_000 })
if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
await settle(page, 8000)
/** Any card in the way (WHAT CHANGED after the first hop, a tour toast): its GOT IT, LATER or close. */
async function dismissCards() {
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /^\s*(GOT IT|LATER|CLOSE)\s*$/i.test(el.textContent ?? '') && el.getBoundingClientRect().width > 0); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }
}
await dismissCards()

/** What decides VIEW's slot, and the slot itself. */
const state = () => page.evaluate(async () => {
  const s = window.__store.getState()
  const k = (p) => `${p.x},${p.y},${p.z}`
  const seen = (sel) => { const el = document.querySelector(sel); return !!el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility === 'visible' && !el.closest('.touchops__away') }
  const { viewSlotRecalls } = await import('/src/store/viewToggle.ts')
  const { useViewFly } = await import('/src/lib/viewFly.ts')
  return {
    cursor: k(s.cursor), position: k(s.position), anchor: k(s.anchor), plane: s.plane, headPlane: s.headPlane, anchorPlane: s.anchorPlane,
    events: s.events.length, proof: s.proof.status, viewing: s.viewing(), flown: useViewFly.getState().flown,
    slot: seen('.touchops__recall') ? 'RECALL' : seen('.touchops__commit.is-view') ? 'VIEW' : 'other', vRecalls: viewSlotRecalls(),
  }
})
const centre = (sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel)
  if (!el) return null
  const b = el.getBoundingClientRect()
  if (b.width === 0 || getComputedStyle(el).visibility !== 'visible' || el.closest('.touchops__away')) return null
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
}, sel)

// VIEW, once the app is up to take it (a loaded machine can take a while to reach MAIN).
for (let i = 0; i < 20 && !(await page.evaluate(() => window.__store.getState().viewing())); i++) {
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await settle(page, 2500)
}
if (process.env.FLY) { await page.keyboard.down('KeyS'); await settle(page, 1200); await page.keyboard.up('KeyS'); await settle(page, 1500) }
// The cursor a few cells off, as NUDGE's steps move it.
await page.evaluate((n) => { const s = window.__store.getState(); const r = s.axes().right; for (let i = 0; i < n; i++) window.__store.getState().moveCursor({ axis: r.axis, dir: r.dir }) }, STEPS)
await settle(page, 1200)
const before = await state()
console.log('MOVED', JSON.stringify(before))
check(before.slot === 'RECALL', `the cursor off you: RECALL in VIEW's slot (${before.slot})`)
await page.screenshot({ path: `${OUT}/${TAG}-1-cursor-moved.png` })

// HOP HERE held past its bar, by a finger.
const hop = await centre('.viewhop')
check(!!hop, 'HOP HERE stands ready')
if (hop) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hop.x, y: hop.y, id: 1 }] })
  await settle(page, 1200)
  await page.screenshot({ path: `${OUT}/${TAG}-2-hop-held.png` })
  await settle(page, 1300)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}
// The proof and the landing.
await page.waitForFunction(() => { const s = window.__store.getState(); return s.proof.status !== 'computing' && s.events.length > 0 && s.position.x === s.cursor.x && s.position.y === s.cursor.y && s.position.z === s.cursor.z }, null, { timeout: 120_000 }).catch(() => console.log('the hop did not land in 120 s'))
const landed = await state()
console.log('LANDED', JSON.stringify(landed))
check(landed.position === before.cursor, `the avatar landed on the cursor (${landed.position})`)
await settle(page, 400)
const soon = await state()
console.log('SOON', JSON.stringify(soon))
await page.screenshot({ path: `${OUT}/${TAG}-3-landed.png` })
await settle(page, 3000)
await dismissCards()
await settle(page, 400)
const after = await state()
console.log('AFTER GLIDE', JSON.stringify(after))
check(after.slot === 'VIEW', `after the landing's glide, VIEW is back in its slot (${after.slot})`)
check(after.vRecalls === false, 'and V leaves VIEW (no RECALL first)')
await page.screenshot({ path: `${OUT}/${TAG}-4-after-glide.png` })

await browser.close()
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1) }
console.log('\nall ok')
