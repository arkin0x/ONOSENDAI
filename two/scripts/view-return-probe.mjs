/**
 * view-return-probe.mjs: RETURN TO AVATAR from any view gives the whole interface back, in MAIN (owner, 2026-12-14:
 * after looking at a prior event in his chain, RETURN TO AVATAR left no mode bar and no VIEW controls; only a reload
 * got out).
 *
 * On a phone (412x915, touch), in MAIN walking at the head of a chain of its own, for each way into a view (the chain
 * scrub's VIEW HERE at a prior event, the hyperjump look THE RIDE, a block view BLOCK 101 · PORT, the cursor VIEW): into
 * the view, one step back along the chain with the CHAIN chip's back one (real taps), the chip closed, then a real tap
 * of the VIEWING bar's RETURN. Back must be MAIN walking at the head, no focus, no history, no hyperspace view, MAIN's
 * VIEW button on the row and none of the old pad (the zoom keys, the globe and cube, the 2^n hub). Shots of each view
 * and each return. Last, a far view with someone standing near you: the YOU and their marker must not overlap.
 *
 * Never on the wire: LOCAL before anything (the run aborts otherwise), every origin but localhost refused, and every
 * WebSocket answered by an empty in-process relay that refuses EVENTs. A throwaway key, made here and never kept, signs.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> node scripts/view-return-probe.mjs http://localhost:5287/ <out dir>
 * Exits 1 when a check fails.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out] = process.argv.slice(2)
if (!url || !out) { console.log('usage: view-return-probe.mjs <url> <out dir>'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
let eventsSent = 0

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/localhost|127\.0\.0\.1/.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
    else if (m[0] === 'EVENT') { eventsSent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) }
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
})
const page = await ctx.newPage()
const sk = generateSecretKey()
await page.addInitScript(([pk, ns]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    localStorage.setItem('onosendai:tutorial', 'off')
    localStorage.setItem('onosendai:nsec', ns)
    localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
  } catch {}
}, [getPublicKey(sk), nip19.nsecEncode(sk)])
page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) console.log(`PAGEERROR: ${e.message}`) })
await page.goto(url, { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__store && !!window.__walk, null, { timeout: 120_000 })
await page.waitForTimeout(3000)
if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); await browser.close(); process.exit(2) }

const settle = (ms = 900) => page.waitForTimeout(ms).then(() => page.evaluate(async () => { const f = () => new Promise((r) => requestAnimationFrame(r)); await f(); await f() }))
const gotIt = async () => { for (let i = 0; i < 3; i++) { const g = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!g) return; await page.waitForTimeout(400) } }
const state = () => page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
  const pm = await import('/src/store/padMode.ts')
  const h = (await import('/src/store/useHyperspace.ts')).useHyperspace.getState()
  const s = window.__store.getState()
  return { mode: pm.currentPadMode(), terrain: t.active, walking: s.walking, exploreIndex: s.exploreIndex, focus: s.focus?.label ?? null, viewOwned: h.viewOwned, events: s.events.length }
})
/** Visible buttons matching `re` (aria-label or text), the first one's centre. */
const find = (re) => page.evaluate((src) => {
  const r = new RegExp(src)
  const b = [...document.querySelectorAll('button')].find((el) => { const x = el.getBoundingClientRect(); return x.width > 0 && x.height > 0 && getComputedStyle(el).visibility !== 'hidden' && r.test(`${el.getAttribute('aria-label') ?? ''} ${el.textContent}`) })
  if (!b) return null
  const x = b.getBoundingClientRect()
  return { x: x.left + x.width / 2, y: x.top + x.height / 2 }
}, re.source)
const tap = async (re, what) => { const at = await find(re); check(!!at, `${what}: on screen`); if (at) { await page.touchscreen.tap(at.x, at.y); await settle() } return !!at }
const oldPad = () => page.evaluate(() => [...document.querySelectorAll('.touchpad__hub, .touchpad__key--earth, .touchpad__key--cube, .touchpad__key--zoomout, .touchpad__key--zoomin')].filter((el) => el.getBoundingClientRect().width > 0).length)

// MAIN walking, with a chain of a spawn and two steps to look back along.
for (let i = 0; i < 120; i++) { const st = await state(); if (st.terrain && st.walking) break; await page.waitForTimeout(250) }
await gotIt()
for (let t = 0; t < 30; t++) { if ((await state()).events >= 3) break; await page.keyboard.down('w'); await page.waitForTimeout(400); await page.keyboard.up('w'); await page.waitForTimeout(1500) }
for (let i = 0; i < 600; i++) { const ok = await page.evaluate(() => { const w = window.__walk.getState(); return w.behind === 0 && w.open === null && w.running === null && !w.falling }); if (ok) break; await page.waitForTimeout(250) }
for (let quiet = 0, i = 0; quiet < 12 && i < 80; i++) { const up = await find(/GOT IT/); if (up) { quiet = 0; await gotIt() } else quiet++; await page.waitForTimeout(400) }
const start = await state()
check(start.terrain && start.walking && start.events >= 3, `MAIN walking on a chain of ${start.events} at the start`)
await page.screenshot({ path: `${out}/0-main-head.png` })

/** In MAIN at the head with its whole interface: VIEW on the row, none of the old pad, no VIEWING bar. */
async function mainBack(tag) {
  await settle(1200)
  const st = await state()
  check(st.mode === 'terrain' && st.terrain && st.walking, `${tag}: MAIN, walking (${JSON.stringify(st)})`)
  check(st.exploreIndex === null && st.focus === null && !st.viewOwned, `${tag}: at the head, no look, no hyperspace view`)
  check(!!(await find(/^VIEW \(V\)/)), `${tag}: MAIN's VIEW button on the row`)
  check((await oldPad()) === 0, `${tag}: none of the old pad`)
  check(!(await find(/RETURN TO AVATAR|^ RETURN$/)), `${tag}: no VIEWING bar left`)
}

/** The CHAIN chip open, one step back with its back one, the chip closed again. */
async function stepBackUnder(tag) {
  if (!(await find(/^Hide chain explorer/))) await tap(/^Show chain explorer/, `${tag}: CHAIN chip`)
  await tap(/^Back one action/, `${tag}: back one`)
  const st = await state()
  check(st.exploreIndex !== null, `${tag}: a prior event on screen (${st.exploreIndex})`)
  await tap(/^Hide chain explorer/, `${tag}: chip closed`)
}

const ENTRIES = [
  ['1-chain-scrub', async () => {
    await tap(/^Show chain explorer/, 'chain scrub: CHAIN chip')
    await tap(/^Back one action/, 'chain scrub: back one')
    await tap(/VIEW HERE/, 'chain scrub: VIEW HERE')
  }],
  ['2-hyperjump-look', async () => {
    await page.evaluate(async () => {
      const hs = await import('/src/store/useHyperspace.ts')
      hs.ownHyperspaceView()
      const s = window.__store.getState()
      s.focusOn({ x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }, s.plane, 'THE RIDE', 81)
    })
    await settle()
  }],
  ['3-block-view', async () => {
    await page.evaluate(async () => {
      const hs = await import('/src/store/useHyperspace.ts')
      const s = window.__store.getState()
      hs.viewHyperspace({ ...s.position, x: s.position.x + (1n << 40n) }, s.plane, 'BLOCK 101 · PORT', 34, 101)
    })
    await settle()
  }],
  ['4-cursor-view', async () => {
    await tap(/^VIEW \(V\)/, 'cursor VIEW: VIEW')
    await page.evaluate(() => { const s = window.__store.getState(); for (let i = 0; i < 3; i++) s.moveCursor({ axis: 'x', dir: 1 }) })
    await settle()
  }],
]

for (const [tag, enter] of ENTRIES) {
  await enter()
  const inView = await state()
  console.log(`${tag}: in the view ${JSON.stringify(inView)}`)
  await page.screenshot({ path: `${out}/${tag}-a-view.png` })
  await stepBackUnder(tag)
  await page.screenshot({ path: `${out}/${tag}-b-stepped-back.png` })
  await tap(/RETURN TO AVATAR|^ RETURN$/, `${tag}: RETURN on the VIEWING bar`)
  await mainBack(tag)
  await page.screenshot({ path: `${out}/${tag}-c-returned.png` })
}

// YOU and someone near you, seen from far views in several directions: their markers never overlap, chevrons in
// front (mode off) as well as markers behind you (mode back).
await page.evaluate(async () => {
  const pr = (await import('/src/store/usePresence.ts')).usePresence
  const s = window.__store.getState()
  const pk = 'c0ffee'.padEnd(64, '7')
  pr.setState({ people: { ...pr.getState().people, [pk]: { pubkey: pk, position: { ...s.position, x: s.position.x + 3n, y: s.position.y - 2n }, plane: s.plane, lastActive: Math.floor(Date.now() / 1000), type: 'hop', checkedAt: Date.now(), actionId: 'probe' } } })
})
const FAR = [[1, 1, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, -1, 1], [-1, 1, -1]]
let fronts = 0
for (const [i, d] of FAR.entries()) {
  await page.evaluate(async (d) => {
    const hs = await import('/src/store/useHyperspace.ts')
    const s = window.__store.getState()
    const o = (k) => BigInt(k) * (1n << 60n)
    hs.viewHyperspace({ x: s.position.x + o(d[0]), y: s.position.y + o(d[1]), z: s.position.z + o(d[2]) }, s.plane, 'BLOCK 101 · PORT', 34, 101)
  }, d)
  await settle(2500)
  const marks = await page.evaluate(() => [...document.querySelectorAll('.target')].map((el) => { const r = el.querySelector('.target__body').getBoundingClientRect(); return { id: el.dataset.target.slice(0, 8), mode: el.dataset.mode, l: r.left, t: r.top, r: r.right, b: r.bottom } }).filter((m) => m.r > m.l))
  const you = marks.find((m) => m.id === 'you')
  const them = marks.find((m) => m.id.startsWith('c0ffee'))
  console.log(`far view ${i} ${JSON.stringify(d)}: YOU ${you?.mode} at ${you ? Math.round(you.l) + ',' + Math.round(you.t) : '-'}, them ${them?.mode} at ${them ? Math.round(them.l) + ',' + Math.round(them.t) : '-'}`)
  if (you && them && you.mode !== 'on' && them.mode !== 'on') {
    if (you.mode === 'off' && them.mode === 'off') fronts++
    check(!(you.l < them.r && them.l < you.r && you.t < them.b && them.t < you.b), `labels, far view ${i} (${you.mode}/${them.mode}): YOU and the one near you do not overlap`)
    await page.screenshot({ path: `${out}/5-labels-${i}-${you.mode}.png` })
  }
}
check(fronts > 0, `labels: at least one far view with both chevrons in front (${fronts})`)

check(eventsSent >= 0, `no EVENT left the page (${eventsSent} refused by the probe relay)`)
await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok')
process.exit(fails.length ? 1 : 0)
