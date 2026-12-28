/**
 * target-chip-shots.mjs: the HUD target's chip (owner, 2026-12-28: "if you have a target set, we need a small chip in the
 * hud that simply lets you cancel your target. it should have the orange target icon. tap it to cancel your target"), in
 * pictures at 360x800, 390x844, 915x412 and 1440x900, walking and in the Sailfin: with no target, with a target set and
 * its chip, and after a tap on the chip. Each time it checks that the chip is there only with a target, stands right of
 * the fold arrow, covers none of the compass, the hotbar, the pad or the ship's controls, that nothing else in the stack
 * moved as it came and went, and that the tap took the target, its marker and the ship's pointer off.
 *
 * The target is a copy of the nearest real small wild well, set down ahead of you with every element the same (as
 * `?wildnear=1` does): no real place is shown. In LOCAL with a throwaway key; every socket is answered here and every
 * other host is blocked. Nothing is signed or published.
 *
 * Usage: start the dev server, then node scripts/target-chip-shots.mjs [http://localhost:5173/] [out dir]
 * ONLY=390x844 for one size.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5173/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/target-chip-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '360x800', viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '915x412', viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

/** What the page shows of the chip and its neighbours: boxes, rounded, and what the chip covers. */
const read = () => {
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null }
  const chip = document.querySelector('.targetchip')
  const c = box(chip)
  const stays = {}
  for (const [k, sel] of Object.entries({ next: '.nextchip', arrow: '.chipfold', row: '.statusrow', notices: '.instruments__group--status', compass: '.compassdock' })) stays[k] = box(document.querySelector(sel))
  const avoid = ['.compassdock', '.terraindock', '.touchpad', '.walkside', '.terrain-tools', '.terrain-crosshair', '.ship-refuel', '.ship-throttle', '.hudpad .touchpad', '[class*="hotbar"]', '.planechip']
  const covers = []
  if (c) for (const sel of avoid) for (const el of document.querySelectorAll(sel)) { const b = box(el); if (b && c[0] < b[2] && b[0] < c[2] && c[1] < b[3] && b[1] < c[3]) covers.push(sel) }
  const arrow = document.querySelector('.chipfold')
  return {
    chip: c,
    afterArrow: !!chip && !!arrow && chip.closest('.foldrow') === arrow.closest('.foldrow') && arrow.compareDocumentPosition(chip) === Node.DOCUMENT_POSITION_FOLLOWING,
    icon: !!chip?.querySelector('svg.lucide-crosshair'),
    iconColor: chip ? getComputedStyle(chip).color : null,
    words: chip ? chip.textContent.trim() : null,
    marker: !!document.querySelector('.target[data-target="starred-well"]'),
    stays, covers,
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&wildwells=1`)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
  await page.waitForTimeout(2000)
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
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const shot = async (id) => { await page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 }) }

  // The wild wells' clock held, and a copy of the nearest real small wild well set down ahead of you: the target.
  const made = await page.evaluate(async () => {
    const clk = await import('/src/store/wildClock.ts')
    const t0 = Date.now()
    clk.setWildClockForTest(() => t0)
    const W = await import('/src/lib/wildWells/wildWells.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const h = cs.position
    const real = W.nearestSmall(h.x, h.y, h.z, cs.plane, t0, 8)
    if (!real) return null
    const { forward: f, right: r } = walkLookDirection()
    const d = real.reach * 0.42
    const at = (k) => BigInt(Math.round(d * (f[k] + 0.3 * r[k]) + (k === 'y' ? d * 0.18 : 0)))
    const near = W.recentred(real, h.x + at('x'), h.y + at('y'), h.z + at('z'), t0)
    window.__near = near
    const ww = (await import('/src/store/useWildWells.ts')).useWildWells
    ww.setState({ wells: [...ww.getState().wells, near] })
    return near.id
  })
  check(name, 'a wild well set down ahead', !!made, String(made))
  if (!made) { await ctx.close(); continue }
  await page.waitForTimeout(2500)
  const target = () => page.evaluate(async () => { const sc = await import('/src/store/starredChunks.ts'); const w = window.__near; sc.setWellTarget({ kind: 'wild', id: w.id, well: w }, true) })
  const stored = () => page.evaluate(async () => { const s = (await import('/src/store/starredChunks.ts')).useStarredChunks.getState(); return { well: s.well?.id ?? null, place: s.place, hud: !!s.guide?.hud } })
  // The ship's pointer as a ship reads it (lib/ships/look/senses.ts targetWay): twice, a few frames apart, with one memory,
  // so a record the projector no longer writes (a target taken off) reads as gone, as it does to the ship.
  const pointer = () => page.evaluate(async () => {
    const { targetWay } = await import('/src/lib/ships/look/senses.ts')
    const { targetScreens } = await import('/src/lib/targets.ts')
    const last = new Map()
    targetWay(targetScreens, last)
    await new Promise((r) => setTimeout(r, 400))
    return targetWay(targetScreens, last)
  })

  const round = async (where, inShip) => {
    const none = await page.evaluate(read)
    await shot(`${where}-1-no-target`)
    check(name, `${where}: no target, no chip`, none.chip === null && !none.marker, JSON.stringify(none))
    await target()
    await page.waitForTimeout(1800)
    const on = await page.evaluate(read)
    await shot(`${where}-2-target-and-chip`)
    check(name, `${where}: a target set, the chip right of the fold arrow with the gold Crosshair and no words`, !!on.chip && on.afterArrow && on.icon && on.words === '' && on.iconColor === 'rgb(255, 207, 74)' && on.marker, JSON.stringify(on))
    check(name, `${where}: the chip covers none of the compass, the hotbar, the pad or the ship's controls`, on.covers.length === 0, JSON.stringify(on.covers))
    check(name, `${where}: nothing else in the stack moved as it came`, same(none.stays, on.stays), JSON.stringify({ before: none.stays, with: on.stays }))
    if (inShip) check(name, `${where}: the ship's pointer reads the target`, !!(await pointer()), '')
    const box = await page.locator('.targetchip').boundingBox()
    if (box) { if (screen.hasTouch) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2) }
    await page.waitForTimeout(1500)
    const off = await page.evaluate(read)
    const st = await stored()
    await shot(`${where}-3-after-tap`)
    check(name, `${where}: a tap took the target off, the chip and the marker with it`, !!box && off.chip === null && !off.marker && st.well === null && !st.hud && st.place === null, JSON.stringify({ off, st }))
    check(name, `${where}: nothing else in the stack moved as it went`, same(none.stays, off.stays), JSON.stringify({ before: none.stays, after: off.stays }))
    if (inShip) { await page.waitForTimeout(500); check(name, `${where}: the ship's pointer gone`, (await pointer()) === null, '') }
  }

  await round('walk', false)

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 3000))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check(name, 'seated in the Sailfin', sat === 'sailfin', sat)
  if (sat === 'sailfin') { await page.waitForTimeout(1500); await round('sailfin', true) }
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
