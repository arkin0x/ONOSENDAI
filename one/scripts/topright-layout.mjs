/**
 * topright-layout.mjs: the top right column under the compass (owner, 2026-12-05: "this target button has weird edges
 * and no explanation. unacceptable. i-space is not vertically centered as it should be").
 *
 * At 360x800, 412x915 and 840x1000 on touch, and 1280x800 and 1920x1080 with a mouse, in MAIN and in VIEW after a pan:
 *   - the plates in the column (the plane chip, RECENTER) share the compass's width and its left and right edges, and
 *     meet neither the compass nor each other;
 *   - every plate's words, as one block, sit in its middle within 1px, top to bottom and side to side, and no part of a
 *     plate is under the compass;
 *   - no element in the column has a border that is not solid (the house chamfer draws the line, never a border), and
 *     nothing on screen has a browser's own bevel (outset, inset, groove, ridge);
 *   - RECENTER shows its word, and with a mouse its key (0) printed under it; on touch, no key;
 *   - RECENTER coming and going after a pan moves nothing else in the column.
 * Nothing reaches a relay: every socket is answered here, and no EVENT goes out. With SHOTS=<dir>, a screenshot of the
 * top right corner at each size and mode is saved there (TAG=<word> names them, default "after").
 *
 * Usage: start the dev server (npx vite --port 5437), then
 *   node scripts/topright-layout.mjs [http://localhost:5437/]
 * Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5437/'
const SHOTS = process.env.SHOTS
const TAG = process.env.TAG ?? 'after'
const ONLY = process.env.ONLY
const SIZES = [
  { name: '360x800', w: 360, h: 800, touch: true },
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '840x1000', w: 840, h: 1000, touch: true },
  { name: '1280x800', w: 1280, h: 800, touch: false },
  { name: '1920x1080', w: 1920, h: 1080, touch: false },
].filter((s) => !ONLY || ONLY.split(',').includes(s.name))

/** Boxes, the words' block inside each plate, and any border that is not solid, read in the page. */
function measure() {
  const box = (e) => {
    if (!e || getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).display === 'none') return null
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
  }
  /**
   * The union of the ink of every rendered text run and svg in el (a plate's content as one block, as the eye sees it).
   * A text run's box is its font's ascent and descent, which sits capitals high in it; its ink is measured instead: the
   * baseline is the run's top plus the font's ascent, and the glyphs reach the canvas's actual ascent above it and
   * actual descent below it.
   */
  const cv = document.createElement('canvas').getContext('2d')
  const ink = (el) => {
    const rs = []
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let n = walk.currentNode; n; n = walk.nextNode()) {
      if (n.nodeType === 3) {
        const text = n.textContent.trim()
        if (!text) continue
        const p = n.parentElement
        const cs = getComputedStyle(p)
        if (cs.display === 'none' || cs.visibility === 'hidden') continue
        cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
        const m = cv.measureText(text)
        const range = document.createRange(); range.selectNodeContents(n)
        for (const r of range.getClientRects()) {
          if (r.width <= 0) continue
          const base = r.top + m.fontBoundingBoxAscent * (r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent))
          rs.push({ left: r.left, right: r.right, top: base - m.actualBoundingBoxAscent, bottom: base + m.actualBoundingBoxDescent })
        }
      } else if (n.tagName === 'svg') {
        const r = n.getBoundingClientRect(); if (r.width > 0) rs.push(r)
      }
    }
    if (!rs.length) return null
    return { l: Math.min(...rs.map((r) => r.left)), t: Math.min(...rs.map((r) => r.top)), r: Math.max(...rs.map((r) => r.right)), b: Math.max(...rs.map((r) => r.bottom)) }
  }
  const plates = {}
  for (const [k, sel] of [['chip', '.planechip'], ['recentre', '.recentre']]) {
    const e = document.querySelector(sel)
    const b = box(e)
    if (!b) { plates[k] = null; continue }
    const words = [...e.querySelectorAll('*')].filter((x) => x.children.length === 0 && x.tagName !== 'svg' && x.closest('svg') === null).map((x) => ({ text: x.textContent.trim(), shown: getComputedStyle(x).display !== 'none' && getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().width > 0, cls: x.className }))
    plates[k] = { box: b, ink: ink(e), text: e.innerText.replace(/\s+/g, ' ').trim(), words }
  }
  const borders = []
  for (const sel of ['.compassdock', '.compassdock *', '.recentre', '.recentre *', '.planeletter']) {
    for (const e of document.querySelectorAll(sel)) {
      const cs = getComputedStyle(e)
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const st = cs[`border${side}Style`]; const w = parseFloat(cs[`border${side}Width`])
        if (st !== 'none' && st !== 'solid' && w > 0) borders.push(`${e.className || e.tagName} ${side.toLowerCase()} ${st} ${w}px`)
      }
      const os = cs.outlineStyle
      if (os !== 'none' && os !== 'solid' && os !== 'auto' && parseFloat(cs.outlineWidth) > 0) borders.push(`${e.className || e.tagName} outline ${os}`)
    }
  }
  // Anywhere on screen: a browser's own bevel (a button's outset border, an inset field) on anything shown.
  const elsewhere = []
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e)
    if (cs.visibility === 'hidden' || cs.display === 'none') continue
    const r = e.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const st = cs[`border${side}Style`]
      if (['outset', 'inset', 'groove', 'ridge'].includes(st) && parseFloat(cs[`border${side}Width`]) > 0) { elsewhere.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ').join('.')} ${st}`); break }
    }
  }
  return { elsewhere, compass: box(document.querySelector('.compass-3d')), letter: box(document.querySelector('.planeletter')), plates, borders, mode: document.querySelector('.terrainview') ? 'terrain' : 'other' }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (m) => { bad++; console.log(`FAIL ${m}`) }
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch
    ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
    : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 2 })
  // Block the network: only this machine's dev server answers; every relay socket is answered here, EVENTs never leave.
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  // A finger's screen as a phone reports it (hover: none, pointer: coarse): Chromium's mobile emulation alone keeps a mouse's.
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForSelector('.compass-3d', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(5000)
  // Into MAIN (TERRAIN) if the app is not there yet.
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); if (pm.currentPadMode() !== 'terrain') pm.enterTerrainMode() })
  await page.waitForTimeout(3000)
  const shoot = async (what) => {
    if (!SHOTS) return
    // Around the compass, wherever the HUD's panels have put it.
    const c = await page.evaluate(() => { const r = document.querySelector('.compass-3d')?.getBoundingClientRect(); return r ? { l: r.left, r: r.right } : null })
    const right = Math.min(size.w, (c?.r ?? size.w) + 40)
    const x = Math.max(0, right - 260); const clip = { x, y: 0, width: right - x, height: Math.min(size.h, 300) }
    await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-${size.touch ? 'touch' : 'mouse'}-${what}.png`, clip, timeout: 180000 })
  }
  const check = (label, r, { panned }) => {
    if (r.borders.length) fail(`${label}: borders not solid: ${r.borders.join('; ')}`)
    if (r.elsewhere.length) fail(`${label}: a browser bevel on screen: ${r.elsewhere.join('; ')}`)
    const plates = Object.entries(r.plates).filter(([, p]) => p)
    if (panned && !r.plates.recentre) fail(`${label}: no RECENTER after a pan`)
    for (const [k, p] of plates) {
      if (r.compass) {
        if (!near(p.box.l, r.compass.l) || !near(p.box.r, r.compass.r)) fail(`${label}: ${k} edges ${p.box.l.toFixed(1)}..${p.box.r.toFixed(1)}, compass ${r.compass.l.toFixed(1)}..${r.compass.r.toFixed(1)}`)
        if (p.box.t < r.compass.b - 0.5) fail(`${label}: ${k} top ${p.box.t.toFixed(1)} is under the compass (its foot ${r.compass.b.toFixed(1)})`)
      }
      if (!p.ink) { fail(`${label}: ${k} shows no words`); continue }
      const dy = (p.ink.t + p.ink.b) / 2 - (p.box.t + p.box.b) / 2
      const dx = (p.ink.l + p.ink.r) / 2 - (p.box.l + p.box.r) / 2
      if (Math.abs(dy) > 1) fail(`${label}: ${k} words ${dy.toFixed(1)}px off the middle top to bottom`)
      if (Math.abs(dx) > 1) fail(`${label}: ${k} words ${dx.toFixed(1)}px off the middle side to side`)
      console.log(`${label}: ${k} "${p.text}" box ${p.box.l.toFixed(1)},${p.box.t.toFixed(1)} ${(p.box.r - p.box.l).toFixed(1)}x${(p.box.b - p.box.t).toFixed(1)}; words off middle ${dx.toFixed(1)}, ${dy.toFixed(1)}`)
    }
    if (r.plates.chip && r.plates.recentre && r.plates.recentre.box.t < r.plates.chip.box.b) fail(`${label}: RECENTER meets the plane chip`)
    if (r.plates.recentre) {
      const words = r.plates.recentre.words.filter((w) => w.shown).map((w) => w.text)
      if (!words.some((w) => /^[A-Z][A-Z ]{3,}$/.test(w))) fail(`${label}: RECENTER has no visible word (${JSON.stringify(words)})`)
      const key = words.includes('0')
      if (!size.touch && !key) fail(`${label}: no key hint (0) with a mouse`)
      if (size.touch && key) fail(`${label}: a key hint on touch`)
    }
    if (r.plates.chip && !size.touch && !r.plates.chip.words.some((w) => w.shown && w.text === 'P')) fail(`${label}: plane chip has no key hint (P) with a mouse`)
  }

  // MAIN.
  let r = await page.evaluate(`(${measure.toString()})()`)
  check(`${size.name} MAIN`, r, { panned: false })
  console.log(`${size.name} MAIN: compass ${JSON.stringify(r.compass)} letter ${JSON.stringify(r.letter)} mode ${r.mode}`)
  await shoot('main')

  // VIEW, opened from MAIN.
  await page.evaluate(async () => { const v = await import('/src/store/viewToggle.ts'); v.pressView() })
  await page.waitForTimeout(3000)
  const before = await page.evaluate(`(${measure.toString()})()`)
  check(`${size.name} VIEW`, before, { panned: false })
  await shoot('view')
  // A pan: two fingers on touch, a right drag with a mouse.
  if (size.touch) {
    await page.evaluate(async () => {
      const { panGesture } = await import('/src/scene/ViewFly.ts')
      panGesture.down(91, 100, 300, 0); panGesture.down(92, 260, 300, 600)
      for (let i = 1; i <= 10; i++) { panGesture.move(91, 100 + i * 8, 300); panGesture.move(92, 260 + i * 8, 300) }
      await new Promise((res) => setTimeout(res, 300))
      panGesture.up(91); panGesture.up(92)
    })
  } else {
    await page.mouse.move(size.w / 2, size.h / 2)
    await page.mouse.down({ button: 'right' })
    for (let i = 1; i <= 10; i++) await page.mouse.move(size.w / 2 + i * 12, size.h / 2)
    await page.mouse.up({ button: 'right' })
  }
  await page.waitForTimeout(800)
  r = await page.evaluate(`(${measure.toString()})()`)
  check(`${size.name} VIEW panned`, r, { panned: true })
  // Nothing else moved when RECENTER came.
  for (const k of ['compass']) if (before[k] && r[k] && (!near(before[k].t, r[k].t, 0.5) || !near(before[k].l, r[k].l, 0.5))) fail(`${size.name}: ${k} moved when RECENTER came`)
  if (before.plates.chip && r.plates.chip && (!near(before.plates.chip.box.t, r.plates.chip.box.t, 0.5) || !near(before.plates.chip.box.l, r.plates.chip.box.l, 0.5))) fail(`${size.name}: the plane chip moved when RECENTER came`)
  await shoot('view-panned')
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all good')
process.exit(bad ? 1 : 0)
