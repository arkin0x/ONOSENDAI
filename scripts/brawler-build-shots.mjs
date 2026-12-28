/**
 * brawler-build-shots.mjs: the Brawler at 390x844 with a finger and 1440x900 with a mouse, on a device with nothing set
 * up but `?ship=1&swarm=1&salvage=2` (every ship, a swarm pod and its Salvage II, all preview grants):
 *   brawler-seat      in its seat with WEAPON opened: the hex launchers high at the edges, their Salvage rings turning
 *   brawler-outside   VIEW: from behind, cruising, FIRE held (the gatling's barrels turning)
 * It checks what it sees (which ship, its top speed, WEAPON with FIRE and LAUNCH, no UTILITY or SURVEY).
 * With `icon` it first draws the hotbar picture (scripts/brawler-icon.entry.ts) into src/lib/ships/brawler/brawler.png
 * and the two engine previews (brawler-engine-idle.wav, brawler-engine-thrust.wav) into the out dir.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-build-shots.mjs [http://localhost:5311/] [out dir] [icon]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-shots'
const ICON = process.argv[4] === 'icon'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

if (ICON) {
  const PREAMBLE = '<script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script>'
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.error('icon pageerror', e.message) })
  await page.route(`${URL}__brawler-icon?*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>${PREAMBLE}<script type="module" src="/scripts/brawler-icon.entry.ts"></script></body></html>` }))
  await page.goto(`${URL}__brawler-icon?x=1`)
  await page.waitForFunction(() => typeof window.__thrust === 'string' || window.__err, null, { timeout: 150_000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { bad++; console.log('icon error', err) } else {
    const got = await page.evaluate(() => ({ icon: window.__icon, idle: window.__idle, thrust: window.__thrust }))
    writeFileSync('src/lib/ships/brawler/brawler.png', Buffer.from(got.icon.slice(got.icon.indexOf(',') + 1), 'base64'))
    writeFileSync(`${OUT}/brawler-engine-idle.wav`, Buffer.from(got.idle, 'base64'))
    writeFileSync(`${OUT}/brawler-engine-thrust.wav`, Buffer.from(got.thrust, 'base64'))
    console.log('wrote the icon and both engine previews')
  }
  await ctx.close()
}

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS) {
  const { name, ...opts } = screen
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
  await page.goto(`${URL}?ship=1&swarm=1&salvage=2`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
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

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'not on the bar'
    const img = document.querySelectorAll('.terrain-slot--ship img')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${(await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'} pictures:${[...img].map((x) => x.naturalWidth).join(',')}`
  })
  check(name, 'seated in the Brawler', sat.startsWith('brawler'), sat)
  // WEAPON opens with a tap, or a click (it stays with a mouse, its holds carrying their keys).
  const weapon = page.locator('.terrain-tools--weapon .terrain-act--weapon')
  if (opts.hasTouch) await weapon.tap(); else await weapon.click()
  await page.waitForTimeout(2500)
  const seat = await page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const tools = document.querySelector('.terrain-tools--weapon')
    const words = [...(tools?.querySelectorAll('button') ?? [])].filter((b) => b.getClientRects().length).map((b) => (b.textContent ?? '').trim())
    const launch = tools?.querySelector('.terrain-act--launch')
    const shown = [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => (b.textContent ?? '').trim())
    const pod = (await import('/src/store/useSeatWeapon.ts')).seatPod
    const rings = []
    window.__scene?.traverse((o) => { if (/^brawler-ring/.test(o.name)) rings.push(`${o.name}:${o.visible ? 1 : 0}`) })
    return { pod: { ...pod }, rings, kind: f.kind, top: f.top, words, launchOff: launch?.getAttribute('aria-disabled') ?? null, stray: shown.filter((w) => /UTILITY|SURVEY|GATHER/.test(w)) }
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}/brawler-seat-${name}.png`, timeout: 90000 })
  console.log(`[${name}] seat: ${JSON.stringify(seat)}`)
  check(name, 'its own speeds: the afterburner 24', seat.kind === 'brawler' && seat.top === 24, JSON.stringify(seat))
  check(name, 'WEAPON opens FIRE and LAUNCH, LAUNCH ready with the pod', seat.words.some((w) => w.startsWith('WEAPON')) && seat.words.some((w) => w.startsWith('FIRE')) && seat.words.some((w) => w.startsWith('LAUNCH')) && seat.launchOff === null, JSON.stringify(seat.words))
  check(name, 'no UTILITY, SURVEY or GATHER button shows in the seat', seat.stray.length === 0, JSON.stringify(seat.stray))

  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).setThrottle(2) })
  await page.waitForTimeout(3000)
  const viewAt = await page.evaluate(() => {
    const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = e?.getBoundingClientRect()
    return b ? [b.left + b.width / 2, b.top + b.height / 2] : null
  })
  if (opts.hasTouch && viewAt) await page.touchscreen.tap(viewAt[0], viewAt[1]); else await page.keyboard.press('KeyV')
  await page.waitForTimeout(1500)
  const held = await page.evaluate(async () => {
    const w = await import('/src/store/useSeatWeapon.ts'), g = w.seatGun
    w.holdFire()
    const at = { has: w.seatHas('fire'), since: w.useSeatGun.getState().since, held: g.held }
    await new Promise((r) => setTimeout(r, 1000))
    return { ...at, after: { held: g.held, speed: g.speed, at: g.at, now: performance.now() } }
  })
  console.log(`[${name}] fire: ${JSON.stringify(held)}`)
  await page.waitForTimeout(1600)
  const out = await page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const fv = (await import('/src/store/followView.ts')).useFollowView.getState()
    const g = (await import('/src/store/useSeatWeapon.ts')).seatGun
    return { kind: f.kind, step: f.step, speed: Math.round(f.speed * 10) / 10, outside: fv.outside, gun: Math.round(g.speed * 100) / 100 }
  })
  await page.screenshot({ path: `${OUT}/brawler-outside-${name}.png`, timeout: 90000 })
  console.log(`[${name}] outside: ${JSON.stringify(out)}`)
  check(name, 'VIEW shows the Brawler from outside, cruising, the gatling spun up', out.outside === true && out.kind === 'brawler' && out.step === 2 && out.gun > 0.3, JSON.stringify(out))
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
