/**
 * xorbits-probe.mjs: the XOR BITS chip beside its siblings, and its values in VIEW (owner item 66, 2026-12-11: "the XOR
 * BITS chip: isn't the same size as the other ones. moving the cursor in VIEW does not change the XOR BITS values").
 *
 * At 390x844 on touch and 1440x900 with a mouse, in VIEW, with XOR BITS turned on:
 *   - the chip's plate and the status row's chips (CHAIN, the count chips) are measured: height, font size, padding,
 *     chamfer; the plate must match the row's chips;
 *   - in VIEW, the readout is opened and the cursor moved two cells along one axis: the trg and xor rows must change.
 * Nothing reaches a relay: every socket is answered here, and no EVENT goes out. With SHOTS=<dir>, the chip row and the
 * opened readout at each cursor cell are saved there (TAG=<word> names them, default "after").
 *
 * Usage: start the dev server (npx vite --port 5384), then
 *   node scripts/xorbits-probe.mjs [http://localhost:5384/]
 * Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5384/'
const SHOTS = process.env.SHOTS
const TAG = process.env.TAG ?? 'after'
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]

/** The plate and the row's chips, as drawn. */
function measure() {
  const one = (e) => {
    if (!e) return null
    const cs = getComputedStyle(e)
    if (cs.display === 'none' || cs.visibility === 'hidden') return null
    const r = e.getBoundingClientRect()
    return { cls: String(e.className).split(' ')[0], text: e.innerText.replace(/\s+/g, ' ').trim(), t: +r.top.toFixed(1), l: +r.left.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), font: cs.fontSize, pad: `${cs.paddingTop} ${cs.paddingRight}`, chamfer: cs.getPropertyValue('--chamfer').trim(), letter: cs.letterSpacing }
  }
  const row = [...document.querySelectorAll('.statusrow > *, .statusrow .statchip')].map(one).filter((x) => x && x.h > 0 && /explorer__toggle|statchip$|statchip /.test(x.cls + ' '))
  return { plate: one(document.querySelector('.bits__plate')), toggle: one(document.querySelector('.bits__toggle')), notice: one(document.querySelector('.hudnotice')), row }
}

/** The opened readout's trg and xor rows, per axis. */
function readGrid() {
  const g = document.querySelector('.bits__grid')
  if (!g) return null
  return [...g.querySelectorAll('.bits__col')].map((c) => c.innerText.replace(/[ \t]+/g, ' ').trim())
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (m) => { bad++; console.log(`FAIL ${m}`) }
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch
    ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
    : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 2 })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForSelector('.compass-3d', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(5000)
  // Out of the tutorial if it started, then XOR BITS on (Settings > Interface).
  await page.evaluate(async () => {
    try { const t = await import('/src/tutorial/useTutorial.ts'); t.useTutorial?.getState?.().skip?.() } catch {}
    const h = await import('/src/store/hudSwitches.ts'); h.xorBits.set(true)
  })
  await page.waitForTimeout(1500)
  const shootRow = async (what) => {
    if (!SHOTS) return
    const b = await page.evaluate(() => { const els = [...document.querySelectorAll('.statusrow, .bits')]; const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0); return rs.length ? { b: Math.max(...rs.map((r) => r.bottom)), r: Math.max(...rs.map((r) => r.right)) } : null })
    const clip = { x: 0, y: 0, width: Math.min(size.w, Math.max(320, (b?.r ?? 300) + 24)), height: Math.min(size.h, Math.max(160, (b?.b ?? 200) + 24)) }
    await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-${what}.png`, clip, timeout: 180000 })
  }

  // VIEW: MAIN opens in TERRAIN's first person, where XOR BITS is not drawn (a walk has no pending move; App.tsx).
  for (const mode of ['view']) {
    await page.evaluate(async () => { const v = await import('/src/store/viewToggle.ts'); v.pressView() })
    // VIEW's cursor comes along once the view settles (focus.drive).
    let driving = false
    for (let i = 0; i < 60 && !driving; i++) {
      driving = await page.evaluate(async () => { const { useCyberspace } = await import('/src/store/useCyberspace.ts'); return useCyberspace.getState().focus?.drive === true })
      if (!driving) await page.waitForTimeout(500)
    }
    if (!driving) fail(`${size.name}: VIEW never brought its cursor along`)
    await page.waitForTimeout(1000)
    const r = await page.evaluate(`(${measure.toString()})()`)
    if (!r.plate) { fail(`${size.name} ${mode}: no XOR BITS chip`); continue }
    console.log(`${size.name} ${mode}: XOR BITS plate ${JSON.stringify(r.plate)}`)
    console.log(`${size.name} ${mode}: tap area ${r.toggle.w}x${r.toggle.h}`)
    for (const c of r.row) console.log(`${size.name} ${mode}: row chip ${JSON.stringify(c)}`)
    if (r.notice) console.log(`${size.name} ${mode}: notice chip ${JSON.stringify(r.notice)}`)
    const ref = r.row.find((c) => /explorer__toggle/.test(c.cls)) ?? r.row[0]
    if (ref) {
      if (Math.abs(ref.h - r.plate.h) > 0.5) fail(`${size.name} ${mode}: plate ${r.plate.h}px tall, row chip ${ref.h}px`)
      if (ref.font !== r.plate.font) fail(`${size.name} ${mode}: plate font ${r.plate.font}, row chip ${ref.font}`)
      if (ref.chamfer !== r.plate.chamfer) fail(`${size.name} ${mode}: plate chamfer ${r.plate.chamfer}, row chip ${ref.chamfer}`)
    }
    await shootRow(mode)
  }

  // VIEW: open the readout, then the cursor on two cells off the avatar (2^2 and 2^4 walls at the zoom shown), read the
  // rows each time. Moved through the store's own action for VIEW's cursor (aimView), the one a VIEW tap uses.
  await page.evaluate(() => { const b = document.querySelector('.bits__toggle'); b?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })) })
  await page.waitForTimeout(400)
  const at = []
  for (const [i, k] of [[0, 0x05], [1, 0x13]]) {
    await page.evaluate(async (k) => {
      const { useCyberspace } = await import('/src/store/useCyberspace.ts')
      const s = useCyberspace.getState()
      const p = s.position
      s.aimView({ ...p, x: p.x ^ (BigInt(k) << BigInt(s.scaleExp)) }, s.anchorPlane)
    }, k)
    await page.waitForTimeout(800)
    const g = await page.evaluate(`(${readGrid.toString()})()`)
    const cur = await page.evaluate(async () => { const { useCyberspace } = await import('/src/store/useCyberspace.ts'); const s = useCyberspace.getState(); return { viewing: s.viewing(), focus: s.focus !== null, cursor: `${s.cursor.x},${s.cursor.y},${s.cursor.z}`, avatar: `${s.position.x},${s.position.y},${s.position.z}` } })
    console.log(`${size.name} VIEW cursor ${i}: ${JSON.stringify(cur)}`)
    console.log(`${size.name} VIEW grid ${i}: ${JSON.stringify(g)}`)
    at.push(JSON.stringify(g))
    // The stack's corner with the opened readout (a whole desktop page at 2x is too slow under swiftshader).
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-view-cursor${i + 1}.png`, clip: { x: 0, y: 0, width: Math.min(size.w, 900), height: Math.min(size.h, 760) }, timeout: 180000 })
  }
  if (!at[0] || at[0] === 'null') fail(`${size.name}: the readout did not open in VIEW`)
  else if (at[0] === at[1]) fail(`${size.name}: moving the VIEW cursor did not change the readout`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'ok')
process.exit(bad ? 1 : 0)
