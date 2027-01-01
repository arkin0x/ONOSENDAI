/**
 * recall-x-shots.mjs: RECALL's button in VIEW with NUDGE open (owner, 2026-12-31: "When I move the cursor, the recall
 * button loses the X shortcut. I want to be able to press X to return the cursor to my avatar").
 *
 * With NUDGE open and the scale above 2^0 the button reads RESET ZOOM and X resets the zoom; at 2^0 it reads RECALL and
 * X brings the cursor home. X is printed on it in both states (store/nudgeReset.ts).
 *
 * At 1440x900 with a mouse and keys, and at 390x844 with a finger: VIEW from MAIN, NUDGE open, the cursor moved, zoomed
 * out, then photographed and checked: 1 RESET ZOOM, 2 RECALL after the first X (or tap), 3 the cursor home after the
 * second. The button keeps its place and size, its icon and X box do not move, and its words sit on one line between them.
 *
 * Never publishes: LOCAL mode, every socket is answered here (EOSE to a REQ, OK false to an EVENT, nothing forwarded), every
 * other host refused.
 *
 * Usage: node scripts/recall-x-shots.mjs <base url> <out dir>   (or through /data/bin/onosendai-shots)
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5378/', OUT = 'recall-x'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

async function run(width, height, finger) {
  const tag = `${width}x${height}`
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: finger ? 2 : 1, hasTouch: finger, isMobile: finger, serviceWorkers: 'block' })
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
  const cdp = finger ? await ctx.newCDPSession(page) : null
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 0.5, radiusY: 0.5, force: 1 }] })
  const tap = async (x, y) => { await touch('touchStart', x, y); await settle(page, 60); await touch('touchEnd', x, y); await settle(page, 250) }
  const center = (sel) => page.evaluate((sel) => { const b = document.querySelector(sel); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }, sel)
  const press = async (sel, key) => {
    if (finger) { const c = await center(sel); if (c) await tap(c.x, c.y); return }
    await page.keyboard.press(key)
    await settle(page, 300)
  }
  const st = () => page.evaluate(() => {
    const s = window.__store.getState()
    const stand = s.standing ?? s.position
    return { home: s.cursor.x === stand.x && s.cursor.y === stand.y && s.cursor.z === stand.z, viewing: s.viewing(), scale: s.scaleExp }
  })
  // RECALL's button in VIEW's slot: its word, its X box (shown or not), its box, where its icon and its key stand, whether
  // the words sit on one line, and whether they fit between the icon and the key (or the button's right edge).
  const button = () => page.evaluate(() => {
    const b = document.querySelector('.touchops__recall')
    if (!b) return null
    const r = b.getBoundingClientRect()
    const box = (q) => q ? { x: Math.round(q.left * 10) / 10, y: Math.round(q.top * 10) / 10, w: Math.round(q.width * 10) / 10, h: Math.round(q.height * 10) / 10 } : null
    const w = b.querySelector('.touchops__word')
    const label = b.querySelector('.touchops__fit') ?? w
    const range = document.createRange()
    if (label) range.selectNodeContents(label)
    const lines = label ? [...range.getClientRects()].filter((q) => q.width > 0) : []
    const lr = label ? range.getBoundingClientRect() : null
    const icon = b.querySelector('svg')?.getBoundingClientRect()
    const k = b.querySelector('.terrain-key')
    const kVisible = !!k && getComputedStyle(k).visibility !== 'hidden' && getComputedStyle(k).display !== 'none' && k.getBoundingClientRect().width > 0
    const kr = kVisible ? k.getBoundingClientRect() : null
    const rightEdge = kr ? kr.left : r.right - 1
    return {
      word: w?.textContent ?? '', key: kVisible ? k.textContent : '', title: b.getAttribute('title'),
      box: box(r), icon: box(icon), keyBox: box(kr), label: box(lr),
      oneLine: new Set(lines.map((q) => Math.round(q.top))).size === 1,
      fits: !!lr && !!icon && lr.left >= icon.right && lr.right <= rightEdge && lr.top >= r.top && lr.bottom <= r.bottom,
      hubX: !!document.querySelector('.touchpad__hub .touchpad__keyhint'),
    }
  })
  const zoomShot = async (name) => {
    const b = await page.evaluate(() => { const r = document.querySelector('.touchops__recall')?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null })
    await page.screenshot({ path: `${OUT}/${tag}-${name}.png` })
    if (b) {
      const pad = 60
      const x = Math.max(0, b.x - pad * 3); const y = Math.max(0, b.y - pad * 2)
      await page.screenshot({ path: `${OUT}/${tag}-${name}-zoom.png`, clip: { x, y, width: Math.min(width - x, b.w + pad * 6), height: Math.min(height - y, b.h + pad * 3) } })
    }
  }

  // VIEW from MAIN, then the free VIEW with its cursor, NUDGE and RECALL.
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await settle(page, 1500)
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).openFreeView())
  await settle(page, 2500)
  await dismiss()
  check((await st()).viewing, `${tag}: VIEW is up`)
  if (!finger) { await page.mouse.move(width / 2, height / 3); await page.mouse.move(width / 2 + 5, height / 3 + 5); await settle(page, 300) }
  // NUDGE open, the cursor moved a cell, zoomed out.
  await press('.nudgebtn', 'KeyZ')
  await settle(page, 800)
  await press('.touchpad.is-open .touchpad__key--right', 'KeyD')
  await press('.touchpad.is-open .touchpad__key--right', 'KeyD')
  if (finger) { await press('.touchpad.is-open .touchpad__key--zoomout', ''); await press('.touchpad.is-open .touchpad__key--zoomout', '') }
  else { await page.keyboard.press('KeyQ'); await page.keyboard.press('KeyQ') }
  await settle(page, 1200)
  const s1 = await st()
  check(!s1.home && s1.viewing && s1.scale > 0, `${tag}: the cursor moved and zoomed out (2^${s1.scale})`)
  const b1 = await button()
  console.log(`${tag}: 1 ${JSON.stringify(b1)}`)
  check(b1?.word === 'RESET ZOOM', `${tag}: the button reads RESET ZOOM`)
  if (!finger) check(b1?.key === 'X', `${tag}: X printed on RESET ZOOM`)
  check(!!b1?.oneLine, `${tag}: RESET ZOOM on one line`)
  check(!!b1?.fits, `${tag}: RESET ZOOM fits between the icon and the key (or the edge)`)
  check(!b1?.hubX, `${tag}: no X on the 2^x`)
  await zoomShot('1-reset-zoom')

  await press('.touchops__recall', 'KeyX')
  await settle(page, 1200)
  const s2 = await st()
  check(s2.scale === 0 && !s2.home && s2.viewing, `${tag}: the zoom back to 2^0, the cursor where it was`)
  const b2 = await button()
  console.log(`${tag}: 2 ${JSON.stringify(b2)}`)
  check(b2?.word === 'RECALL', `${tag}: the button reads RECALL`)
  if (!finger) check(b2?.key === 'X', `${tag}: X printed on RECALL`)
  check(!!b2?.oneLine && !!b2?.fits, `${tag}: RECALL on one line, between the icon and the key (or the edge)`)
  check(!!b1 && !!b2 && JSON.stringify(b1.box) === JSON.stringify(b2.box), `${tag}: the button kept its place and size (${JSON.stringify(b1?.box)} / ${JSON.stringify(b2?.box)})`)
  check(!!b1 && !!b2 && JSON.stringify(b1.icon) === JSON.stringify(b2.icon), `${tag}: the icon did not move (${JSON.stringify(b1?.icon)} / ${JSON.stringify(b2?.icon)})`)
  check(!!b1 && !!b2 && JSON.stringify(b1.keyBox) === JSON.stringify(b2.keyBox), `${tag}: the X box did not move (${JSON.stringify(b1?.keyBox)} / ${JSON.stringify(b2?.keyBox)})`)
  await zoomShot('2-recall')

  await press('.touchops__recall', 'KeyX')
  await settle(page, 1500)
  const s3 = await st()
  check(s3.home && s3.viewing, `${tag}: the cursor home, still in VIEW`)
  await zoomShot('3-cursor-home')
  await ctx.close()
}

if (process.env.ONLY !== 'phone') await run(1440, 900, false)
if (process.env.ONLY !== 'desktop') await run(390, 844, true)
await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED:\n- ${fails.join('\n- ')}` : '\nall checks passed')
process.exit(fails.length ? 1 : 0)
