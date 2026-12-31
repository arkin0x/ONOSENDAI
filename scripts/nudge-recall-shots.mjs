/**
 * nudge-recall-shots.mjs: NUDGE's pad pressed between its keys, and RECALL in VIEW, on a phone in a real browser (owner,
 * 2026-12-27: "i hate that sometimes I touch BETWEEN the nudge pad buttons. also, when my cursor is not on my avatar,
 * pressing recall should return my cursor to my avatar, not exit cursor mode back to 3rd person").
 *
 * At 412x915 and 915x412 with a finger (touch, DPR 2): VIEW from MAIN, NUDGE open, then checked and photographed:
 *   1 the pad with where each key answers outlined (a debug overlay drawn for this picture only, then taken away);
 *   2 a finger held in the gap between two keys: the nearest key shows pressed;
 *   taps in the gaps, on the cut corners and at the pad's corners step the cursor as a tap on the nearest key does;
 *   3 RECALL with the cursor off your avatar (before), 4 after it: the cursor home, still in VIEW;
 *   5 RECALL again with the cursor on you: back to third person.
 *
 * Never publishes: LOCAL mode, every socket is answered here (EOSE to a REQ, OK false to an EVENT, nothing forwarded), every
 * other host refused.
 *
 * Usage: start a fresh dev server (npx vite --port 53xx), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/nudge-recall-shots.mjs http://localhost:53xx/ <out dir>
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5378/', OUT = 'nudge-recall'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)

// Chrome may move a touch near a button onto it by itself (touch adjustment), as on an Android phone; Safari does not.
// Either way the press must be the nearest key's, and the mouse checks below take the pad's own rule alone.
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

async function run(width, height) {
  const tag = `${width}x${height}`
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  // Nothing leaves this machine: every other host refused, every socket answered here (EOSE to a REQ, OK false to an
  // EVENT, nothing to anything else, AUTH included), never forwarded to a relay.
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe']))
    })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__scene && !!window.__camera, null, { timeout: 120_000 })
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  await settle(page, 8000)
  const dismiss = async () => {
    for (let i = 0; i < 4; i++) {
      const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast, [aria-modal="true"]')); if (b) b.click(); return !!b })
      if (!got) break
      await settle(page, 500)
    }
  }
  await dismiss()
  const cdp = await ctx.newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: Number(process.env.RADIUS ?? 0.5), radiusY: Number(process.env.RADIUS ?? 0.5), force: 1 }] })
  const tap = async (x, y) => { await touch('touchStart', x, y); await settle(page, 60); await touch('touchEnd', x, y); await settle(page, 250) }

  const st = () => page.evaluate(() => {
    const s = window.__store.getState()
    const stand = s.walking ? s.cursor : s.standing ?? s.position
    return { cursor: `${s.cursor.x},${s.cursor.y},${s.cursor.z}`, home: s.cursor.x === stand.x && s.cursor.y === stand.y && s.cursor.z === stand.z, viewing: s.viewing(), walking: s.walking, scale: s.scaleExp }
  })
  const setCursor = (c) => page.evaluate((c) => { const [x, y, z] = c.split(',').map(BigInt); window.__store.setState({ cursor: { ...window.__store.getState().cursor, x, y, z } }) }, c)

  // VIEW from MAIN, as its button does.
  const mode = () => page.evaluate(async () => (await import('/src/store/padMode.ts')).currentPadMode())
  console.log(`${tag}: start in ${await mode()}`)
  await page.screenshot({ path: `${OUT}/${tag}-0-start.png` })
  // VIEW opens behind you (owner, 2026-12-21); a drag lets go into the free VIEW with its cursor, NUDGE and RECALL.
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await settle(page, 1500)
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).openFreeView())
  await settle(page, 2500)
  await dismiss()
  console.log(`${tag}: now in ${await mode()}`)
  check((await st()).viewing, `${tag}: VIEW is up`)
  const nudge = await page.evaluate(() => { const b = document.querySelector('.nudgebtn'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
  check(!!nudge, `${tag}: NUDGE is on screen`)
  if (!nudge) { await ctx.close(); return }
  await tap(nudge.x, nudge.y)
  await settle(page, 800)
  const keys = await page.evaluate(() => [...document.querySelectorAll('.touchpad.is-open > button')].map((b) => {
    const r = b.getBoundingClientRect()
    const cls = [...b.classList].find((c) => c.startsWith('touchpad__key--')) ?? (b.classList.contains('touchpad__hub') ? 'hub' : '?')
    return { cell: cls.replace('touchpad__key--', ''), left: r.left, top: r.top, right: r.right, bottom: r.bottom, disabled: b.disabled }
  }))
  check(keys.length >= 11, `${tag}: NUDGE's pad is open (${keys.length} keys)`)
  const pad = await page.evaluate(() => { const r = document.querySelector('.touchpad.is-open').getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
  const nearest = (x, y) => {
    let best = null; let bd = Infinity
    for (const k of keys) { const dx = Math.max(k.left - x, 0, x - k.right); const dy = Math.max(k.top - y, 0, y - k.bottom); const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = k } }
    return best
  }
  const key = (cell) => keys.find((k) => k.cell === cell)
  const mid = (k) => ({ x: (k.left + k.right) / 2, y: (k.top + k.bottom) / 2 })

  // 1: the hit areas, outlined over the pad for this picture only. Each key answers its own box widened half a gap
  // every way (the nearest key), so the outlines meet with no gap between them.
  await page.evaluate(({ keys, pad }) => {
    const o = document.createElement('div')
    o.id = 'hit-debug'
    Object.assign(o.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 9999 })
    const colors = ['#ff3b6b', '#7cffc4', '#ffb020', '#a98bff', '#00e5ff', '#ffffff']
    keys.forEach((k, i) => {
      // The half-way line to each neighbour, clipped to the pad.
      const near = (a, b) => (a + b) / 2
      const others = keys.filter((o) => o !== k)
      const lefts = others.filter((o) => o.right <= k.left && o.bottom > k.top && o.top < k.bottom).map((o) => near(o.right, k.left))
      const rights = others.filter((o) => o.left >= k.right && o.bottom > k.top && o.top < k.bottom).map((o) => near(k.right, o.left))
      const tops = others.filter((o) => o.bottom <= k.top && o.right > k.left && o.left < k.right).map((o) => near(o.bottom, k.top))
      const bottoms = others.filter((o) => o.top >= k.bottom && o.right > k.left && o.left < k.right).map((o) => near(k.bottom, o.top))
      const L = lefts.length ? Math.max(...lefts) : pad.left
      const R = rights.length ? Math.min(...rights) : pad.right
      const T = tops.length ? Math.max(...tops) : pad.top
      const B = bottoms.length ? Math.min(...bottoms) : pad.bottom
      const d = document.createElement('div')
      Object.assign(d.style, { position: 'fixed', left: `${L}px`, top: `${T}px`, width: `${R - L}px`, height: `${B - T}px`, boxSizing: 'border-box', border: `1px dashed ${colors[i % colors.length]}`, background: `${colors[i % colors.length]}22` })
      o.appendChild(d)
    })
    document.body.appendChild(o)
  }, { keys, pad })
  await settle(page, 300)
  const clip = { x: Math.max(0, pad.left - 24), y: Math.max(0, pad.top - 24), width: Math.min(width - Math.max(0, pad.left - 24), pad.right - pad.left + 48), height: Math.min(height - Math.max(0, pad.top - 24), pad.bottom - pad.top + 48) }
  await page.screenshot({ path: `${OUT}/${tag}-1-pad-hit-areas.png` })
  await page.screenshot({ path: `${OUT}/${tag}-1b-pad-hit-areas-zoom.png`, clip })
  await page.evaluate(() => document.getElementById('hit-debug')?.remove())

  // Taps in the gaps, on the cut corners and at the pad's corners step the cursor as a tap on the nearest key does.
  const up = key('up'); const down = key('down'); const away = key('away'); const right = key('right'); const toward = key('toward'); const left = key('left')
  const gapX = (up.left + away.right) / 2
  const gapY = (up.bottom + down.top) / 2
  const points = [
    ['gap FAR|up, nearer up', gapX + 1, mid(up).y],
    ['gap FAR|up, nearer FAR', gapX - 1, mid(up).y],
    ['gap up|down, nearer down', mid(up).x, gapY + 1],
    ['gap left|down, nearer left', (left.right + down.left) / 2 - 1, mid(down).y],
    ['where four gaps meet, toward right', (down.right + right.left) / 2 + 1, gapY + 1],
    ['where four gaps meet, toward NEAR', (up.right + toward.left) / 2 + 1, gapY - 1],
    ['up\'s cut top left corner', up.left + 1.5, up.top + 1.5],
    ['right\'s cut bottom right corner', right.right - 1.5, right.bottom - 1.5],
    ['the pad\'s left edge between FAR and left', pad.left + 1.5, gapY],
    ['the pad\'s right edge between NEAR and right', pad.right - 1.5, gapY + 1],
  ]
  for (const [where, x, y] of points) {
    const k = nearest(x, y)
    const from = (await st()).cursor
    const c = mid(k)
    await tap(c.x, c.y)
    const byKey = (await st()).cursor
    await setCursor(from); await settle(page, 200)
    await tap(x, y)
    const byGap = (await st()).cursor
    await setCursor(from); await settle(page, 200)
    // The way it went: which axis and which sign (a step's length follows the cursor's place in the grid).
    const way = (to) => to.split(',').map((v, i) => Math.sign(Number(BigInt(v) - BigInt(from.split(',')[i])))).join(',')
    const steps = (k.cell === 'zoomout' || k.cell === 'zoomin' || k.cell === 'hub') ? true : byKey !== from
    check(steps && way(byGap) === way(byKey), `${tag}: ${where} steps as ${k.cell} does (key ${way(byKey)}, gap ${way(byGap)})`)
  }

  // 2: a finger held in the gap between up and down, nearer down: down shows pressed, and only down.
  const heldAt = { x: mid(up).x, y: gapY + 1 }
  const before2 = (await st()).cursor
  // Who the browser gave the press to: the pad (its rule picks the key) or, by touch adjustment, the key itself.
  await page.evaluate(() => { window.__firstDown = null; window.addEventListener('pointerdown', (e) => { if (e.isTrusted && window.__firstDown === null) window.__firstDown = [...(e.target.classList ?? [])].find((c) => c.startsWith('touchpad__key--')) ?? 'pad' }, { capture: true, once: true }) })
  await touch('touchStart', heldAt.x, heldAt.y)
  await settle(page, 120)
  const firstDown = await page.evaluate(() => window.__firstDown)
  // Pressed: the key's own :active where the browser put the touch on it, or the pad's is-pressed where the pad did.
  const pressedNow = () => page.evaluate(() => [...document.querySelectorAll('.touchpad.is-open > button')].filter((b) => b.matches(':active') || b.classList.contains('is-pressed')).map((b) => [...b.classList].find((c) => c.startsWith('touchpad__key--'))))
  const pressed = await pressedNow()
  check(firstDown === 'touchpad__key--down' || (pressed.length === 1 && pressed[0] === 'touchpad__key--down'), `${tag}: held in the gap, the press is down's (${firstDown === 'pad' ? `the pad's rule, shown pressed: ${pressed.join(' ') || 'none'}` : `the browser put it on ${firstDown}`})`)
  await page.evaluate(({ x, y }) => {
    const d = document.createElement('div'); d.id = 'finger-debug'
    Object.assign(d.style, { position: 'fixed', left: `${x - 9}px`, top: `${y - 9}px`, width: '18px', height: '18px', borderRadius: '50%', border: '2px solid #ff3b6b', pointerEvents: 'none', zIndex: 9999 })
    document.body.appendChild(d)
  }, heldAt)
  await page.screenshot({ path: `${OUT}/${tag}-2-held-in-gap-zoom.png`, clip })
  await page.evaluate(() => document.getElementById('finger-debug')?.remove())
  await touch('touchEnd', heldAt.x, heldAt.y)
  await settle(page, 300)
  const after2 = await page.evaluate(() => document.querySelectorAll('.touchpad .is-pressed').length)
  check(after2 === 0, `${tag}: lifted, nothing shows pressed`)
  await setCursor(before2); await settle(page, 300)

  // The pad's own rule with a pointer the browser never moves (a mouse): pressed in a gap, the nearest key steps and
  // shows pressed (is-pressed) until the lift, and the lift ends it (no repeat after).
  const way = (from, to) => to.split(',').map((v, i) => Math.sign(Number(BigInt(v) - BigInt(from.split(',')[i])))).join(',')
  for (const [where, x, y] of points.slice(0, 6)) {
    const k = nearest(x, y)
    const from = (await st()).cursor
    const c = mid(k)
    await tap(c.x, c.y)
    const byKey = (await st()).cursor
    await setCursor(from); await settle(page, 200)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await settle(page, 80)
    const lit = await pressedNow()
    await page.mouse.up()
    await settle(page, 600)
    const byGap = (await st()).cursor
    const after = await pressedNow()
    await setCursor(from); await settle(page, 200)
    check(way(from, byGap) === way(from, byKey) && byGap !== from, `${tag}: mouse, ${where} steps as ${k.cell} does (key ${way(from, byKey)}, gap ${way(from, byGap)})`)
    check(lit.length === 1 && lit[0] === `touchpad__key--${k.cell}` && after.length === 0, `${tag}: mouse, ${where}: ${k.cell} shows pressed until the lift (${lit.join(' ') || 'none'})`)
  }
  {
    // 2b: held with the mouse in the gap between up and down, nearer down.
    await page.mouse.move(heldAt.x, heldAt.y)
    await page.mouse.down()
    await settle(page, 120)
    await page.evaluate(({ x, y }) => {
      const d = document.createElement('div'); d.id = 'finger-debug'
      Object.assign(d.style, { position: 'fixed', left: `${x - 9}px`, top: `${y - 9}px`, width: '18px', height: '18px', borderRadius: '50%', border: '2px solid #ff3b6b', pointerEvents: 'none', zIndex: 9999 })
      document.body.appendChild(d)
    }, heldAt)
    await page.screenshot({ path: `${OUT}/${tag}-2b-held-in-gap-pad-rule-zoom.png`, clip })
    await page.evaluate(() => document.getElementById('finger-debug')?.remove())
    await page.mouse.up()
    await settle(page, 300)
    await setCursor(before2); await settle(page, 300)
    // Back to a finger, so the HUD is the phone's again.
    const c = mid(up); await tap(c.x, c.y); await setCursor(before2); await settle(page, 600)
  }

  // 3 and 4: RECALL with the cursor off your avatar brings it home and VIEW stays.
  for (let i = 0; i < 3; i++) { const c = mid(right); await tap(c.x, c.y) }
  for (let i = 0; i < 2; i++) { const c = mid(up); await tap(c.x, c.y) }
  await tap(nudge.x, nudge.y)
  await settle(page, 1200)
  const off = await st()
  check(!off.home && off.viewing, `${tag}: the cursor off your avatar, in VIEW`)
  const recall = await page.evaluate(() => { const b = document.querySelector('.touchops__recall'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, word: b.textContent } })
  check(!!recall && /RECALL/.test(recall.word ?? ''), `${tag}: RECALL in VIEW's slot`)
  await page.screenshot({ path: `${OUT}/${tag}-3-recall-before-cursor-off.png` })
  await tap(recall.x, recall.y)
  await settle(page, 1500)
  const back = await st()
  check(back.home && back.viewing, `${tag}: RECALL brought the cursor home and VIEW stays`)
  await page.screenshot({ path: `${OUT}/${tag}-4-recall-after-cursor-home-still-view.png` })

  // 5: RECALL again, the cursor on you: back to third person, as before.
  const again = await page.evaluate(() => { const b = document.querySelector('.touchops__recall'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
  check(!!again, `${tag}: RECALL still there, in its place`)
  if (again) {
    check(Math.abs(again.x - recall.x) < 0.5 && Math.abs(again.y - recall.y) < 0.5, `${tag}: RECALL did not move`)
    await tap(again.x, again.y)
    await settle(page, 2000)
    const third = await page.evaluate(async () => ({ viewing: window.__store.getState().viewing(), following: (await import('/src/store/followView.ts')).following() }))
    check(!third.viewing && third.following, `${tag}: RECALL on your avatar: back to third person`)
    await page.screenshot({ path: `${OUT}/${tag}-5-recall-on-avatar-third-person.png` })
  }
  await ctx.close()
}

if (process.env.ONLY !== 'landscape') await run(412, 915)
if (process.env.ONLY !== 'portrait') await run(915, 412)
await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED:\n- ${fails.join('\n- ')}` : '\nall checks passed')
process.exit(fails.length ? 1 : 0)
