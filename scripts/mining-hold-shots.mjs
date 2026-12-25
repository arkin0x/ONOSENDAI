/**
 * mining-hold-shots.mjs (throwaway): the BAG's MINING, a tile touched and held (412x915) or right clicked and held with
 * a mouse (1440x900), and the card that opens. LOCAL, a throwaway key, every socket answered here, every other host refused.
 *   node scripts/mining-hold-shots.mjs <address> <out dir> [tag]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'shots'
const TAG = process.argv[4] ?? process.env.TAG ?? 'after'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }]
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0, bad = 0
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`${s} page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${TAG}-${name}-${s}.png` }); console.log(`${s} ${name}`) }
  const state = () => page.evaluate(async () => {
    const inv = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory
    const card = document.querySelector('.prize-card')
    return { hotbar: inv.hotbar.join(','), slot: inv.slot, card: card ? { name: card.querySelector('h2')?.textContent, what: card.querySelector('.prize-card__what')?.textContent, take: !!card.querySelector('.prize-card__take, button.btn-primary'), by: !!card.querySelector('.prize-card__by') } : null, bag: !!document.querySelector('.terrain-sheet') }
  })
  const box = async (sel) => { await page.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(300); const b = await page.locator(sel).first().boundingBox(); if (!b) throw new Error(`no ${sel}`); return { x: b.x + b.width / 2, y: b.y + b.height / 3 } }
  /** A press on `sel` that moves `dy` px 40 ms in and lets go at `ms`, sent inside the page (the runner's frames are slow). */
  const inPage = (sel, pointerType, dy, ms) => page.evaluate(([sel, pointerType, dy, ms]) => new Promise((done) => {
    const el = document.querySelector(sel); const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 3
    const ev = (t, yy) => new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 9, pointerType, isPrimary: true, button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: x, clientY: yy })
    el.dispatchEvent(ev('pointerdown', y))
    setTimeout(() => window.dispatchEvent(ev('pointermove', y + dy)), 40)
    setTimeout(() => { window.dispatchEvent(ev('pointerup', y + dy)); setTimeout(done, 300) }, ms)
  }), [sel, pointerType, dy, ms])
  const cdp = size.touch ? await ctx.newCDPSession(page) : null
  /** A finger held still on `sel` for `ms`; `look` runs while it is still down. */
  const touchHold = async (sel, ms, look) => {
    const p = await box(sel)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] })
    await page.waitForTimeout(ms)
    if (look) await look()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(400)
  }
  const closeCard = async () => {
    if (size.touch) { const p = await box('.prize-card .modal-close, .prize-card [aria-label^="Close"]'); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await page.waitForTimeout(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
    else await page.locator('.prize-card .modal-close, .prize-card [aria-label^="Close"]').first().click()
    await page.waitForTimeout(500)
  }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => { const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } }) }).catch(() => {})
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)
  await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    for (const [id, n] of [[1, 40], [2, 12], [5, 7], [9, 3], [64, 6], [65, 3], [67, 9]]) t.getState().carry(id, n)
    t.setState({ inventory: { ...t.getState().inventory, compiler: 'made', charges: 7, chargesPlus: 2, pod: 'made', missiles: 20, voidsiren: 'made' } })
  })
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }); (await import('/src/store/useTerrain.ts')).useTerrain.setState({ hint: 3, message: null }) }).catch(() => {})
  await page.evaluate(async () => { (await import('/src/terrain/bagOpen.ts')).showTab('resources'); (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
  await page.waitForTimeout(2000)
  await shot('bag')
  console.log(s, 'frame ms', await page.evaluate(() => new Promise((r) => { const t = []; const f = (n) => { t.push(n); if (t.length < 30) requestAnimationFrame(f); else { const d = t.slice(1).map((x, i) => x - t[i]); r(JSON.stringify({ mean: Math.round(d.reduce((a, b) => a + b, 0) / d.length), max: Math.round(Math.max(...d)) })) } }; requestAnimationFrame(f) })))
  const before = await state()
  console.log(s, 'before', JSON.stringify(before))
  const names = await page.evaluate(async () => { const b = await import('/src/lib/terrain/blocks.ts'); return { block: b.blockName(2), made: b.blockName(64) } })
  const blockSel = `.terrain-kind[aria-label^="${names.block}, "]`
  const madeSel = `.terrain-kind[aria-label^="${names.made}, "]`
  if (size.touch) {
    await touchHold(blockSel, 700, async () => { console.log(s, 'block, finger down', JSON.stringify(await state())); await shot('block-held') })
    console.log(s, 'block, let go', JSON.stringify(await state()))
    await shot('block-card')
    await closeCard()
    console.log(s, 'closed', JSON.stringify(await state()))
    await touchHold('.terrain-kind--quarry', 700)
    console.log(s, 'charges', JSON.stringify(await state()))
    await shot('charges-card')
    await closeCard()
    await touchHold(madeSel, 700)
    console.log(s, 'material', JSON.stringify(await state()))
    await shot('material-card')
    await closeCard()
    await touchHold('.terrain-kind--compiler', 700)
    await page.waitForTimeout(2500)
    console.log(s, 'compiler', JSON.stringify(await state()))
    await shot('compiler-card')
    await closeCard()
    for (const [label, name] of [['The Voidsiren', 'voidsiren'], ['The Swarm Pod', 'pod']]) {
      const sel = `.terrain-kind[aria-label^="${label}"]`
      if (!(await page.locator(sel).count())) { console.log(s, name, 'no tile'); continue }
      await touchHold(sel, 700)
      await page.waitForTimeout(2500)
      console.log(s, name, JSON.stringify(await state()))
      await shot(`${name}-card`)
      await closeCard()
    }
    // A finger that swipes: no card. A quick tap: equips, no card.
    const p = await box(blockSel)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] })
    for (let k = 1; k <= 6; k++) { await page.waitForTimeout(16); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y - 12 * k }] }) }
    await page.waitForTimeout(600)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(400)
    console.log(s, 'swipe', JSON.stringify(await state()))
    if ((await state()).card) await closeCard()
    await inPage(blockSel, 'touch', 40, 700)
    console.log(s, 'swipe in the page', JSON.stringify(await state()))
    await inPage(blockSel, 'touch', 0, 700)
    console.log(s, 'still hold in the page', JSON.stringify(await state()))
    if ((await state()).card) await closeCard()
    await touchHold(blockSel, 60)
    console.log(s, 'tap', JSON.stringify(await state()))
  } else {
    await page.locator('.terrain-kind--compiler').first().click({ button: 'right' })
    await page.waitForTimeout(3000)
    console.log(s, 'compiler, right click', JSON.stringify(await state()))
    await shot('compiler-card')
    await closeCard()
    const p = await box(blockSel)
    await page.mouse.move(p.x, p.y)
    await page.mouse.down()
    await page.waitForTimeout(700)
    console.log(s, 'block, mouse down', JSON.stringify(await state()))
    await page.mouse.up()
    await page.waitForTimeout(500)
    console.log(s, 'block, let go', JSON.stringify(await state()))
    await shot('block-card')
    await closeCard()
    await page.locator('.terrain-kind--quarry').first().click({ button: 'right' })
    await page.waitForTimeout(600)
    console.log(s, 'charges', JSON.stringify(await state()))
    await shot('charges-card')
    await closeCard()
    await page.locator(madeSel).first().click({ button: 'right' })
    await page.waitForTimeout(600)
    console.log(s, 'material', JSON.stringify(await state()))
    await shot('material-card')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
    console.log(s, 'esc', JSON.stringify(await state()))
    // Dragged with the mouse to the hotbar: nothing moves. A click: equips, no card.
    const slot = await box('[data-hotbar-slot="6"]').catch(() => null)
    if (slot) { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 20, p.y + 20, { steps: 4 }); await page.mouse.move(slot.x, slot.y, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(500) }
    console.log(s, 'dragged to slot 7', JSON.stringify(await state()))
    if ((await state()).card) await closeCard()
    await inPage(blockSel, 'mouse', 300, 700)
    console.log(s, 'mouse drag in the page', JSON.stringify(await state()))
    if ((await state()).card) await closeCard()
    await page.locator(blockSel).first().click()
    await page.waitForTimeout(500)
    console.log(s, 'click', JSON.stringify(await state()))
  }
  await ctx.close()
}
await browser.close()
console.log('events sent to the stand-in relay:', sent, 'page errors:', bad)
process.exit(0)
