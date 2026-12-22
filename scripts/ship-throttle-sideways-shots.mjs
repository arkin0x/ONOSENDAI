/**
 * ship-throttle-sideways-shots.mjs: the throttle's lever on a phone on its side (844x390, 667x375, 667x331) with one,
 * two and three chips at the top left: the lever never lies on a chip it has the room to stand under, and says where
 * it cannot (its shortest still taller than the room). In LOCAL with a throwaway key; every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/ship-throttle-sideways-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-throttle-sideways-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '844x390', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '667x375', viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '667x331', viewport: { width: 667, height: 331 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, only: _only, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  /** The app in GO with the granted ships, at `query`. */
  const start = async (query) => {
    const page = await ctx.newPage()
    page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
    page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
    await page.goto(`${URL}${query}`)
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
    await page.evaluate(async () => {
      ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
      ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
      const t = await import('/src/store/useTerrain.ts')
      if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
      await t.syncTerrain()
      ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    })
    await page.waitForTimeout(5000)
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
    return page
  }
  const press = (page) => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
    if (i < 0) return -1
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return i
  })
  const page = await start('?ship=1')
  check(name, 'seated in the Sailfin', (await press(page)) >= 0 && await page.evaluate(async () => !!(await import('/src/store/useShip.ts')).useShip.getState().seated))
  /** `n` chips at the top left: the status row always, then `n - 1` notices. */
  const chips = (n) => page.evaluate(async (n) => {
    const { useNotices } = await import('/src/hud/NoticeLine.tsx')
    const items = {}
    const some = Object.values(useNotices.getState().items)[0]
    for (let i = 0; i < n - 1; i++) items[`probe-${i}`] = { ...(some ?? {}), words: i === 0 ? 'HYPERSPACE RETRYING' : 'CHAIN SAVED', label: 'A notice for the picture', tone: i === 0 ? 'warn' : 'info', Icon: some?.Icon ?? (() => null), press: () => {}, rank: 15 + i, kind: `probe-${i}` }
    useNotices.setState({ items })
  }, n)
  const where = () => page.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) } }
    const t = document.querySelector('.ship-throttle'); if (!t) return null
    const me = box(t)
    const over = [...document.querySelectorAll('.statusrow, .hudnotices__first')].map(box).filter((r) => r.right > r.left && r.bottom > r.top && r.right > me.left + 14 && r.left < me.right - 14 && r.top < me.bottom)
    const handle = document.querySelector('.ship-throttle__handle')
    return { throttle: me, chips: over, lowest: over.length ? Math.max(...over.map((r) => r.bottom)) : null, handle: handle ? { w: Math.round(handle.getBoundingClientRect().width), h: Math.round(handle.getBoundingClientRect().height) } : null }
  })
  for (const n of [1, 2, 3]) {
    await chips(n); await page.waitForTimeout(1500)
    const w = await where()
    await page.screenshot({ path: `${OUT}/t-${n}-chips-${name}.png`, timeout: 90000 })
    if (!w) { check(name, `${n} chips: a throttle on the page`, false); continue }
    const high = w.throttle.bottom - w.throttle.top, gap = w.lowest === null ? null : w.throttle.top - w.lowest
    console.log(`[${name}] ${n} chips: ${w.chips.length} over the lever, lowest ends at ${w.lowest}; the lever ${w.throttle.top} to ${w.throttle.bottom} (${high} px), ${gap} px under the lowest chip; handle ${JSON.stringify(w.handle)}`)
    check(name, `${n} chips: the handle keeps its size`, !!w.handle && w.handle.w === 56 && w.handle.h === 22, JSON.stringify(w.handle))
    // Clear of the lowest chip, or as short as it gets where there is not the room.
    check(name, `${n} chips: the lever stands under the lowest chip, or is as short as it gets`, gap === null || gap >= 3 || high <= 119, `${gap} px, ${high} px high`)
    if (gap !== null && gap < 3) console.log(`[${name}] ${n} chips: NOT THE ROOM: the lever at its shortest still lies ${-gap} px on the lowest chip`)
  }
  // The "+1" list opened (three chips are up): a panel laid over what is under it, and the lever does not move for it.
  const before = await where()
  await page.locator('.hudnotices__more').tap(); await page.waitForTimeout(1500)
  const open = await page.evaluate(() => !!document.querySelector('.hudnotices__rest'))
  const after = await where()
  await page.screenshot({ path: `${OUT}/t-list-open-${name}.png`, timeout: 90000 })
  check(name, 'the "+1" list opens', open)
  check(name, 'with the list open the lever is exactly where it was', !!before && !!after && before.throttle.top === after.throttle.top && before.throttle.bottom === after.throttle.bottom, `${before?.throttle.top} to ${after?.throttle.top}`)
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
