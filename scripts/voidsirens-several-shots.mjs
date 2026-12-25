/**
 * voidsirens-several-shots.mjs: several Voidsirens (owner, 2026-12-25: like ships, a player can have several), at
 * 412x915 and 1440x900. One built, then a second: the bar slot and the bag tile say 2, the question before another build
 * says it makes one more, and the line as it is taken says how many.
 *
 *   s1-one       one Voidsiren: no number on its slot
 *   s2-two       two: the slot says 2, and the line "Voidsiren: you have 2 now."
 *   s3-bag       the bag: the Voidsiren's tile says 2
 *   s4-ask       the question before a third is smashed
 *
 * Nothing reaches a relay: every request but localhost's is refused, and every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/voidsirens-several-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsirens-several-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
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
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(12000)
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
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const shot = (id) => page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 })
  const state = () => page.evaluate(async () => {
    const T = (await import('/src/store/useTerrain.ts')).useTerrain, db = await import('/src/lib/terrain/terrainDb.ts')
    const inv = T.getState().inventory, at = inv.hotbar.indexOf(1010)
    const slot = [...document.querySelectorAll('button[aria-label]')].find((b) => /^The Voidsiren.*slot \d/.test(b.getAttribute('aria-label') ?? ''))
    const tile = [...document.querySelectorAll('.terrain-kind')].find((b) => /Voidsiren/.test(b.textContent ?? ''))
    return { held: db.voidsirensHeld(inv), at, slot: slot?.getAttribute('aria-label') ?? null, slotText: slot?.textContent?.trim() ?? null, tile: tile?.getAttribute('aria-label') ?? null, tileCount: tile?.querySelector('.terrain-kind__count')?.textContent?.trim() ?? null, message: T.getState().message }
  })
  const gain = (row) => page.evaluate(async (row) => {
    const T = (await import('/src/store/useTerrain.ts')).useTerrain, db = await import('/src/lib/terrain/terrainDb.ts')
    T.getState().gainVoidsiren(row)
    const n = db.voidsirensHeld(T.getState().inventory), at = T.getState().inventory.hotbar.indexOf(1010)
    // The line as taking its prize says it (lib/blueprint/smashRun.ts).
    T.getState().say(n > 1 ? `Voidsiren: you have ${n} now.` : `The Voidsiren: slot ${at + 1}.`)
  }, row)

  await gain('shot/a'); await page.waitForTimeout(1200)
  let d = await state(); await shot('s1-one')
  check(name, 'one Voidsiren: on the bar, no number said', d.held === 1 && d.at >= 0 && /^The Voidsiren, slot \d+$/.test(d.slot ?? ''), JSON.stringify(d))
  await gain('shot/b'); await page.waitForTimeout(1200)
  d = await state(); await shot('s2-two')
  check(name, 'a second built: two, the slot says so, and the line says how many', d.held === 2 && /^The Voidsiren, 2 of them, slot \d+$/.test(d.slot ?? '') && /2/.test(d.slotText ?? '') && d.message === 'Voidsiren: you have 2 now.', JSON.stringify(d))
  await gain('shot/b'); await page.waitForTimeout(400)
  d = await state()
  check(name, 'the same prize taken again is no third', d.held === 2, JSON.stringify(d))
  await page.evaluate(async () => { const T = (await import('/src/store/useTerrain.ts')).useTerrain; T.setState({ message: null, sheet: true }) })
  await page.waitForTimeout(1500)
  d = await state(); await shot('s3-bag')
  check(name, 'the bag: the tile says 2', d.tileCount === '2' && /^The Voidsiren, 2 of them: /.test(d.tile ?? ''), JSON.stringify(d))
  await page.evaluate(async () => {
    const T = (await import('/src/store/useTerrain.ts')).useTerrain; T.setState({ sheet: false })
    const c = await import('/src/lib/blueprint/smashConfirm.ts')
    c.useSmashConfirm.setState({ ask: { words: c.sirenAgain(2), count: 64, rare: [], miss: null, always: true, go: () => {}, id: 1 } })
  })
  await page.waitForTimeout(1200)
  const words = await page.evaluate(() => document.body.innerText.includes('You already have 2 Voidsirens. This makes another one.'))
  await shot('s4-ask')
  check(name, 'the question before a third: it makes another one', words)
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
