/**
 * brawler-workpad-shots.mjs: the Brawler's WORK PAD as reworked (owner, 2026-12-29), on a device with nothing set up
 * but `?ship=1&swarm=1` (preview grants):
 *   wp-deploy-first   set down in flight, first person: you on the pad behind the ship, looking at it
 *   wp-deploy-third   the same from behind you (VIEW)
 *   wp-stow-control   back in its seat: the throttle is STOW WORKPAD (E); W does not move the ship
 *   wp-teleport       walked out of its area, its slot again: the pad stowed, the ship where you are
 *   wp-no-tearing     the glass over blocks of a chunk, at a low grazing look
 *   wp-guards-close   a guard rail close up, its hologram
 *   wp-guards-pad     the pad and its guards from above, a few blocks built on it
 * SHOT_SCREEN picks one screen (390x844 or 1440x900). In LOCAL with a throwaway key; every socket is answered here, so
 * nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-workpad-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-wp-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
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
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/wp-${what}-${name}.png`, timeout: 90000 }) }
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
    for (let u = -16; u <= 30; u++) for (let v = -16; v <= 16; v++) {
      for (let h = 0; h <= 8; h++) { const c = cell(u, v, h); if (s.world.setCs(c[0], c[1], c[2], 0)) n++ }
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
  // On a phone the WORK PAD is in UTILITY (splitMenu.ts UTILITY_MENU, up and to the left): opened before flying, so
  // the short flight stays inside the dug room.
  if (opts.hasTouch) { await page.locator('.terrain-tools--weapon .terrain-act--utility').tap().catch(() => undefined); await page.waitForTimeout(600) }
  // Flying: a little forward thrust, then the pad set down in flight.
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).setThrottle(1) })
  await page.waitForTimeout(350)
  const shipAt = (await state()).at
  if (opts.hasTouch) await page.locator('.terrain-tools--weapon .terrain-act--pad').tap().catch(async () => page.evaluate(async () => { (await import('/src/store/workPadStore.ts')).toggleWorkPad() }))
  else await page.keyboard.press('KeyE')
  await page.waitForTimeout(2500)
  st = await state()
  check(name, 'set down in flight: out of the seat, on the pad, the ship no longer in hand', !st.seated && st.placed && st.pad && st.slot !== bi, JSON.stringify(st))
  await shot('deploy-first')
  // From behind you.
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow() })
  await page.waitForTimeout(2500)
  await shot('deploy-third')
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).closeFollow() })
  await page.waitForTimeout(1200)

  // Build a few blocks on it, then look over its far edge at a grazing angle: the glass over the blocks under it.
  const built = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts')
    const p = w.useWorkPad.getState().pad, placed = w.useWorkPad.getState().placed
    if (!p || !placed) return 'no pad'
    const inv = t.useTerrain.getState().inventory
    let l = inv.pads?.[placed.kind] ?? null
    for (const [u, h, v, id] of [[2, 0, 2, 1], [3, 0, 2, 1], [2, 1, 2, 1], [12, 0, 12, 4], [12, 0, 13, 4], [13, 0, 12, 4]]) l = wp.layoutWith(l, u, h, v, id, Date.now())
    t.useTerrain.setState({ inventory: { ...inv, pads: { ...inv.pads, [placed.kind]: l } } })
    w.refreshPad()
    return wp.layoutCount(l)
  })
  await page.waitForTimeout(1200)
  const drawn = await page.evaluate(async () => (await import('/src/scene/PadBlocks.tsx')).padBlocksDrawn.n)
  check(name, 'the pad\'s blocks are drawn', drawn === built, `${drawn} of ${built}`)
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 40 * innerWidth / 1440) })
  await page.waitForTimeout(2000)
  await shot('no-tearing')

  // A guard close up: stood by the rim, looking along it.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts'), wk = await import('/src/store/useWalk.ts'), lk = await import('/src/lib/walkLook.ts')
    const s = t.terrainSession, p = w.useWorkPad.getState().pad
    const c = wp.padCell(p, 7, 0, 13)
    const o = s.world.origin
    wk.placeWalker({ x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) })
    const d = wp.padAxes(p.down), f = { x: 0, y: 0, z: 0 }
    f[['x', 'y', 'z'][d.b]] = 0.35
    f[['x', 'y', 'z'][d.c]] = 1
    lk.faceWalkToward(f)
  })
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 90 * innerWidth / 1440) })
  await page.waitForTimeout(1500)
  await shot('guards-close')
  // The whole pad from above, behind you.
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow(); (await import('/src/store/followView.ts')).zoomFollow(1) })
  await page.waitForTimeout(1000)
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 200 * innerWidth / 1440) })
  await page.waitForTimeout(2500)
  await shot('guards-pad')
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).closeFollow() })
  await page.waitForTimeout(800)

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
  const stowWords = await page.evaluate(() => [...document.querySelectorAll('.ship-throttle.is-stow, .terrain-shipkeys--stow')].filter((e) => e.getClientRects().length).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()))
  check(name, 'the throttle is STOW WORKPAD with E', stowWords.some((w) => /STOW/.test(w) && /WORKPAD/.test(w) && /E/.test(w)), JSON.stringify(stowWords))
  const before = (await state()).at
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW')
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).throttleUp() })
  await page.waitForTimeout(1500)
  const after = (await state()).at
  check(name, 'W moves nothing while the pad is out', JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`)
  await shot('stow-control')
  // STOW: the throttle is back.
  const stow = page.locator('.ship-throttle.is-stow, .terrain-shipkeys--stow').first()
  if (opts.hasTouch) await stow.tap().catch(() => undefined); else await stow.click().catch(() => undefined)
  await page.waitForTimeout(1500)
  st = await state()
  const lever = await page.evaluate(() => [...document.querySelectorAll('.ship-throttle:not(.is-stow), .terrain-shipkeys:not(.terrain-shipkeys--stow)')].some((e) => e.getClientRects().length))
  check(name, 'stowed: the pad gone, the throttle back, free to fly', !st.placed && !st.frozen && lever, JSON.stringify(st))

  // Walked away: set down again, out of the seat, off its area; its slot again brings it to you.
  await page.keyboard.press('KeyE').catch(() => undefined)
  if (opts.hasTouch) await page.evaluate(async () => { if (!(await import('/src/store/workPadStore.ts')).useWorkPad.getState().placed) (await import('/src/store/workPadStore.ts')).toggleWorkPad() })
  await page.waitForTimeout(2000)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), wk = await import('/src/store/useWalk.ts'), d = (await import('/src/store/useWalk.ts')).walkDown()
    const s = t.terrainSession, at = t.offsetOf(s, t.headNow())
    const a = { x: 0, y: 1, z: 2 }[d.axis], b = [0, 1, 2].filter((i) => i !== a)
    const c = [...at]; c[b[0]] += 26
    const o = s.world.origin
    wk.placeWalker({ x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) })
  })
  await page.waitForTimeout(2500)
  const away = await state()
  const onArea = await page.evaluate(async () => (await import('/src/store/workPadStore.ts')).onPadArea())
  check(name, 'walked off its area: the ship and pad stay', away.placed && !onArea && !away.seated, JSON.stringify(away))
  await press(bi)
  await page.waitForTimeout(4000)
  st = await state()
  check(name, 'its slot then: the pad stowed, the ship where you are, in its seat', st.seated === 'brawler' && !st.placed && !st.frozen, JSON.stringify(st))
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow() })
  await page.waitForTimeout(2500)
  await shot('teleport')
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).closeFollow() })
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
