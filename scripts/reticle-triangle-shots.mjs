/**
 * reticle-triangle-shots.mjs: MAIN's centre reticle as the yellow triangle (owner, 2026-12-10: "ship the yellow
 * triangle as the permanent cursor for the mouse in onosendai, and replace the + reticle with it").
 *
 * Shoots, into the out dir:
 *   - phone 390x844 and tablet 1024x768 with a finger: MAIN with the reticle triangle;
 *   - desktop 1440x900 with a mouse: MAIN with the mouse captured (the reticle triangle); I opens the bag, the
 *     capture kept and the drawn triangle over the card, the reticle hidden; Esc frees the real pointer (the
 *     real cursor is drawn by the system, so the composite shots lay its art where the pointer stands); Esc with no
 *     card and with the menu (the reticle hidden, the real cursor alone); a SURVEY hold with its ring round the reticle.
 * It prints what it read at each step as JSON lines: the reticle's hotspot against the screen's middle, whether it
 * shows, and the drawn triangle's state.
 *
 * Headless Chromium's capture moves unreliably, so the capture is stood in for (document.pointerLockElement set by
 * hand), as scripts/virtual-cursor-probe.mjs does. Nothing reaches a relay: every non-localhost request is refused,
 * every socket is answered here (EOSE only), LOCAL is set before load, and nothing is placed or published.
 *
 * Usage: start the dev server (npx vite --port 5382), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/reticle-triangle-shots.mjs [http://localhost:5382/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5382/'
const OUT = process.argv[3] ?? '/tmp/reticle-triangle-shots'
mkdirSync(OUT, { recursive: true })

const SCREENS = [
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: 'tablet', viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: 'desktop', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const log = (name, step, data) => console.log(JSON.stringify({ screen: name, step, ...data }))

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })); localStorage.setItem('onosendai:menu-open', 'closed') } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active
  })
  if (!entered) { log(name, 'terrain', { error: 'MAIN did not open' }); await ctx.close(); continue }
  const clearCards = () => page.evaluate(async () => {
    const wc = (await import('/src/store/whatChanged.ts')).useWhatChanged
    if (wc.getState().open) wc.getState().dismiss()
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  await page.waitForTimeout(6000)
  await clearCards(); await page.waitForTimeout(1500); await clearCards(); await page.waitForTimeout(800)

  const read = () => page.evaluate(async () => {
    const m = await import('/src/hooks/virtualCursor.ts')
    const r = document.querySelector('.terrain-crosshair')
    const b = r?.getBoundingClientRect()
    const n = document.querySelector('.vcursor')
    return {
      reticle: r ? { hotX: b.left + m.CURSOR_HOTSPOT.x, hotY: b.top + m.CURSOR_HOTSPOT.y, midX: innerWidth / 2, midY: innerHeight / 2, visible: getComputedStyle(r).visibility, size: `${b.width}x${b.height}` } : null,
      drawn: { on: m.virtualCursorOn(), at: m.virtualCursorAt(), display: n ? getComputedStyle(n).display : 'none' },
      locked: !!document.pointerLockElement,
      freeMark: document.documentElement.hasAttribute('data-mouse-free'),
      bag: !!document.querySelector('.terrain-sheet'),
      menuOpen: (await import('/src/hooks/useMenuOpen.ts')).useMenuIsOpen.getState().open,
      top: (await import('/src/hooks/useEscape.ts')).topEscape(),
      modals: [...document.querySelectorAll('[aria-modal="true"]')].map((n) => String(n.className).slice(0, 40)),
      focus: document.activeElement?.className?.toString().slice(0, 40) ?? '',
    }
  })

  if (name !== 'desktop') {
    log(name, 'main', await read())
    await page.screenshot({ path: `${OUT}/${name}-${opts.viewport.width}x${opts.viewport.height}-main.png` })
    await ctx.close()
    continue
  }

  // A screenshot never holds the system's cursor: the same art is laid where the pointer stands, for the picture only.
  const shootWithCursor = async (px, py, file) => {
    await page.evaluate(([px, py]) => {
      const i = document.createElement('img')
      i.id = 'shot-cursor'; i.src = '/cursor/triangle-32.png'
      Object.assign(i.style, { position: 'fixed', left: `${px - 16}px`, top: `${py - 29}px`, width: '32px', height: '32px', zIndex: 2147483647, pointerEvents: 'none' })
      document.body.appendChild(i)
    }, [px, py])
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${OUT}/${file}` })
    await page.evaluate(() => document.getElementById('shot-cursor')?.remove())
  }

  // Desktop: the capture, stood in for.
  await page.mouse.click(720, 450)
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    try { document.exitPointerLock() } catch {}
    let held = null
    Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held })
    Element.prototype.requestPointerLock = function () { held = this; document.dispatchEvent(new Event('pointerlockchange')) }
    Document.prototype.exitPointerLock = function () { if (!held) return; held = null; document.dispatchEvent(new Event('pointerlockchange')) }
    document.querySelector('canvas[data-scene="main"]').requestPointerLock()
  })
  await page.mouse.move(60, 140)
  await page.waitForTimeout(400)
  log(name, 'captured', await read())
  await page.screenshot({ path: `${OUT}/desktop-1440x900-captured.png` })

  // I: the bag opens over the capture; the drawn triangle stands in, moved off the middle a little.
  await page.keyboard.press('KeyI')
  await page.waitForTimeout(500)
  const canvasMove = (dx, dy) => page.evaluate(([dx, dy]) => {
    const c = document.querySelector('canvas[data-scene="main"]')
    c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, clientX: 60, clientY: 140, movementX: dx, movementY: dy }))
    c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: 60, clientY: 140, movementX: dx, movementY: dy }))
  }, [dx, dy])
  for (let i = 0; i < 10; i++) { await canvasMove(-14, 18); await page.waitForTimeout(16) }
  await page.waitForTimeout(300)
  log(name, 'card', await read())
  await page.screenshot({ path: `${OUT}/desktop-1440x900-card-drawn-triangle.png` })

  // Esc: the browser frees the real pointer (stood in for); the bag stays.
  await page.evaluate(() => document.exitPointerLock())
  await page.waitForTimeout(400)
  await page.mouse.move(900, 300)
  await page.waitForTimeout(200)
  log(name, 'esc', await read())
  await shootWithCursor(900, 300, 'desktop-1440x900-esc-real-cursor-composite.png')

  // The bag shut with the mouse free: the reticle is back.
  await page.keyboard.press('KeyI')
  await page.waitForTimeout(500)
  log(name, 'bag shut', await read())

  // M: the menu opens over the capture; the drawn triangle stands in and the reticle hides (the bag hid it by itself).
  await page.keyboard.press('KeyM')
  await page.waitForTimeout(500)
  for (let i = 0; i < 10; i++) { await canvasMove(-30, -12); await page.waitForTimeout(16) }
  await page.waitForTimeout(300)
  log(name, 'menu', await read())
  await page.screenshot({ path: `${OUT}/desktop-1440x900-menu-drawn-triangle.png` })
  await page.keyboard.press('KeyM')
  await page.waitForTimeout(500)
  log(name, 'menu shut', await read())

  // Esc with no card up: the real cursor alone, the reticle hidden.
  await page.evaluate(() => document.exitPointerLock())
  await page.mouse.move(980, 520)
  await page.waitForTimeout(400)
  log(name, 'esc, no card', await read())
  await shootWithCursor(980, 520, 'desktop-1440x900-esc-no-card-composite.png')
  // M with the mouse free: still hidden beside the menu.
  await page.keyboard.press('KeyM')
  await page.waitForTimeout(500)
  log(name, 'esc, menu', await read())
  await shootWithCursor(980, 520, 'desktop-1440x900-esc-menu-composite.png')
  await page.keyboard.press('KeyM')
  await page.waitForTimeout(400)
  // A click on the scene takes the mouse back (and does nothing else): the reticle is back.
  await page.evaluate(() => document.querySelector('canvas[data-scene="main"]').requestPointerLock())
  await page.waitForTimeout(400)
  log(name, 'recaptured', await read())

  // A SURVEY hold (G held): its ring round the reticle, mid-hold.
  await page.keyboard.down('KeyG')
  await page.waitForTimeout(700)
  log(name, 'survey hold', await read())
  await page.screenshot({ path: `${OUT}/desktop-1440x900-survey-hold.png`, clip: { x: 600, y: 330, width: 240, height: 240 } })
  await page.screenshot({ path: `${OUT}/desktop-1440x900-survey-hold-full.png` })
  await page.keyboard.up('KeyG')
  await page.waitForTimeout(300)
  await ctx.close()
}
await browser.close()
