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
 *   - a tap on open scene deselects the block and the chip goes, every other chip where it was;
 *   - all of it at 2^20 and in the owner's scene in the city at ZOOM, where the block stands inside the plaza's and the
 *     haze's tap boxes and must still take the tap (TapTarget stopTakesTap), and a tap on the city beside the block
 *     still opens the piece it lands on.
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

/** The city's /C/ link opened in LOCAL mode, synced, its first-run cards and the block's card closed. */
async function open(page) {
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
  await open(page)
  // A real tap on the block at 2^20, where the city is a speck, and in the owner's scene in the city at ZOOM, where the
  // block stands inside the plaza's and the haze's tap boxes (TapTarget stopTakesTap); then a tap on the city beside
  // the block still opens the piece there.
  await phase(page, size, 20, 'tap')
  // RECALL took the mouse's view home, where the city is not drawn: back to the link for the city's taps.
  if (!size.touch) await open(page)
  const pose = await clearPose(page, size, ZOOM)
  await phase(page, size, ZOOM, 'tap', pose ?? undefined)
  // RECALL again (the phase's deselect, with the mouse): back to the link.
  if (!size.touch) await open(page)
  await pieceBeside(page, size, ZOOM)
  if (MODE !== 'before') await avatarAtStation(page, size, ZOOM, pose ?? undefined)
  await ctx.close()
}

/** A free view (no block selected, no shard offered) at `zoom`, its cursor `pose` = [cells beyond block 500,000 from the
 * camera, cells to its left]. */
async function freeView(page, zoom, pose = [4, 2]) {
  await page.evaluate(() => { const o = window.__shardOffer; if (o) o.setState({ offer: null }) })
  await page.evaluate(async ([zoom, beyond, side]) => {
    const hp = await import('/src/hud/HyperspacePanel.tsx')
    const s = window.__store.getState()
    const block = hp.stopPosition(window.__hyper.getStopByHeight(500000))
    const { out, right } = s.axes()
    const cell = 1n << BigInt(zoom)
    const at = { ...block }
    at[out.axis] -= BigInt(out.dir) * BigInt(beyond) * cell
    at[right.axis] -= BigInt(right.dir) * BigInt(side) * cell
    s.focusOn(at, s.anchorPlane, '', zoom, true, false, { view: true })
  }, [zoom, ...pose])
  await settle(page, 5000)
}

/**
 * A free view (no block selected), its cursor a few cells beyond block 500,000 from the camera and a little to the
 * side, at `zoom`; then the block selected (`how`: a real tap on its cube, or the scene tap's handler), checked and
 * photographed; then the chip's tap, closing the scrubber, and a tap on open scene.
 */
async function phase(page, size, zoom, how, pose) {
  const name = `${size.name}-2^${zoom}`
  await freeView(page, zoom, pose)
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

/** Where the camera stands, relative to block 500,000, for the city's taps: [cells beyond the block, cells to its left]. */
const POSES = [[4, 2], [4, -2], [1, 2], [1, -2], [0, 2], [0, -2], [-2, 2], [-2, -2]]

/**
 * The first pose in the city with no piece clearly in front of the block (a wall or a tower between the camera and
 * it), the owner's kind of view: tapped there, the block is selected. Every pose's outcome is printed, so a run on a
 * build without stopTakesTap shows what the same taps did there (a piece opened).
 */
async function clearPose(page, size, zoom) {
  let first = null
  for (const pose of POSES) {
    await freeView(page, zoom, pose)
    const [block] = await cubes(page)
    if (!block) { console.log(`${size.name}-2^${zoom} pose ${pose}: no block on screen`); continue }
    await tap(page, size, block.x, block.y)
    const h = await hyper(page)
    const offer = await page.evaluate(() => document.querySelector('.statchip--offer')?.textContent ?? null)
    console.log(`${size.name}-2^${zoom} pose ${pose}: block at ${block.x},${block.y}: ${h.viewedStop === 500000 ? 'block selected' : offer ? `piece opened (${offer})` : 'nothing'}`)
    if (h.viewedStop === 500000 && first === null) first = pose
    if (first !== null && MODE !== 'before') break
  }
  if (MODE !== 'before') check(first !== null, `${size.name}-2^${zoom}: a real tap on the block in the city selects it (pose ${first})`)
  return first
}

/** A tap on the city beside the block, not on it, still opens the piece it lands on (the OPEN chip), and selects no block. */
async function pieceBeside(page, size, zoom) {
  const name = `${size.name}-2^${zoom}`
  await freeView(page, zoom)
  const [block] = await cubes(page)
  if (!block) { check(false, `${name}: the block on screen for the piece check`); return }
  for (const [dx, dy] of [[-70, -40], [70, -40], [-110, -90], [110, -90], [0, -120]]) {
    await freeView(page, zoom)
    await tap(page, size, block.x + dx, block.y + dy)
    const offer = await page.evaluate(() => document.querySelector('.statchip--offer')?.textContent ?? null)
    const h = await hyper(page)
    if (offer) {
      await page.screenshot({ path: `${OUT}/${TAG}-${name}-5-piece-beside.png` })
      check(h.viewedStop === null, `${name}: a tap on the city beside the block opens the piece there (${offer} at ${dx},${dy}) and selects no block (${h.viewedStop})`)
      return
    }
  }
  check(false, `${name}: a tap on the city beside the block opened a piece`)
}

/**
 * Another player standing at the station (players arrive at the block's coordinate), staged on this page only (the
 * presence store; nothing is sent): a tap on the block where they stand never selects the block past them, and goes
 * as on v2 (their card, or the piece they stand in). Only a city piece leaves a block the tap (TapTarget yieldsToStops).
 */
async function avatarAtStation(page, size, zoom, pose) {
  const name = `${size.name}-2^${zoom}`
  await freeView(page, zoom, pose)
  // The tap targets on the page before they arrive: theirs is the one that comes.
  const targets = () => page.evaluate(() => { const out = []; window.__scene.traverse((o) => { if (o.userData?.tapJudge) out.push(o.uuid) }); return out })
  const before = new Set(await targets())
  const pk = await page.evaluate(async () => {
    const hp = await import('/src/hud/HyperspacePanel.tsx')
    const s = window.__store.getState()
    const at = hp.stopPosition(window.__hyper.getStopByHeight(500000))
    const pk = 'ab'.repeat(32)
    const now = Math.floor(Date.now() / 1000)
    const p = window.__presence
    p.setState({ people: { ...p.getState().people, [pk]: { pubkey: pk, position: at, plane: s.anchorPlane, lastActive: now, type: 'move', checkedAt: now, actionId: 'probe' } } })
    return pk
  })
  await settle(page, 4000)
  const fresh = (await targets()).filter((u) => !before.has(u))
  const [block] = await cubes(page)
  // Where their avatar's tap box is on screen, and whether the block's tap target is under it.
  const spot = await page.evaluate(async ([uuid, bx, by]) => {
    const T = await import('/node_modules/.vite/deps/three.js')
    const o = window.__scene.getObjectByProperty('uuid', uuid)
    if (!o) return null
    const box = new T.Box3().setFromObject(o)
    const c = box.getCenter(new T.Vector3()).project(window.__camera)
    const x = (c.x + 1) / 2 * innerWidth
    const y = (1 - c.y) / 2 * innerHeight
    const lo = box.min.clone().project(window.__camera)
    const hi = box.max.clone().project(window.__camera)
    const px = Math.abs(hi.x - lo.x) / 2 * innerWidth
    return { x, y, px, blockInside: bx !== undefined && Math.hypot(bx - x, by - y) < px / 2 }
  }, [fresh[0], block?.x, block?.y])
  console.log(`${name}: avatar at the station: ${fresh.length} new tap target(s), box ${spot ? `${Math.round(spot.x)},${Math.round(spot.y)} ~${Math.round(spot.px)}px` : 'none'}, block ${block ? `${block.x},${block.y}` : 'off screen'}`)
  if (!spot) { check(false, `${name}: their avatar drawn at the station`); return }
  // On the block where it is under them; else on them.
  const at = block && spot.blockInside ? block : spot
  await tap(page, size, at.x, at.y)
  const card = await page.evaluate(async () => (await import('/src/store/usePersonCard.ts')).usePersonCard.getState().pubkey)
  const h = await hyper(page)
  await page.screenshot({ path: `${OUT}/${TAG}-${name}-6-avatar-at-station.png` })
  const offer = await page.evaluate(() => document.querySelector('.statchip--offer')?.textContent ?? null)
  // As on v2: their card, or the city piece they stand in (which on v2 kept the tap from them as from the block).
  check(h.viewedStop === null && (card === pk || offer !== null), `${name}: a tap on another player standing at the station (${at === block ? 'on the block under them' : 'on them'}) selects no block (${h.viewedStop}) and goes as on v2 (${card === pk ? 'their card' : offer ?? 'nothing'})`)
  await page.evaluate(async (pk) => {
    ;(await import('/src/store/usePersonCard.ts')).usePersonCard.getState().close()
    const p = window.__presence
    const people = { ...p.getState().people }
    delete people[pk]
    p.setState({ people })
  }, pk)
}

for (const size of SIZES) {
  try { await run(size) } catch (e) { check(false, `${size.name}: ran (${String(e).slice(0, 200)})`) }
}
await browser.close()
console.log(fails.length ? `${fails.length} FAILED` : 'all ok')
process.exit(fails.length ? 1 : 0)
