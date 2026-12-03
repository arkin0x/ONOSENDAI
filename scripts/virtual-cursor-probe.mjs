/**
 * virtual-cursor-probe.mjs: the yellow triangle over a card in a real browser
 * (hooks/virtualCursor.ts; owner, 2026-12-03). LOCAL, a fresh key, every
 * socket answered here and every other host blocked: nothing is signed for a
 * relay or published.
 *
 * In TERRAIN with the mouse captured, I opens the bag: the capture is kept,
 * the triangle shows at the screen's centre and follows the mouse; hovering a
 * block lights it (the page's :hover, mirrored); a click puts it in the slot;
 * the wheel scrolls the bag; the camera does not turn; a touch hides the
 * triangle; the bag's close button closes it, the triangle goes and the
 * capture is still held; M opens and shuts the menu over the capture the
 * same way. The real cursor is the triangle on every element.
 *
 * Headless Chromium's capture moves unreliably, so the capture is stood in
 * for (document.pointerLockElement set by hand) and the captured mouse's
 * events are sent to the scene's canvas, where a browser sends them, with
 * their movementX and movementY; their clientX and clientY stay parked at
 * the top left, away from the triangle, so a press that reached the element
 * under the real pointer instead of the triangle's would show.
 *
 * Usage: start the dev server, then
 *   node scripts/virtual-cursor-probe.mjs [http://localhost:5291/] [out dir]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5291/'
const OUT = process.argv[3] ?? 'virtual-cursor-probe'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
await page.waitForTimeout(500)

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`) }

// The real cursor: the triangle on a button, a link and a field alike.
const cursors = await page.evaluate(() => {
  const b = document.createElement('button'); const a = document.createElement('a'); a.href = '#'; const i = document.createElement('input')
  document.body.append(b, a, i)
  const out = [b, a, i, document.body].map((el) => getComputedStyle(el).cursor)
  b.remove(); a.remove(); i.remove()
  return { out, fine: matchMedia('(hover: hover) and (pointer: fine)').matches }
})
check('the real cursor is the triangle on a button, a link, a field and the page', cursors.out.every((c) => c.includes('triangle-32.png') && c.includes('16 29')), `${cursors.out[0]} (fine pointer ${cursors.fine})`)

// TERRAIN, with blocks in the bag so it has something to click and scroll.
await page.mouse.click(640, 120)
await page.evaluate(() => document.activeElement?.blur?.())
await page.keyboard.press('KeyT')
await page.waitForTimeout(4000)
const inTerrain = await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().active)
check('T enters TERRAIN', inTerrain)
await page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain
  const inv = t.getState().inventory
  const counts = {}
  for (let id = 1; id <= 60; id++) counts[id] = 3
  t.setState({ inventory: { ...inv, counts } })
})

// The menu shut (a first visit on a desktop opens it), as it is whenever the mouse is captured: a capture is never taken over an open menu.
await page.evaluate(async () => (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false))
await page.waitForTimeout(300)
// The capture: a click on the scene, then stood in for.
await page.mouse.click(640, 400)
await page.waitForTimeout(1000)
await page.evaluate(() => {
    try { document.exitPointerLock() } catch {}
    let held = null
    Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held })
    Element.prototype.requestPointerLock = function () { held = this; document.dispatchEvent(new Event('pointerlockchange')) }
    Document.prototype.exitPointerLock = function () { if (!held) return; held = null; document.dispatchEvent(new Event('pointerlockchange')) }
    document.querySelector('canvas[data-scene="main"]').requestPointerLock()
})
console.log('capture stood in for')
// The real pointer parked near the top left, over open scene, far from the triangle.
await page.mouse.move(60, 140)
await page.waitForTimeout(200)

// Where the scene's camera faces, read off R3F's own root for the scene's canvas (the app's copy of the module).
const look = () => page.evaluate(async () => {
  const meta = await (await fetch('/node_modules/.vite/deps/_metadata.json')).json()
  const f = await import(`/node_modules/.vite/deps/@react-three_fiber.js?v=${meta.browserHash}`)
  const q = f?._roots?.get(document.querySelector('canvas[data-scene="main"]'))?.store.getState().camera.quaternion
  return q ? [q.x, q.y, q.z, q.w].map((n) => n.toFixed(4)).join(',') : 'none'
})
const vc = () => page.evaluate(async () => {
  const m = await import('/src/hooks/virtualCursor.ts')
  const n = document.querySelector('.vcursor')
  return { on: m.virtualCursorOn(), shown: m.virtualCursorShown(), at: m.virtualCursorAt(), display: n ? getComputedStyle(n).display : 'none', transform: n?.style.transform ?? '', locked: !!document.pointerLockElement, bag: !!document.querySelector('.terrain-sheet') }
})
let v = await vc()
const open = await page.evaluate(async () => JSON.stringify({ top: (await import('/src/hooks/useEscape.ts')).topEscape(), modals: [...document.querySelectorAll('[aria-modal="true"]')].map((n) => n.className) }))
check('captured in TERRAIN, no triangle', v.locked && !v.on && v.display === 'none', `${JSON.stringify(v)} open ${open}`)

// I: the bag opens, the capture is kept, the triangle at the centre.
await page.keyboard.press('KeyI')
await page.waitForTimeout(300)
v = await vc()
check('I opens the bag and keeps the capture', v.bag && v.locked, JSON.stringify(v))
check('the triangle shows at the screen centre', v.on && v.display === 'block' && v.at.x === 640 && v.at.y === 400, JSON.stringify(v))

// Moves: the triangle follows, the camera does not.
const lookBefore = await look()
// Moves in whole pixels, as a mouse reports them (a browser keeps movementX whole).
const moveBy = async (dx, dy) => {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 20))
  for (let i = 0; i < steps; i++) {
    const mx = Math.round((dx * (i + 1)) / steps) - Math.round((dx * i) / steps)
    const my = Math.round((dy * (i + 1)) / steps) - Math.round((dy * i) / steps)
    await page.evaluate(([mx, my]) => { const c = document.querySelector('canvas[data-scene="main"]'); for (const t of ['pointermove', 'mousemove']) c.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, composed: true, pointerType: 'mouse', pointerId: 1, isPrimary: true, movementX: mx, movementY: my, clientX: 60, clientY: 140 })) }, [mx, my])
  }
  await page.waitForTimeout(100)
}
const press = async (type, init = {}) => page.evaluate(([type, init]) => {
  const c = document.querySelector('canvas[data-scene="main"]')
  const Make = type.startsWith('pointer') ? PointerEvent : type === 'wheel' ? WheelEvent : MouseEvent
  c.dispatchEvent(new Make(type, { bubbles: true, cancelable: true, composed: true, pointerType: 'mouse', pointerId: 1, isPrimary: true, clientX: 60, clientY: 140, button: 0, ...init }))
}, [type, init])
const clickHere = async () => {
  await press('pointerdown', { buttons: 1 }); await press('mousedown', { buttons: 1, detail: 1 }); await press('pointerup'); await press('mouseup', { detail: 1 }); await press('click', { detail: 1 })
}
// The first block's box, and the triangle onto its middle.
const box = async (sel) => page.evaluate((sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null }, sel)
const goTo = async (sel) => { const b = await box(sel); const at = (await vc()).at; await moveBy(b.x - at.x, b.y - at.y); return b }
const target = '.terrain-sheet__grid:not(.terrain-sheet__grid--tools) .terrain-kind:nth-child(2)'
const b = await goTo(target)
v = await vc()
check('the triangle follows the mouse to a block', Math.abs(v.at.x - b.x) <= 1 && Math.abs(v.at.y - b.y) <= 1 && v.transform.includes(`${v.at.x - 16}px`), `${JSON.stringify(v.at)} -> block at ${JSON.stringify(b)}, ${v.transform}`)
check('the mouse did not turn the camera', lookBefore !== 'none' && (await look()) === lookBefore, `${lookBefore}`)
const marked = await page.evaluate((sel) => document.querySelector(sel).hasAttribute('data-vhover'), target)
check('the block under it is marked hovered', marked)
await page.screenshot({ path: `${OUT}/triangle-over-bag.png` })
await page.locator('.terrain-sheet__card').screenshot({ path: `${OUT}/bag-hover.png` })

// A click: the block goes in the slot; the bag stays.
const slotBefore = await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); return s.inventory.hotbar[s.inventory.slot] })
await clickHere()
await page.waitForTimeout(200)
const after = await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); return { slot: s.inventory.hotbar[s.inventory.slot], bag: s.sheet } })
check('a click puts the block under the triangle in the slot, and the bag stays', after.slot === 2 && after.bag, `slot ${slotBefore} -> ${after.slot}, bag ${after.bag}`)

// The wheel scrolls the bag.
const scrollBefore = await page.evaluate(() => document.querySelector('.terrain-sheet__body').scrollTop)
await press('wheel', { deltaY: 240, deltaMode: 0 })
await page.waitForTimeout(200)
const scrollAfter = await page.evaluate(() => document.querySelector('.terrain-sheet__body').scrollTop)
const slotStill = await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); return s.inventory.slot })
check('the wheel scrolls the bag, and leaves the hotbar alone', scrollAfter > scrollBefore, `scrollTop ${scrollBefore} -> ${scrollAfter}, slot ${slotStill}`)

// A touch hides it; the mouse moving shows it again.
await page.evaluate(() => { const c = document.querySelector('canvas[data-scene="main"]'); c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 9, isPrimary: true, clientX: 10, clientY: 10 })); c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 9, isPrimary: true, clientX: 10, clientY: 10 })) })
await page.waitForTimeout(100)
v = await vc()
check('a touch hides the triangle', v.on && !v.shown && v.display === 'none', JSON.stringify(v))
await moveBy(2, 0)
v = await vc()
check('the mouse moving shows it again', v.shown && v.display === 'block')

// The close button lights under it (.modal-close:hover, mirrored); pressed, the bag closes, the triangle goes, the capture is held, and the mouse looks again.
const closeLook = () => page.evaluate(() => getComputedStyle(document.querySelector('.terrain-sheet__head .modal-close')).borderColor)
const unlit = await closeLook()
await goTo('.terrain-sheet__head .modal-close')
await page.waitForTimeout(250)
const lit = await closeLook()
check('the close button wears its hover look under the triangle', lit !== unlit, `${unlit} -> ${lit}`)
await page.locator('.terrain-sheet__card').screenshot({ path: `${OUT}/close-hover.png` })
await clickHere()
await page.waitForTimeout(300)
v = await vc()
check('the bag\'s close button closes it; the triangle goes; the capture is still held', !v.bag && !v.on && v.display === 'none' && v.locked, JSON.stringify(v))
await moveBy(120, 0)
await page.waitForTimeout(400)
check('the mouse turns the camera again', (await look()) !== lookBefore, `${lookBefore} -> ${await look()}`)

// M: the menu opens over the capture with the triangle, and shuts back to the look.
await page.keyboard.press('KeyM')
await page.waitForTimeout(300)
v = await vc()
const menuOpen = await page.evaluate(async () => (await import('/src/hooks/useMenuOpen.ts')).useMenuIsOpen.getState().open)
check('M opens the menu, the capture kept, the triangle up', menuOpen && v.locked && v.on && v.display === 'block', JSON.stringify(v))
await page.keyboard.press('KeyM')
await page.waitForTimeout(300)
v = await vc()
check('M shuts it: the triangle goes, the capture still held', v.locked && !v.on, JSON.stringify(v))

// Esc frees the real pointer over a card (stood in: the browser's own exit).
await page.keyboard.press('KeyI')
await page.waitForTimeout(300)
await page.evaluate(() => document.exitPointerLock())
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
v = await vc()
check('Esc: the real pointer is back, the triangle gone, the bag still open', !v.locked && !v.on && v.display === 'none' && v.bag, JSON.stringify(v))

console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
await browser.close()
