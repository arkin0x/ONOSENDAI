/**
 * history-layout-probe.mjs: MAIN keeps its layout while you step back through your chain (owner, 2026-12-05: "Look
 * how the layout completely changes when I go back on the back arrow of my chain panel to see my history. Everything
 * should stay the same as it was").
 *
 * At each size, in MAIN with the CHAIN chip open: every control outside the top-left stack and the compass (the MOVE
 * stick's place, SMASH, SURVEY, PLACE, JUMP, GRAVITY, the hotbar, MENU, CHAT, the star, BAG, VIEW) is measured at the
 * head, then after a real press of the chip's back one, and must stand in the same box; the old pad (the zoom keys,
 * the globe and cube, the 2^n hub) must never show. Then every way back (RETURN TO LATEST, the go-to-head button,
 * closing the chip) must put MAIN back walking, every box unmoved. In history the compass keeps its plane letter (no
 * plane plate comes up) and LOOK stays as it was. [ with the chip shut steps back with the chip opened, so RETURN TO
 * LATEST is on screen, and the chip shuts again at the head. In history a press of SMASH comes back to the latest and
 * mines nothing, and a tap on the scene mines nothing.
 *
 * Never on the wire: LOCAL before anything (the run aborts otherwise), every origin but localhost refused, and every
 * WebSocket answered by an empty in-process relay that refuses EVENTs. A throwaway key, made here and never kept, signs.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> node scripts/history-layout-probe.mjs http://localhost:5263/ <out dir> [shot prefix]
 * Env: SIZES=a,b to run only some sizes (by name); EXITS=1 also reports what a spectation and a plain look from MAIN
 * show (INFO lines, never checks). Exits 1 when a check fails.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out, prefix = 'shot'] = process.argv.slice(2)
if (!url || !out) { console.log('usage: history-layout-probe.mjs <url> <out dir> [shot prefix]'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })

const SIZES = [
  { name: '412x915t', viewport: { width: 412, height: 915 }, touch: true },
  { name: '360x800t', viewport: { width: 360, height: 800 }, touch: true },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
let eventsSent = 0

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const settle = (page, ms = 500) => page.waitForTimeout(ms).then(() => page.evaluate(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(r))
  await frame(); await frame()
}))

/** The stores, through the dev server's own modules (the same instances the app uses). */
const state = (page) => page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
  const s = window.__store.getState()
  return { terrain: t.active, walking: s.walking, exploreIndex: s.exploreIndex, events: s.events.length, mined: t.tally.mined, placed: t.tally.placed }
})

/** A page of the app in LOCAL with the network refused, on a chain of its own (a spawn and a step or two), in MAIN. */
async function open(size) {
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch, hasTouch: size.touch })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/localhost|127\.0\.0\.1/.test(ws.url())) { ws.connectToServer(); return }
    // An empty relay that takes nothing: EVENTs are refused, never kept or passed on.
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
  await dismissCard(page)
  // MAIN past the tour: the watcher opens it (store/mainOrView.ts). Wait for it, walking.
  for (let i = 0; i < 120; i++) { const st = await state(page); if (st.terrain && st.walking) break; await page.waitForTimeout(250) }
  // Two steps forward with W: the spawn and a hop or two, every one landed, so there is a history to step back into.
  const standing = () => page.evaluate(() => {
    const w = window.__walk.getState(), s = window.__store.getState()
    return { ready: s.events.length >= 2 && w.behind === 0 && w.open === null && w.running === null && !w.falling, events: s.events.length }
  })
  let at = await standing()
  for (let tries = 0; tries < 30 && at.events < 2; tries++) {
    await page.keyboard.down('w'); await page.waitForTimeout(400); await page.keyboard.up('w'); await page.waitForTimeout(1500)
    at = await standing()
  }
  for (let i = 0; i < 720 && !at.ready; i++) { await page.waitForTimeout(250); at = await standing() }
  if (!at.ready) { console.log(`ABORT: the steps never landed: ${JSON.stringify(at)}`); await browser.close(); process.exit(2) }
  // The WHAT CHANGED card can come up a few seconds in: GOT IT whenever it shows, until it has stayed away a while.
  for (let quiet = 0, i = 0; quiet < 16 && i < 90; i++) {
    const up = await page.evaluate(() => [...document.querySelectorAll('button')].some((el) => /GOT IT/.test(el.textContent)))
    if (up) { quiet = 0; await dismissCard(page) } else quiet++
    await page.waitForTimeout(500)
  }
  await settle(page, 800)
  return { ctx, page }
}

/** GOT IT on the WHAT CHANGED card, while it shows. */
async function dismissCard(page) {
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b })
    if (!got) return
    await page.waitForTimeout(500)
  }
}

async function press(page, size, box) {
  const x = box.x + box.w / 2, y = box.y + box.h / 2
  if (size.touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await settle(page)
}

/**
 * Every control a finger or a mouse can see outside the top-left stack, the compass and its plane chip, and the open
 * menu: buttons, the stick's place, the hotbar and the dock, each by a stable name, with its box.
 */
const controls = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) } }
  const seen = (el) => {
    const b = el.getBoundingClientRect()
    if (b.width <= 0 || b.height <= 0) return false
    let op = 1
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n)
      if (cs.display === 'none' || cs.visibility === 'hidden') return false
      op *= Number(cs.opacity)
    }
    return op > 0.05
  }
  const name = (el) => {
    const cls = [...el.classList].find((c) => /__|^terrain-|^walk|^hamburger|^chat|^nudge|^touch/.test(c)) ?? el.className.toString().split(' ')[0]
    return `${el.tagName.toLowerCase()}.${cls}${el.dataset.slot ? `#${el.dataset.slot}` : ''}`
  }
  const els = [...document.querySelectorAll('button, [role="button"], .walkstick-slot, .terrain-hotbar, .terraindock, .walkside, .touchpad, .touchops')]
    .filter((el) => !el.closest('.instruments, .compassdock, .hud, .modal, [aria-modal="true"], .recentre'))
    .filter(seen)
  const counts = {}
  return els.map((el) => {
    const base = name(el)
    counts[base] = (counts[base] ?? 0) + 1
    return { key: `${base}[${counts[base]}]`, box: r(el), text: (el.textContent || '').trim().slice(0, 24) }
  })
})

/** The old pad's parts (the zoom keys, the globe and cube, the 2^n hub) and the lone star, wherever they show. */
const oldPad = (page) => page.evaluate(() => {
  const vis = (el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
  return [...document.querySelectorAll('.touchpad__hub, .touchpad__key--earth, .touchpad__key--cube, .touchpad__key--zoomout, .touchpad__key--zoomin, .hamburger-menu--corner, .stargoal, .starchip')].filter(vis).map((el) => el.className.toString().slice(0, 50))
})

/** The compass's plane (a letter in first person, else the full-width plate) and the LOOK ball, as shown. */
const planeLook = (page) => page.evaluate(() => {
  const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' ? `${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.width)}x${Math.round(b.height)}` : null }
  return { plate: box(document.querySelector('.planechip')), letter: box(document.querySelector('.planeletter')), look: box(document.querySelector('.walklook')), lookDrawn: !!document.querySelector('.walklook') }
})

/** RETURN TO LATEST in the open chip, where it shows. */
const returnButton = (page) => page.evaluate(() => { const b = [...document.querySelectorAll('.explorer__chiprow ~ .explorer__body button')].find((el) => /RETURN TO LATEST/.test(el.textContent)); if (!b) return null; const r = b.getBoundingClientRect(); return r.width > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null })

function compare(tag, a, b) {
  const byKey = new Map(a.map((c) => [c.key, c]))
  const missing = a.filter((c) => !b.some((d) => d.key === c.key)).map((c) => c.key)
  const extra = b.filter((d) => !byKey.has(d.key)).map((d) => d.key)
  const moved = b.filter((d) => byKey.has(d.key)).filter((d) => { const c = byKey.get(d.key).box; return Math.abs(c.x - d.box.x) > 1 || Math.abs(c.y - d.box.y) > 1 || Math.abs(c.w - d.box.w) > 1 || Math.abs(c.h - d.box.h) > 1 }).map((d) => `${d.key} ${JSON.stringify(byKey.get(d.key).box)} -> ${JSON.stringify(d.box)}`)
  check(missing.length === 0, `${tag}: nothing gone (${missing.join(' | ')})`)
  check(extra.length === 0, `${tag}: nothing new (${extra.join(' | ')})`)
  check(moved.length === 0, `${tag}: nothing moved (${moved.join(' | ')})`)
}

const boxOf = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return b.width > 0 ? { x: b.left, y: b.top, w: b.width, h: b.height } : null }, sel)
const SCRUB = (label) => `.explorer__chiprow ~ .explorer__body [aria-label="${label}"]`

async function openChip(page, size) {
  await dismissCard(page)
  if (await boxOf(page, '.explorer__chiprow ~ .explorer__body')) return true
  const chip = await boxOf(page, '.explorer__toggle--compact')
  if (!chip) return false
  await press(page, size, chip)
  return !!(await boxOf(page, '.explorer__chiprow ~ .explorer__body'))
}

async function backOne(page, size) {
  const b = await boxOf(page, SCRUB('Back one action'))
  if (!b) return false
  await press(page, size, b)
  await settle(page, 1200)
  return true
}

for (const size of SIZES) {
  const { ctx, page } = await open(size)
  const tag = size.name
  let st = await state(page)
  check(st.terrain && st.walking, `${tag}: MAIN open and walking at the start (${JSON.stringify(st)})`)
  // The LOOK ball on (the View panel's "Look sphere in WALK"; off by default), so history can be seen to keep it.
  await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.getState().setLayer('walkLookSphere', true) })
  check(await openChip(page, size), `${tag}: the CHAIN chip opened`)
  await settle(page, 800)
  const head = await controls(page)
  const headPlane = await planeLook(page)
  console.log(`${tag}: plane and LOOK at the head: ${JSON.stringify(headPlane)}`)
  check(headPlane.look !== null || !size.touch, `${tag}: LOOK is up at the head (${headPlane.look})`)
  console.log(`${tag}: controls at the head: ${head.map((c) => c.key).join(' ')}`)
  check(head.length >= 8, `${tag}: MAIN's controls measured at the head (${head.length})`)
  await page.screenshot({ path: `${out}/${prefix}-${tag}-1-head.png` })

  // 1. Back one action, a real press of the chip's button.
  check(await backOne(page, size), `${tag}: back one pressed`)
  st = await state(page)
  check(st.exploreIndex !== null, `${tag}: in history (${st.exploreIndex})`)
  check(st.terrain, `${tag}: MAIN stays open in history`)
  await page.screenshot({ path: `${out}/${prefix}-${tag}-2-history.png` })
  compare(`${tag} history`, head, await controls(page))
  const old = await oldPad(page)
  check(old.length === 0, `${tag} history: no old pad, corner MENU or lone star (${old.join(' | ')})`)
  const histPlane = await planeLook(page)
  check(histPlane.plate === null && histPlane.plate === headPlane.plate, `${tag} history: no plane plate (${histPlane.plate})`)
  check(histPlane.letter === headPlane.letter, `${tag} history: the plane letter stays on the compass (${headPlane.letter} -> ${histPlane.letter})`)
  check(histPlane.look === headPlane.look, `${tag} history: LOOK unchanged (${headPlane.look} -> ${histPlane.look})`)

  // 2. RETURN TO LATEST.
  const ret = await returnButton(page)
  check(!!ret, `${tag}: RETURN TO LATEST shows in history`)
  if (ret) await press(page, size, ret)
  await settle(page, 1200)
  st = await state(page)
  check(st.exploreIndex === null && st.terrain && st.walking, `${tag}: RETURN TO LATEST: MAIN walking at the head (${JSON.stringify(st)})`)
  compare(`${tag} after RETURN TO LATEST`, head, await controls(page))
  await page.screenshot({ path: `${out}/${prefix}-${tag}-3-returned.png` })

  // 3. The go-to-head button.
  await backOne(page, size)
  const toHead = await boxOf(page, SCRUB('Go to head'))
  if (toHead) await press(page, size, toHead)
  await settle(page, 1200)
  st = await state(page)
  check(st.exploreIndex === null && st.terrain && st.walking, `${tag}: go to head: MAIN walking at the head (${JSON.stringify(st)})`)
  compare(`${tag} after go to head`, head, await controls(page))

  // 4. Closing the chip in history.
  await backOne(page, size)
  const chip = await boxOf(page, '.explorer__toggle--compact')
  if (chip) await press(page, size, chip)
  await settle(page, 1200)
  st = await state(page)
  check(st.exploreIndex === null && st.terrain && st.walking, `${tag}: closing the chip: MAIN walking at the head (${JSON.stringify(st)})`)
  const closedHead = await controls(page)

  // 4b. Into history with the chip shut ([ on the keyboard): the chip opens with RETURN TO LATEST, and shuts again after.
  await dismissCard(page)
  await page.keyboard.press('BracketLeft')
  await settle(page, 1200)
  st = await state(page)
  check(st.exploreIndex !== null && st.terrain, `${tag}: [ with the chip shut steps back, MAIN open (${JSON.stringify(st)})`)
  const keyRet = await returnButton(page)
  check(!!keyRet, `${tag}: [ with the chip shut: RETURN TO LATEST on screen`)
  await page.screenshot({ path: `${out}/${prefix}-${tag}-4-bracket-history.png` })
  const keyPlane = await planeLook(page)
  check(keyPlane.plate === null && keyPlane.look === headPlane.look, `${tag}: [ history: no plane plate, LOOK unchanged (${JSON.stringify(keyPlane)})`)
  if (keyRet) await press(page, size, keyRet)
  await settle(page, 1200)
  st = await state(page)
  check(st.exploreIndex === null && st.terrain && st.walking, `${tag}: [ then RETURN TO LATEST: MAIN walking at the head (${JSON.stringify(st)})`)
  check(!(await boxOf(page, '.explorer__chiprow ~ .explorer__body')), `${tag}: the chip opened for history shut again at the head`)
  compare(`${tag} after [ and RETURN TO LATEST`, closedHead, await controls(page))

  // 5. SMASH in history: back to the latest, nothing mined. A tap on the scene in history: nothing mined, still history.
  check(await openChip(page, size), `${tag}: the chip opened again`)
  await settle(page, 600)
  const before = await state(page)
  await backOne(page, size)
  const smash = size.touch ? await boxOf(page, '.terrain-act--smash') : null
  // SMASH's button where it shows (a finger's screen), else its key, F (a mouse's key line).
  if (smash) {
    const x = smash.x + smash.w / 2, y = smash.y + smash.h / 2
    if (size.touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
  } else await page.keyboard.press('f')
  await settle(page, 1500)
  st = await state(page)
  check(st.exploreIndex === null && st.terrain && st.walking, `${tag}: SMASH (${smash ? 'its button' : 'F'}) in history comes back to the latest (${JSON.stringify(st)})`)
  check(st.mined === before.mined && st.events === before.events, `${tag}: SMASH in history mined nothing and moved nothing (${before.mined}->${st.mined}, ${before.events}->${st.events})`)
  await backOne(page, size)
  const vw = size.viewport.width, vh = size.viewport.height
  if (size.touch) await page.touchscreen.tap(vw * 0.6, vh * 0.55)
  else await page.mouse.click(vw * 0.6, vh * 0.55)
  await settle(page, 1200)
  st = await state(page)
  check(st.exploreIndex !== null && st.mined === before.mined, `${tag}: a scene tap in history mines nothing and stays in history (${JSON.stringify(st)})`)
  await page.evaluate(() => window.__store.getState().explore(null))
  await settle(page, 800)
  // Closed again, as at the start of step 5: every box where it was with the chip closed.
  const closed = await boxOf(page, '.explorer__toggle--compact')
  if (closed && (await boxOf(page, '.explorer__chiprow ~ .explorer__body'))) await press(page, size, closed)
  await settle(page, 800)
  compare(`${tag} at the end`, closedHead, await controls(page))

  // The other ways off your head from MAIN, reported, not checked (only history is this probe's): a spectation and a
  // plain look (GO TO IT, a tapped deployment). Each line says whether MAIN stayed and whether the old pad showed.
  if (process.env.EXITS) {
    for (const exit of ['spectate', 'look']) {
      await page.evaluate((how) => {
        const s = window.__store.getState()
        if (how === 'spectate') s.beginSpectate('ab'.repeat(32))
        else s.focusOn({ ...s.position, x: s.position.x + 40n }, s.plane, 'probe look')
      }, exit)
      await settle(page, 1500)
      const st2 = await state(page)
      const old2 = await oldPad(page)
      console.log(`INFO ${tag} off the head by ${exit}: MAIN ${st2.terrain ? 'open' : 'closed'}, old pad ${old2.length ? `shows (${old2.join(' | ')})` : 'hidden'}`)
      await page.screenshot({ path: `${out}/${prefix}-${tag}-exit-${exit}.png` })
      await page.evaluate((how) => { const s = window.__store.getState(); if (how === 'spectate') s.endSpectate(); else s.clearFocus() }, exit)
      for (let i = 0; i < 40; i++) { const b = await state(page); if (b.terrain && b.walking) break; await page.waitForTimeout(250) }
      const back = await state(page)
      console.log(`INFO ${tag} after ${exit} ends: MAIN ${back.terrain && back.walking ? 'back, walking' : 'not back'}`)
    }
  }
  await ctx.close()
}

await browser.close()
check(eventsSent === 0, `no EVENT reached the in-process relay (${eventsSent}; LOCAL)`)
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok')
process.exit(fails.length ? 1 : 0)
