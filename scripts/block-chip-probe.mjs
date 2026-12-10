/**
 * block-chip-probe.mjs: a tap on a hyperjump block in the Cyber City at block 500,000, in a real browser (owner items
 * 54 and 54b, 2026-12-10: "when you tap a block, it should enable the hyperspace chip while it is selected", "when i
 * tap on a block, the view suddenly changes to 2^34. it shouldnt do that").
 *
 * At each size: the city's /C/ link in VIEW, the hyperspace line synced, a block's cube on screen tapped (a finger or
 * the mouse, as the size has it). Checked (MODE=after, the default):
 *   - the zoom is the one it was before the tap;
 *   - the block is selected (hyperspace's viewed block) and the HYPERSPACE chip shows at the stack's foot, enabled,
 *     under every other chip, and no other chip in the stack moved;
 *   - its tap opens the scrubber on that block; closing it brings the chip back;
 *   - a tap on open scene deselects the block and the chip goes, every other chip where it was.
 * MODE=before only records and photographs (a build without the chip).
 *
 * Never publishes: LOCAL mode, and every EVENT the page sends over any socket is answered here with OK false and never
 * reaches a relay. REQ, AUTH and CLOSE pass (the city and the line are read from the relays).
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/block-chip-probe.mjs http://localhost:53xx/ <out dir>
 * Env: MODE=before|after, TAG=<word> for the shot names (default MODE), SIZES=390x844t,1440x900, ZOOM=<the zoom
 * the tap is made at, default 3>.
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5374/', OUT = 'block-chip'] = process.argv.slice(2)
const MODE = process.env.MODE ?? 'after'
const TAG = process.env.TAG ?? MODE
const ZOOM = Number(process.env.ZOOM ?? 3)
const CITY_COORD = '31951c69428a95a46b517ffb0de12fec1bd0b2392aec07b64573e03ded31621f'
const SIZES = [
  { name: '390x844t', viewport: { width: 390, height: 844 }, touch: true },
  { name: '1024x768t', viewport: { width: 1024, height: 768 }, touch: true },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (MODE === 'before') { console.log(`info ${what}`); return } if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

const settle = (page, ms = 600) => page.waitForTimeout(ms)

/** The stack's chips a finger can see, other than the block's chip. */
const stack = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) } }
  return [...document.querySelectorAll('.instruments button, .instruments .hudnotice, .compassdock, .terraindock button')]
    // NEARBY comes and goes with what is near the view, in the status row's reserved space (RECALL goes home): not a move.
    .filter((el) => !el.closest('.hudpanel') && !el.closest('.blockchip-line') && !el.matches('.statchip--nearby'))
    .filter((el) => { const b = el.getBoundingClientRect(); return getComputedStyle(el).visibility === 'visible' && b.width > 0 && b.height > 0 })
    // Keyed by what the control is (its class, in order), not its words: a count that ticks (NEARBY) is not a move.
    .map((el, i, all) => { const cls = String(el.className).replace(/\bis-\S+/g, '').trim(); return { key: `${cls}#${all.slice(0, i).filter((o) => String(o.className).replace(/\bis-\S+/g, '').trim() === cls).length}`, box: r(el) } })
})
/** Every control there before is where it was. */
const sameStack = (a, b) => a.every((c) => b.some((d) => d.key === c.key && Math.abs(c.box.x - d.box.x) < 1 && Math.abs(c.box.y - d.box.y) < 1))
const lost = (a, b) => a.filter((c) => !b.some((d) => d.key === c.key && Math.abs(c.box.x - d.box.x) < 1 && Math.abs(c.box.y - d.box.y) < 1))
/** What changed between two looks at the stack: moved or gone (-), and new or moved to (+). */
const moved = (a, b) => [...lost(a, b).map((c) => `-${c.key}@${c.box.x},${c.box.y}`), ...lost(b, a).map((c) => `+${c.key}@${c.box.x},${c.box.y}`)]

const blockChip = (page) => page.evaluate(() => {
  const el = document.querySelector('.blockchip-line .linescrub__chip')
  if (!el) return null
  const b = el.getBoundingClientRect()
  return { text: el.textContent, disabled: el.disabled, box: { x: b.left, y: b.top, w: b.width, h: b.height } }
})

const hyper = (page) => page.evaluate(() => {
  const h = window.__hyper.store.getState()
  const s = window.__store.getState()
  return { scaleExp: s.scaleExp, viewedStop: h.viewedStop, viewOwned: h.viewOwned, scrubHeight: h.scrubHeight, ready: h.sync.status === 'ready', focus: s.focus?.label ?? null }
})

/** The block cubes in the scene with their place on screen, nearest the middle first. */
const cubes = (page) => page.evaluate(async () => {
  window.__probeNearest = (await import('/src/store/useStopMarks.ts')).useStopMarks.getState().nearest
  const out = []
  const cam = window.__camera
  window.__scene.traverse((o) => {
    // A fleet cube (its block in userData), or the nearest port's own dot (StopField portNearDot, one point that
    // takes the tap for the NEAREST cube drawn over it).
    const fleet = o.isMesh && typeof o.userData?.height === 'number'
    const nearDot = o.isPoints && typeof o.__r3f?.handlers?.onClick === 'function' && o.geometry?.attributes?.position?.count === 1
    if (!fleet && !nearDot) return
    const v = (nearDot ? o.localToWorld(o.position.clone().fromBufferAttribute(o.geometry.attributes.position, 0)) : o.getWorldPosition(o.position.clone())).project(cam)
    if (v.z < -1 || v.z > 1) return
    const x = (v.x + 1) / 2 * innerWidth
    const y = (1 - v.y) / 2 * innerHeight
    if (x < 30 || x > innerWidth - 30 || y < 160 || y > innerHeight - 260) return
    out.push({ height: fleet ? o.userData.height : window.__probeNearest ?? null, x: Math.round(x), y: Math.round(y) })
  })
  return out.sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2))
})

async function tap(page, size, x, y) {
  if (size.touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await settle(page, 1200)
}

async function run(size) {
  console.log(`--- ${size.name}`)
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch && size.viewport.width < 600, hasTouch: size.touch, serviceWorkers: 'block' })
  await ctx.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((msg) => {
      try { const m = JSON.parse(String(msg)); if (Array.isArray(m) && m[0] === 'EVENT') { ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])); return } } catch { /* pass */ }
      server.send(msg)
    })
    server.onMessage((msg) => ws.send(msg))
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(`${BASE.replace(/\/$/, '')}/C/${CITY_COORD}?mode=view`, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__hyper && !!window.__scene, null, { timeout: 120_000 })
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  await page.waitForFunction(() => window.__hyper?.store?.getState().sync.status === 'ready' && !!window.__scene, null, { timeout: 240_000, polling: 1000 })
  await settle(page, 15_000)
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast')); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }
  // The link's card about the block closed (the owner's scene has none).
  await page.evaluate(() => { const b = document.querySelector('.hyperbar--toast'); if (b) b.click() })
  // First a real tap on the block's cube, at 2^20, where the city's pieces are too small on screen to take the tap
  // (in the city itself the block stands inside the pieces' tap boxes from most angles); then the owner's scene, in
  // the city at ZOOM, selected through the scene tap's own handler (selectStopInScene) for the photographs.
  await phase(page, size, 20, 'tap')
  await phase(page, size, ZOOM, 'scene')
  await ctx.close()
}

/**
 * A free view (no block selected), its cursor a few cells beyond block 500,000 from the camera and a little to the
 * side, at `zoom`; then the block selected (`how`: a real tap on its cube, or the scene tap's handler), checked and
 * photographed; then the chip's tap, closing the scrubber, and a tap on open scene.
 */
async function phase(page, size, zoom, how) {
  const name = `${size.name}-2^${zoom}`
  await page.evaluate(async (zoom) => {
    const hp = await import('/src/hud/HyperspacePanel.tsx')
    const s = window.__store.getState()
    const block = hp.stopPosition(window.__hyper.getStopByHeight(500000))
    const { out, right } = s.axes()
    const cell = 1n << BigInt(zoom)
    const at = { ...block }
    at[out.axis] -= BigInt(out.dir) * 4n * cell
    at[right.axis] -= BigInt(right.dir) * 2n * cell
    s.focusOn(at, s.anchorPlane, '', zoom, true, false, { view: true })
  }, zoom)
  await settle(page, 5000)
  const found = await cubes(page)
  console.log(`${name}: cubes on screen ${JSON.stringify(found.slice(0, 3))}`)
  if (how === 'tap' && found.length === 0) { check(false, `${name}: a block cube on screen`); await page.screenshot({ path: `${OUT}/${TAG}-${name}-nocube.png` }); return }
  const target = how === 'tap' ? found[0] : { height: 500000 }
  const before = await hyper(page)
  check(before.viewedStop === null, `${name}: no block selected before (${before.viewedStop})`)
  const stackBefore = await stack(page)
  if (MODE !== 'before') check(!(await blockChip(page)), `${name}: no HYPERSPACE chip while no block is selected`)
  await page.screenshot({ path: `${OUT}/${TAG}-${name}-1-before.png` })
  if (how === 'tap') await tap(page, size, target.x, target.y)
  else { await page.evaluate(async () => (await import('/src/hud/HyperspacePanel.tsx')).selectStopInScene(500000)); await settle(page, 1500) }
  const after = await hyper(page)
  const stackAfter = await stack(page)
  await page.screenshot({ path: `${OUT}/${TAG}-${name}-2-block-selected.png` })
  console.log(`${name}: ${how}: zoom 2^${before.scaleExp} -> 2^${after.scaleExp}; viewed ${after.viewedStop}; focus ${after.focus}`)
  check(after.viewedStop === target.height, `${name}: the ${how} selected block ${target.height} (${after.viewedStop})`)
  check(after.scaleExp === before.scaleExp, `${name}: the zoom stayed 2^${before.scaleExp} (${after.scaleExp})`)
  if (MODE === 'before') return
  const c = await blockChip(page)
  check(!!c, `${name}: the HYPERSPACE chip shows`)
  if (c) {
    check(c.text === `HYPERSPACE · BLOCK ${target.height}` && !c.disabled, `${name}: it names the block and is enabled (${c.text}, disabled ${c.disabled})`)
    const instr = stackAfter.filter((o) => o.box.y < size.viewport.height / 2 && o.box.x < size.viewport.width / 2)
    const lowest = Math.max(...instr.map((o) => o.box.y + o.box.h))
    check(c.box.y >= lowest - 1, `${name}: the stack's last line (top ${Math.round(c.box.y)}, lowest chip ${lowest})`)
  }
  check(sameStack(stackBefore, stackAfter), `${name}: no other chip moved (${moved(stackBefore, stackAfter).join(' | ')})`)
  // Its tap opens the scrubber on the block; the scrubber's chip closes it again.
  if (c) {
    await tap(page, size, c.box.x + c.box.w / 2, c.box.y + c.box.h / 2)
    const open = await hyper(page)
    check(open.scrubHeight === target.height, `${name}: its tap opens the scrubber on block ${target.height} (${open.scrubHeight})`)
    check(open.scaleExp === before.scaleExp, `${name}: opening keeps the zoom (${open.scaleExp})`)
    await page.screenshot({ path: `${OUT}/${TAG}-${name}-3-scrubber-open.png` })
    const top = await page.evaluate(() => { const el = document.querySelector('.linescrub > .linescrub__chip'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
    if (top) await tap(page, size, top.x, top.y)
    const shut = await hyper(page)
    check(shut.scrubHeight === null && !!(await blockChip(page)), `${name}: closing the scrubber brings the chip back`)
    check(sameStack(stackAfter, await stack(page)), `${name}: and every chip is where it was (${moved(stackAfter, await stack(page)).join(' | ')})`)
  }
  // Deselected: with a finger, a tap on open scene low on the screen, away from the block (VIEW's tap puts the cursor
  // there); with the mouse, whose click in VIEW moves no cursor, RECALL. The chip goes, nothing moves.
  if (size.touch) await tap(page, size, Math.round(size.viewport.width * 0.5), Math.round(size.viewport.height * 0.7))
  else {
    const recall = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /RECALL/.test(el.textContent ?? '') && el.getBoundingClientRect().width > 0); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    if (recall) await tap(page, size, recall.x, recall.y)
  }
  const off = await hyper(page)
  await page.screenshot({ path: `${OUT}/${TAG}-${name}-4-deselected.png` })
  check(!(await blockChip(page)), `${name}: ${size.touch ? 'a tap elsewhere' : 'RECALL'} deselects the block and the chip goes (focus ${off.focus}, viewed ${off.viewedStop})`)
  check(sameStack(stackBefore, await stack(page)), `${name}: every chip back where it was (${moved(stackBefore, await stack(page)).join(' | ')})`)
}

for (const size of SIZES) {
  try { await run(size) } catch (e) { check(false, `${size.name}: ran (${String(e).slice(0, 200)})`) }
}
await browser.close()
console.log(fails.length ? `${fails.length} FAILED` : 'all ok')
process.exit(fails.length ? 1 : 0)
