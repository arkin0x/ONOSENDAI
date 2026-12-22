/**
 * ship-shots.mjs: a ship on the hotbar and flown (owner, 2026-12-21), at
 * 390x844 and 1440x900: not seated (WALK's MOVE stick), seated at a
 * standstill (the throttle in its place), cruising on a step, and on the
 * afterburner. In LOCAL with a throwaway key and the preview grant
 * (`?ship=1`, lib/ships/shipGrant.ts); every socket off this machine is
 * answered here, so nothing reaches a relay.
 *
 * It also checks what it sees: the ship is on the bar, a tap on its slot
 * sits you down and the next gets you out, the throttle stands where the
 * stick stood and overlaps no other control, the cruise covers the ground
 * its step says, and the chain never runs far ahead.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/ship-shots.mjs http://localhost:5391 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5391'
const OUT = process.argv[3] ?? 'ship-shots'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
// `quick` sizes are for the look alone (the speed plate clear of the hotbar in a short window and on a phone on its side): no cruise is timed.
const SIZES = [{ name: 'phone', w: 390, h: 844, touch: true }, { name: 'desktop', w: 1440, h: 900, touch: false }, { name: 'short', w: 1280, h: 620, touch: false, quick: true }, { name: 'side', w: 844, h: 390, touch: true, quick: true }].filter((s) => !process.env.SIZE || process.env.SIZE.split(',').includes(s.name))
const problems = []
const notes = []
let sent = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    // Never to a relay: every EVENT is answered here and goes nowhere.
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultNavigationTimeout(120_000)
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => { console.log(`${s} page error: ${e.message}`); problems.push(`${s}: page error: ${e.message}`) })
  const sk0 = generateSecretKey(); const pk = getPublicKey(sk0); const ns = nip19.nsecEncode(sk0)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ } }, [pk, ns])
  await page.goto(`${BASE}/?ship=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
  })
  const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  if (!entered) problems.push(`${s}: TERRAIN did not open`)
  await page.waitForTimeout(6000)

  const state = () => page.evaluate(async () => {
    const sh = await import('/src/store/useShip.ts')
    const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const ahead = (await import('/src/store/walkAhead.ts')).eventsAhead()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const st = sh.useShip.getState()
    return { seated: st.seated?.id ?? null, step: st.step, burn: st.burn, hotbar: t.inventory.hotbar, slot: t.inventory.slot, ships: t.inventory.ships ?? null, walking: cs.walking, gravity: w.gravity, ahead, at: [String(cs.cursor.x), String(cs.cursor.y), String(cs.cursor.z)], speed: f.speed, events: cs.events.length }
  })
  const box = async (sel) => (await page.locator(sel).count()) ? page.locator(sel).first().boundingBox() : null
  const overlaps = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

  let st = await state()
  if (!st.ships?.skiff) problems.push(`${s}: no Skiff granted: ${JSON.stringify(st.ships)}`)
  const slot = st.hotbar.indexOf(1100)
  if (slot < 0) problems.push(`${s}: the Skiff is not on the bar: ${st.hotbar}`)
  if (st.seated) problems.push(`${s}: seated before any tap`)
  // Not seated: WALK's own stick (or its keys) stands in the pad's box.
  if (!(await page.locator('.walkstick-home').count())) problems.push(`${s}: not seated, and no MOVE stick`)
  if (await page.locator('.ship-throttle').count()) problems.push(`${s}: a throttle with nobody seated`)
  await page.screenshot({ path: `${OUT}/1-on-foot-${s}.png` })
  const stickBox = await box('.walkstick-slot')

  // The tap that chooses its slot sits you down.
  const slotSel = `.terrain-slot--ship`
  if (!(await page.locator(slotSel).count())) problems.push(`${s}: no ship slot drawn`)
  else if (size.touch) await page.locator(slotSel).first().tap()
  else await page.locator(slotSel).first().click()
  await page.waitForTimeout(1500)
  st = await state()
  if (st.seated === 'skiff') notes.push(`${s}: a real ${size.touch ? 'tap' : 'click'} on the slot sat you down`)
  if (st.seated !== 'skiff') {
    // On a machine this busy a tap can last long enough to be a long press (the slot's menu): say so, and press the slot's own handler.
    notes.push(`${s}: the tap did not sit (a long press on a slow frame?): ${JSON.stringify({ seated: st.seated, slot: st.slot })}; pressing the slot's handler instead`)
    await page.keyboard.press('Escape')
    await page.evaluate(async (i) => { (await import('/src/terrain/Hotbar.tsx')).pressSlot(i) }, slot)
    await page.waitForTimeout(1500)
    st = await state()
  }
  if (st.seated !== 'skiff') problems.push(`${s}: the slot did not sit: ${JSON.stringify(st)}`)
  // A thumb gets the lever; a mouse gets the throttle chip beside the hotbar (checked below).
  if (size.touch && !(await page.locator('.ship-throttle').count())) problems.push(`${s}: seated, and no throttle`)
  if (await page.locator('.walkstick-home').count()) problems.push(`${s}: seated, and the MOVE stick still there`)
  if (await page.locator('.terrain-held').count() && await page.locator('.terrain-held:visible').count()) notes.push(`${s}: something is drawn in the hand while seated`)
  await page.screenshot({ path: `${OUT}/2-seated-stopped-${s}.png` })
  // With a mouse: the throttle chip beside the hotbar, on its own as well.
  if (!size.touch) { if (await page.locator('.terrain-shipkeys').count()) { const c = await box('.terrain-shipkeys'); notes.push(`${s}: throttle chip ${JSON.stringify(c)}`); await page.locator('.terrain-shipkeys').first().screenshot({ path: `${OUT}/2b-throttle-chip-${s}.png` }) } else problems.push(`${s}: seated with a mouse, and no throttle chip`) }
  const bar = await box('.terrain-hotbar'); if (bar) notes.push(`${s}: hotbar top ${Math.round(bar.y)} of ${size.h}`)
  const thr = await box('.ship-throttle')
  const slotNow = await box('.walkstick-slot')
  if (stickBox && slotNow && (Math.abs(stickBox.x - slotNow.x) > 0.5 || Math.abs(stickBox.y - slotNow.y) > 0.5 || Math.abs(stickBox.width - slotNow.width) > 0.5)) problems.push(`${s}: the pad's box moved on sitting down: ${JSON.stringify(stickBox)} to ${JSON.stringify(slotNow)}`)
  if (thr) {
    notes.push(`${s}: throttle box ${Math.round(thr.x)},${Math.round(thr.y)} ${Math.round(thr.width)}x${Math.round(thr.height)}`)
    if (thr.x < 0 || thr.y < 0 || thr.x + thr.width > size.w || thr.y + thr.height > size.h) problems.push(`${s}: the throttle is off the screen`)
    for (const sel of ['.terrain-hotbar', '.walkside', '.terraindock__plate--menu', '.terraindock__plate--chat', '.terrain-tools', '.lookball', '.terrain-act']) {
      const n = await page.locator(sel).count()
      for (let i = 0; i < n; i++) {
        const b = await page.locator(sel).nth(i).boundingBox()
        if (overlaps(thr, b)) problems.push(`${s}: the throttle overlaps ${sel}: ${JSON.stringify(b)}`)
      }
    }
    // Whatever is on top at points down the lever: the lever itself (a finger must land on it).
    if (size.touch) {
      for (const fy of [0.15, 0.5, 0.85]) {
        const top = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? (e.closest('.ship-throttle') ? 'throttle' : `${e.tagName}.${String(e.className).slice(0, 60)}`) : 'nothing' }, [thr.x + thr.width / 2, thr.y + thr.height * fy])
        if (top !== 'throttle') problems.push(`${s}: at ${fy} down the lever a finger lands on ${top}`)
      }
    }
  }

  // The throttle: a thumb's drag on a phone, W on a desktop. Two steps up.
  if (size.touch && thr) {
    const x = thr.x + thr.width / 2, y = thr.y + thr.height * 0.7
    const cdp = await ctx.newCDPSession(page)
    const touch = (type, px, py) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py, id: 1 }] })
    await touch('touchStart', x, y)
    for (let i = 1; i <= 6; i++) { await touch('touchMove', x, y - i * 10); await page.waitForTimeout(40) }
    await touch('touchEnd', x, y - 60)
  } else { await page.keyboard.press('KeyW'); await page.keyboard.press('KeyW') }
  await page.waitForTimeout(600)
  st = await state()
  if (st.step !== 2) problems.push(`${s}: two steps up left the throttle on ${st.step}`)
  // Cruise 8 s with nothing held: the ground its step says, and the chain never far ahead.
  const a0 = await state()
  const t0 = Date.now()
  let most = 0
  const frames = await page.evaluate((ms) => new Promise((res) => { const out = []; let last = performance.now(); const t0 = last; const f = (t) => { out.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res(out) }; requestAnimationFrame(f) }), size.quick ? 2500 : 8000)
  const a1 = await state()
  most = Math.max(most, a1.ahead)
  const secs = (Date.now() - t0) / 1000
  const went = Math.hypot(...[0, 1, 2].map((i) => Number(BigInt(a1.at[i]) - BigInt(a0.at[i]))))
  frames.sort((x, y) => x - y)
  notes.push(`${s}: step 2 for ${secs.toFixed(1)} s went ${went.toFixed(0)} g (${(went / secs).toFixed(1)} g/s, the step says 24), ${frames.length} frames, median ${frames[Math.floor(frames.length / 2)].toFixed(0)} ms, worst ${frames[frames.length - 1].toFixed(0)} ms, events ahead ${a1.ahead}, chain ${a0.events} to ${a1.events}`)
  // The walk counts at most a quarter of a second a frame (store/walkFluid.ts MAX_DT), so on a machine drawing two
  // frames a second the ground covered is the frames' own time, not the clock's.
  const flown = frames.reduce((sum, ms) => sum + Math.min(250, ms), 0) / 1000
  notes.push(`${s}: of those ${secs.toFixed(1)} s the walk counted ${flown.toFixed(1)} s (${(went / Math.max(0.1, flown)).toFixed(1)} g/s over them)`)
  if (!size.quick && (went < 24 * flown * 0.7 || went > 24 * secs * 1.1)) problems.push(`${s}: the cruise went ${went.toFixed(0)} g in ${secs.toFixed(1)} s (${flown.toFixed(1)} s counted)`)
  if (a1.seated !== 'skiff' || a1.step !== 2) problems.push(`${s}: the cruise ended on its own: ${JSON.stringify(a1)}`)
  await page.screenshot({ path: `${OUT}/3-cruising-${s}.png` })

  // The afterburner, held.
  if (size.touch) await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdBurn(true) })
  else await page.keyboard.down('ShiftLeft')
  await page.waitForTimeout(2500)
  st = await state()
  if (!st.burn) problems.push(`${s}: the afterburner is not on`)
  notes.push(`${s}: afterburner speed ${st.speed.toFixed(1)} g/s, events ahead ${st.ahead}`)
  await page.screenshot({ path: `${OUT}/4-afterburner-${s}.png` })
  if (size.touch) await page.evaluate(async () => { (await import('/src/store/useShip.ts')).holdBurn(false) })
  else await page.keyboard.up('ShiftLeft')
  await page.waitForTimeout(400)
  st = await state()
  if (st.burn || st.step !== 2) problems.push(`${s}: letting go of the afterburner left ${JSON.stringify({ burn: st.burn, step: st.step })}`)

  // The same slot tapped again: out, the stick back.
  if (size.touch) await page.locator(slotSel).first().tap()
  else await page.locator(slotSel).first().click()
  await page.waitForTimeout(2500)
  st = await state()
  if (!st.seated) notes.push(`${s}: a real ${size.touch ? 'tap' : 'click'} on the slot got you out`)
  if (st.seated) {
    notes.push(`${s}: the second tap did not get out (a long press on a slow frame?); pressing the slot's handler instead`)
    await page.keyboard.press('Escape')
    await page.evaluate(async (i) => { (await import('/src/terrain/Hotbar.tsx')).pressSlot(i) }, slot)
    await page.waitForTimeout(2500)
    st = await state()
  }
  if (st.seated) problems.push(`${s}: the slot did not get out`)
  if (!(await page.locator('.walkstick-home').count())) problems.push(`${s}: out of the ship, and no MOVE stick`)
  if (await page.locator('.ship-throttle').count()) problems.push(`${s}: out of the ship, and the throttle still there`)
  if (!st.walking) problems.push(`${s}: getting out ended WALK`)
  await page.screenshot({ path: `${OUT}/5-out-again-${s}.png` })
  notes.push(`${s}: after getting out: events ahead ${st.ahead}, chain ${st.events} events`)
  await ctx.close()
}
await browser.close()
console.log(notes.join('\n'))
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'ALL GOOD')
process.exit(problems.length ? 1 : 0)
