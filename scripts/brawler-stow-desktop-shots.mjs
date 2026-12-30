/**
 * brawler-stow-desktop-shots.mjs: STOW WORKPAD with a mouse and keys (owner, 2026-12-29, on a desktop: "throttle no
 * longer works with the keyboard ... i touched the screen and the throttle ui appeared with the stow warning. We need
 * to show that on desktop/keyboard devices too"), at 1440x900, flown by the keys and the mouse alone, on two desktops:
 * `touch`, a desktop with a touch screen as well (the owner's: the thumb pad stays and the hotbar's chip is not drawn,
 * terrain/TerrainDock.tsx touchCapable), and `mouse`, one with none (the pad gives way, the hotbar's chip is the throttle):
 *   ureport2-stow-desktop-seated-<desk>   the pad set down, back in the Brawler's seat: STOW WORKPAD (E) in the throttle's place
 *   ureport2-stow-desktop-pulse-w-<desk>  W pressed meanwhile: the ship stays, and STOW WORKPAD pulses (held at its height)
 * Then a click on it stows the pad. In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a
 * relay.
 *
 * Usage: start the dev server, then node scripts/brawler-stow-desktop-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-stow-desktop-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: 'touch-1440x900', viewport: { width: 1440, height: 900 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 },
  { name: 'mouse-1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || process.env.SHOT_SCREEN.split(',').includes(x.name))) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('crash', () => { bad++; console.log(`[${name}] the page crashed`) })
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`[${name}] navigated: ${f.url()}`) })
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(4000)
  const dismiss = () => page.evaluate(() => {
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    const chips = [...document.querySelectorAll('div, section, aside')].filter((e) => /^NEW BLUEPRINT/i.test((e.textContent ?? '').trim()) && e.querySelector('button'))
    const chip = chips.sort((a, b) => (a.textContent ?? '').length - (b.textContent ?? '').length)[0]
    for (const b of chip?.querySelectorAll('button') ?? []) if (!(b.textContent ?? '').trim()) b.click()
  })
  await dismiss()
  const slotOf = () => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
  })
  const press = (i) => page.evaluate(async (i) => { (await import('/src/terrain/Hotbar.tsx')).pressSlot(i) }, i)
  const state = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), sh = await import('/src/store/useShip.ts'), d = await import('/src/lib/ships/drive.ts')
    const s = t.terrainSession
    return { seated: sh.useShip.getState().seated?.id ?? null, placed: !!w.useWorkPad.getState().placed, pad: !!w.useWorkPad.getState().pad, frozen: d.shipDrive.frozen, at: s ? t.offsetOf(s, t.headNow()) : null, slot: t.useTerrain.getState().inventory.slot, say: t.useTerrain.getState().message ?? null }
  })
  const bi = await slotOf()
  if (bi < 0) { check(name, 'the Brawler on the bar', false); await ctx.close(); continue }

  // A room round you, over a floor of blocks on one side (a chunk's top faces for the glass to lie on) and air on the
  // other: the pad deploys over both.
  const dug = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const d = (await import('/src/store/useWalk.ts')).walkDown(), a = { x: 0, y: 1, z: 2 }[d.axis]
    const b = [0, 1, 2].filter((i) => i !== a)
    const cell = (u, v, h) => { const c = [at[0], at[1], at[2]]; c[b[0]] += u; c[b[1]] += v; c[a] -= d.dir * h; return c }
    // The chunks round you surveyed first, so their blocks are there to change.
    const keys = new Set()
    for (const u of [-14, 0, 14]) for (const v of [-14, 0, 14]) { const c = cell(u, v, -1); const sl = s.world.slotAtCs(c[0], c[1], c[2]); if (sl && !sl.own) keys.add(sl.key) }
    for (const k of keys) { try { await t.useTerrain.getState().survey(k, { anyReach: true }) } catch {} }
    await new Promise((r) => setTimeout(r, 4000))
    let n = 0
    // Room for the pad (16 x 16 x 16) round the ship whichever way it faces.
    for (let u = -22; u <= 22; u++) for (let v = -22; v <= 22; v++) {
      for (let h = 0; h <= 20; h++) { const c = cell(u, v, h); if (s.world.setCs(c[0], c[1], c[2], 0)) n++ }
      const f = cell(u, v, -1)
      s.world.setCs(f[0], f[1], f[2], v <= 2 ? 1 : 0)
    }
    s.version++
    t.useTerrain.setState({})
    return n
  })
  console.log(`[${name}] dug ${dug}`)
  await press(bi)
  await page.waitForTimeout(6000)
  await dismiss()
  let st = await state()
  check(name, 'seated in the Brawler', st.seated === 'brawler', JSON.stringify(st))
  // At rest in the dug room, E: the pad set down.
  const shipAt = (await state()).at
  await page.keyboard.press('KeyE')
  await page.waitForTimeout(2500)
  st = await state()
  if (!st.placed) {
    console.log(`[${name}] (E set nothing down: ${JSON.stringify(st.say)}; WORK PAD asked directly)`)
    await page.evaluate(async () => { (await import('/src/store/workPadStore.ts')).toggleWorkPad() })
    await page.waitForTimeout(2500)
    st = await state()
  }
  check(name, 'E: out of the seat, on the pad, the ship no longer in hand', !st.seated && st.placed && st.pad && st.slot !== bi, JSON.stringify(st))
  if (!st.placed) { await ctx.close(); continue }
  // Back in its seat: STOW WORKPAD in the throttle's place, and W moves nothing.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts'), wk = await import('/src/store/useWalk.ts')
    const s = t.terrainSession, p = w.useWorkPad.getState().pad
    const c = wp.padCell(p, 8, 0, 12)
    const o = s.world.origin
    wk.placeWalker({ x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) })
  })
  await page.waitForTimeout(800)
  await press(bi)
  await page.waitForTimeout(3500)
  st = await state()
  const parked = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), p = w.useWorkPad.getState().placed; return p ? t.offsetOf(t.terrainSession, p.at) : null })
  check(name, 'its slot on the pad: back in the cockpit, where it stands, frozen', st.seated === 'brawler' && st.frozen && st.placed && JSON.stringify(st.at) === JSON.stringify(parked), `${JSON.stringify(st)} parked ${JSON.stringify(parked)} set down from ${JSON.stringify(shipAt)}`)

  const shot = async (what) => { await page.screenshot({ path: `${OUT}/ureport2-stow-desktop-${what}-${name}.png`, timeout: 90000 }) }
  const touchDesk = opts.hasTouch
  const plate = () => page.evaluate(() => {
    const seen = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none')
    const p = seen('.ship-throttle.is-stow')[0], c = seen('.terrain-shipkeys--stow')[0]
    return { plate: p ? (p.textContent ?? '').replace(/\s+/g, ' ').trim() : null, platePulse: !!p?.classList.contains('is-pulse'), chip: c ? (c.textContent ?? '').replace(/\s+/g, ' ').trim() : null, chipPulse: !!c?.classList.contains('is-pulse'), box: p ? (({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) }))(p.getBoundingClientRect()) : null }
  })
  let pl = await plate()
  check(name, 'seated, the pad out: STOW WORKPAD with E in the throttle\'s place (the plate with a touch screen as well, the chip without), no touch needed, no pulse yet',
    (touchDesk ? /STOW ?WORKPAD ?E/.test(pl.plate ?? '') : pl.plate === null && /STOW WORKPAD ?E$/.test(pl.chip ?? '')) && !pl.platePulse && !pl.chipPulse, JSON.stringify(pl))
  await page.mouse.move(720, 300)
  await shot('seated')
  // W: the ship stays where it is, and the control pulses. Its pulse held at its height for the picture (the software
  // renderer is too slow to catch it mid-flight).
  const before = (await state()).at
  await page.keyboard.press('KeyW')
  await page.evaluate(() => { for (const a of document.getAnimations()) { const t = a.effect?.target; if (t instanceof Element && t.closest('.is-pulse')) { a.pause(); a.currentTime = 140 } } })
  pl = await plate()
  check(name, 'W: STOW WORKPAD pulses (the plate, and the chip where it shows)', (touchDesk ? pl.platePulse : pl.chipPulse) && (pl.plate === null || pl.platePulse) && (pl.chip === null || pl.chipPulse), JSON.stringify(pl))
  await shot('pulse-w')
  await page.evaluate(() => { for (const a of document.getAnimations()) a.play() })
  await page.waitForTimeout(1500)
  const after = (await state()).at
  check(name, 'W moved nothing while the pad is out', JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`)
  // A click on it: stowed, the plate gone (keys and a mouse fly by the chip again).
  const stowSel = touchDesk ? '.ship-throttle.is-stow' : '.terrain-shipkeys--stow'
  await page.locator(stowSel).click().catch(async () => { for (const t of ['pointerdown', 'click']) await page.locator(stowSel).dispatchEvent(t, { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true }) })
  await page.waitForTimeout(1500)
  st = await state()
  pl = await plate()
  check(name, 'clicked: the pad stowed, STOW WORKPAD gone, free to fly', !st.placed && !st.frozen && pl.plate === null && pl.chip === null, JSON.stringify({ st, pl }))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
