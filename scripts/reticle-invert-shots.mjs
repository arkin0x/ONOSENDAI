/**
 * reticle-invert-shots.mjs: MAIN's centre reticle as the colour inversion of the scene behind it, hidden whenever the
 * mouse is free, and the handoff between the yellow cursor and the reticle (owner, 2026-12-11: "if I free the mouse, the
 * reticle should disappear", "let's make the reticle a color inversion of what is behind it rather than yellow", "if
 * there is any kind of nice quick transition we could do between locking the cursor and unlocking it").
 *
 * Shoots, into the out dir:
 *   - desktop 1440x900, the mouse captured: the reticle over dark space, and over a bright block (MAIN looking down at
 *     its own blocks);
 *   - desktop, the mouse free: the reticle hidden, the real cursor the only triangle (the system draws the real cursor,
 *     so its art is laid where the pointer stands, for the picture only: "-composite");
 *   - phone 390x844 with a finger: the reticle as ever, its centre on the aim, centred in the scene's ring and in a
 *     SURVEY hold's ring;
 *   - frame strips of the capture and the free, for three versions of the handoff (hooks/cursorHandoff.ts HANDOFF): the
 *     full one (fade, scale, glide), the fade only, and the fade with the scale; one frame each 30 ms, time held still
 *     for each (see the strips below). The real cursor is laid in by hand where it would show (before a capture, and
 *     after a free's handoff).
 * It prints what it read at each step as JSON lines.
 *
 * Headless Chromium's capture moves unreliably, so the capture is stood in for (document.pointerLockElement set by
 * hand), as scripts/reticle-triangle-shots.mjs does. Nothing reaches a relay: every non-localhost request is refused,
 * every socket is answered here (EOSE only), LOCAL is set before load, and nothing is placed or published.
 *
 * Usage (ONLY=strips for the frame strips alone): start the dev server (npx vite --port 5383), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/reticle-invert-shots.mjs [http://localhost:5383/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5383/'
const OUT = process.argv[3] ?? '/tmp/reticle-invert-shots'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const log = (name, step, data) => console.log(JSON.stringify({ screen: name, step, ...data }))

async function openMain(opts) {
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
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
  const clearCards = () => page.evaluate(async () => {
    const wc = (await import('/src/store/whatChanged.ts')).useWhatChanged
    if (wc.getState().open) wc.getState().dismiss()
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  await page.waitForTimeout(6000)
  await clearCards(); await page.waitForTimeout(1500); await clearCards(); await page.waitForTimeout(800)
  return { ctx, page, entered }
}

const read = (page) => page.evaluate(() => {
  const r = document.querySelector('.terrain-crosshair')
  const b = r?.getBoundingClientRect()
  const st = r ? getComputedStyle(r) : null
  return {
    reticle: r ? { centreX: b.left + 10, centreY: b.top + 8, midX: innerWidth / 2, midY: innerHeight / 2, visible: st.visibility, blend: st.mixBlendMode, parent: r.parentElement?.className?.toString().slice(0, 30) } : null,
    locked: !!document.pointerLockElement,
    freeMark: document.documentElement.hasAttribute('data-mouse-free'),
    vcursor: document.documentElement.hasAttribute('data-vcursor'),
  }
})

/** The capture stood in for: document.pointerLockElement held by hand, pointerlockchange sent as the browser would. */
const standInCapture = (page) => page.evaluate(() => {
  try { document.exitPointerLock() } catch {}
  let held = null
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held })
  Element.prototype.requestPointerLock = function () { held = this; document.dispatchEvent(new Event('pointerlockchange')) }
  Document.prototype.exitPointerLock = function () { if (!held) return; held = null; document.dispatchEvent(new Event('pointerlockchange')) }
})
const capture = (page) => page.evaluate(() => document.querySelector('canvas[data-scene="main"]').requestPointerLock())
const free = (page) => page.evaluate(() => document.exitPointerLock())

/** The real cursor's art laid where the pointer stands, for the picture only (a screenshot never holds the system's cursor). */
const layCursor = (page, px, py) => page.evaluate(([px, py]) => {
  let i = document.getElementById('shot-cursor')
  if (!i) {
    i = document.createElement('img')
    i.id = 'shot-cursor'; i.src = '/cursor/triangle-80.png'
    Object.assign(i.style, { position: 'fixed', width: '20px', height: '20px', zIndex: 2147483647, pointerEvents: 'none' })
    document.body.appendChild(i)
  }
  // Its hotspot is its centre (src/hooks/virtualCursor.ts CURSOR_HOTSPOT).
  Object.assign(i.style, { left: `${px - 10}px`, top: `${py - 8}px`, display: 'block' })
}, [px, py])
const unlayCursor = (page) => page.evaluate(() => { const i = document.getElementById('shot-cursor'); if (i) i.style.display = 'none' })

// ---- Desktop stills ----
if (process.env.ONLY !== 'strips') {
  const { ctx, page, entered } = await openMain({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  if (!entered) log('desktop', 'terrain', { error: 'MAIN did not open' })
  await page.mouse.move(900, 300)
  await page.waitForTimeout(300)
  log('desktop', 'before any capture', await read(page))
  await layCursor(page, 900, 300)
  await page.screenshot({ path: `${OUT}/desktop-1440x900-free-before-capture-composite.png` })
  await unlayCursor(page)
  await standInCapture(page)
  await capture(page)
  await page.waitForTimeout(600)
  log('desktop', 'captured, dark space', await read(page))
  await page.screenshot({ path: `${OUT}/desktop-1440x900-locked-dark-space.png` })
  await page.screenshot({ path: `${OUT}/desktop-1440x900-locked-dark-space-zoom.png`, clip: { x: 660, y: 390, width: 120, height: 120 } })
  // Look down at MAIN's own blocks, so a bright block stands behind the reticle.
  await page.evaluate(async () => { const w = await import('/src/lib/walkLook.ts'); for (let i = 0; i < 30; i++) w.walkLookBy(0, 20) })
  await page.waitForTimeout(1500)
  log('desktop', 'captured, looking down', await read(page))
  await page.screenshot({ path: `${OUT}/desktop-1440x900-locked-bright.png` })
  await page.screenshot({ path: `${OUT}/desktop-1440x900-locked-bright-zoom.png`, clip: { x: 660, y: 390, width: 120, height: 120 } })
  await free(page)
  await page.mouse.move(980, 520)
  await page.waitForTimeout(500)
  log('desktop', 'free after Esc', await read(page))
  await layCursor(page, 980, 520)
  await page.screenshot({ path: `${OUT}/desktop-1440x900-free-composite.png` })
  await unlayCursor(page)
  await ctx.close()
}

// ---- Phone ----
if (process.env.ONLY !== 'strips') {
  const { ctx, page } = await openMain({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  log('phone', 'main', await read(page))
  await page.screenshot({ path: `${OUT}/phone-390x844-touch.png` })
  await page.screenshot({ path: `${OUT}/phone-390x844-touch-zoom.png`, clip: { x: 135, y: 362, width: 120, height: 120 } })
  // A SURVEY hold (G held): the reticle centred in its ring.
  await page.keyboard.down('KeyG')
  await page.waitForTimeout(900)
  log('phone', 'survey hold', await read(page))
  await page.screenshot({ path: `${OUT}/phone-390x844-survey-hold-zoom.png`, clip: { x: 135, y: 362, width: 120, height: 120 } })
  await page.screenshot({ path: `${OUT}/phone-390x844-survey-hold.png` })
  await page.keyboard.up('KeyG')
  await ctx.close()
}

// ---- Frame strips ----
// Time held still and stepped by hand, so a screenshot (seconds here, in software WebGL) never lands late: the drawn
// triangle reads performance.now (stood in for in the page, then put back), the reticle's CSS animation is paused and
// set to each moment (its own currentTime), and the handoff's timers are held back while it starts (it is ended by hand
// after the last frame; its frames end the drawn triangle themselves, handing the real cursor back).
const VERSIONS = [
  { name: 'full', flags: { fade: true, scale: true, glide: true } },
  { name: 'fade-only', flags: { fade: true, scale: false, glide: false } },
  { name: 'fade-scale', flags: { fade: true, scale: true, glide: false } },
]
const MS = 170
const STEP = 30
const FRAMES = 8
const PTR = { x: 720 - 150, y: 450 + 80 }
const CLIP = { x: 720 - 200, y: 450 - 60, width: 260, height: 200 }
{
  // At 1x: a 2x WebGL frame in software is too slow to shoot here. Each crop is drawn at twice its size, pixel for pixel.
  const { ctx, page } = await openMain({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await standInCapture(page)
  await page.mouse.move(PTR.x, PTR.y)
  await page.waitForTimeout(300)
  const frame = async () => (await page.screenshot({ clip: CLIP, timeout: 120_000 })).toString('base64')
  for (const v of VERSIONS) {
    // The app's own copy of the module (after a hot update the dev server serves it as ?t=..., a module of its own).
    const set = await page.evaluate(async ({ flags, ms }) => {
      const urls = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/src\/hooks\/cursorHandoff\.ts/.test(n)))]
      for (const url of urls.length ? urls : ['/src/hooks/cursorHandoff.ts']) Object.assign((await import(url)).HANDOFF, flags, { ms })
      return urls
    }, { flags: v.flags, ms: MS })
    log('strip', `${v.name} flags`, { modules: set })
    for (const kind of ['capture', 'free']) {
      // Start from the other side, settled.
      if (kind === 'capture') { if (await page.evaluate(() => !!document.pointerLockElement)) await free(page) }
      else if (!(await page.evaluate(() => !!document.pointerLockElement))) await capture(page)
      await page.waitForTimeout(800)
      await page.mouse.move(PTR.x, PTR.y)
      await page.waitForTimeout(100)
      const frames = []
      // The frame before: the real cursor where the pointer stands (free), or the reticle alone (captured).
      if (kind === 'capture') await layCursor(page, PTR.x, PTR.y)
      frames.push({ t: 'before', b64: await frame() })
      await unlayCursor(page)
      await page.evaluate((kind) => {
        const w = window
        w.__realNow = w.__realNow ?? performance.now.bind(performance)
        w.__t0 = w.__realNow()
        w.__fake = w.__t0
        performance.now = () => w.__fake
        const st = w.setTimeout
        w.setTimeout = () => 0
        try {
          if (kind === 'capture') document.querySelector('canvas[data-scene="main"]').requestPointerLock()
          else document.exitPointerLock()
        } finally { w.setTimeout = st }
      }, kind)
      for (let i = 0; i < FRAMES; i++) {
        const t = i * STEP
        const handing = await page.evaluate(async ([t, ms]) => {
          window.__fake = window.__t0 + t
          // Two frames, then every animation (the reticle's layers, the drawn triangle's Web Animation) held at the moment.
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          for (const a of document.getAnimations()) { a.pause(); a.currentTime = t }
          // Past its length the drawn triangle is gone and the real cursor back, as its own timer (held back here) does.
          if (t >= ms) { const g = document.querySelector('.cursor-ghost'); if (g) g.style.display = 'none'; document.documentElement.removeAttribute('data-cursor-handoff') }
          return document.documentElement.hasAttribute('data-cursor-handoff')
        }, [t, MS])
        // After a free's handoff the real cursor is back: laid in by hand.
        if (kind === 'free' && !handing) await layCursor(page, PTR.x, PTR.y)
        frames.push({ t: `${t} ms`, b64: await frame() })
        await unlayCursor(page)
      }
      await page.evaluate(async () => {
        performance.now = window.__realNow
        const urls = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/src\/hooks\/cursorHandoff\.ts/.test(n)))]
        for (const url of urls.length ? urls : ['/src/hooks/cursorHandoff.ts']) (await import(url)).endHandoff()
      })
      log('strip', `${v.name} ${kind}`, await read(page))
      // Laid side by side, each frame's time under it, on a canvas in the page.
      const strip = await page.evaluate(async ({ frames, w, h }) => {
        const pad = 24
        const c = document.createElement('canvas')
        c.width = frames.length * (w + 4)
        c.height = h + pad
        const g = c.getContext('2d')
        g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height)
        g.imageSmoothingEnabled = false
        for (let i = 0; i < frames.length; i++) {
          const img = new Image(); img.src = `data:image/png;base64,${frames[i].b64}`; await img.decode()
          g.drawImage(img, i * (w + 4), 0, w, h)
          g.fillStyle = '#ddd'; g.font = '18px monospace'; g.fillText(frames[i].t, i * (w + 4) + 8, h + 18)
        }
        return c.toDataURL('image/png').split(',')[1]
      }, { frames, w: CLIP.width * 2, h: CLIP.height * 2 })
      writeFileSync(`${OUT}/strip-${v.name}-${kind}.png`, Buffer.from(strip, 'base64'))
    }
  }
  await ctx.close()
}
await browser.close()
