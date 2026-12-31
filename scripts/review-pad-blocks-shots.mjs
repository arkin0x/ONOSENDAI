/**
 * review-pad-blocks-shots.mjs: the WORK PAD's blocks (scene/PadBlocks.tsx) before and after they were drawn one mesh a
 * kind (review of 2026-12-29, finding 5), to compare the look. A pad set down in flight, then a few blocks of several
 * kinds built on it, seen first person at a grazing look and from behind and above. PHASE names the pictures
 * (review-pad-blocks-<PHASE>-<view>-<screen>.png); SHOT_SCREEN picks one screen. In LOCAL with a throwaway key; every
 * socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then PHASE=before node scripts/review-pad-blocks-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/review-pad-blocks'
const PHASE = process.env.PHASE ?? 'after'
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
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/review-pad-blocks-${PHASE}-${what}-${name}.png`, timeout: 90000 }) }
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

  // Blocks of several kinds on it: a wall, a stack, a few lone ones, a crafted piece among them.
  const built = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts')
    const p = w.useWorkPad.getState().pad, placed = w.useWorkPad.getState().placed
    if (!p || !placed) return 'no pad'
    const inv = t.useTerrain.getState().inventory
    let l = inv.pads?.[placed.kind] ?? null
    const at = []
    for (let u = 2; u <= 6; u++) for (let h = 0; h <= 2; h++) at.push([u, h, 3, 1 + ((u + h) % 3)])
    for (let h = 0; h <= 3; h++) at.push([10, h, 10, 4])
    for (const [u, v, id] of [[12, 12, 5], [12, 13, 6], [13, 12, 7], [4, 11, 8], [6, 12, 9]]) at.push([u, 0, v, id])
    for (const [u, h, v, id] of at) l = wp.layoutWith(l, u, h, v, id, Date.now())
    t.useTerrain.setState({ inventory: { ...inv, pads: { ...inv.pads, [placed.kind]: l } } })
    w.refreshPad()
    return wp.layoutCount(l)
  })
  await page.waitForTimeout(1500)
  const drawn = await page.evaluate(async () => (await import('/src/scene/PadBlocks.tsx')).padBlocksDrawn.n)
  check(name, 'the pad\'s blocks are drawn', drawn === built, `${drawn} of ${built}`)
  await shot('first')
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 40 * innerWidth / 1440) })
  await page.waitForTimeout(2000)
  await shot('grazing')
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).openFollow(); (await import('/src/store/followView.ts')).zoomFollow(1) })
  await page.waitForTimeout(1000)
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 200 * innerWidth / 1440) })
  await page.waitForTimeout(2500)
  await shot('above')
  await page.evaluate(async () => { (await import('/src/store/followView.ts')).closeFollow() })
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
