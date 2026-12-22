// What the time of sitting down in a ship and of the first VIEW goes on. A throwaway branch's script, never merged.

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
if (!process.env.CI) process.exit(2)
const URL = process.argv[2], OUT = process.argv[3], PHONE = true, SHIP = Number(process.env.SHIP ?? 1101)
mkdirSync(OUT, { recursive: true })
let bad = 0
if (process.env.BEFORE === '1') { for (const f of readdirSync('scripts/before')) writeFileSync(f.replace(/\.txt$/, '').replaceAll('~', '/'), readFileSync(`scripts/before/${f}`)); await new Promise((r) => setTimeout(r, 3000)) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const rate of (process.env.RATES ?? '1,4,6').split(',').map(Number)) {
  const ctx = await browser.newContext(PHONE ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, false, 'blocked: shots'])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|WebGL/i.test(m.text())) console.log(`console: ${m.text().slice(0, 400)}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ }
    // The page's clock, held once asked.
    const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window)
    const c = { held: false, now: 0, id: 1e9, q: new Map() }
    performance.now = () => (c.held ? c.now : real())
    window.requestAnimationFrame = (f) => { if (!c.held) return raf(f); c.q.set(++c.id, f); return c.id }
    window.cancelAnimationFrame = (id) => { if (!c.q.delete(id)) caf(id) }
    window.__hold = () => { if (!c.held) { c.now = real(); c.held = true } }
    // The frame already asked of the browser comes when it can: until it has, there is nothing to tick.
    window.__held = async () => { while (c.q.size === 0) await new Promise((r) => setTimeout(r, 50)) }
    window.__tick = (ms) => { c.now += ms; if (!c.held) return 0; const q = [...c.q.values()]; c.q.clear(); for (const f of q) f(c.now); return q.length }
  }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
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
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  })
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const cdp = await ctx.newCDPSession(page)
  await page.evaluate(() => { window.__long = []; const ch = new MessageChannel(); let last = performance.now(); ch.port1.onmessage = () => { const t = performance.now(); if (t - last > 2) window.__long.push([last, t - last]); last = t; ch.port2.postMessage(0) }; ch.port2.postMessage(0); window.__gl.render = () => {} })
  await page.waitForTimeout(3000)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
  const spent = async (label, act) => {
    await page.evaluate(() => { window.__long.length = 0 }); await cdp.send('Profiler.start')
    const said = await act(); await page.waitForTimeout(4000)
    const { profile } = await cdp.send('Profiler.stop')
    const long = await page.evaluate(() => window.__long.map((x) => +x[1].toFixed(1)).sort((a, b) => b - a).slice(0, 5))
    const by = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map(), self = new Map(), total = new Map(), own = new Map()
    for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id)
    profile.samples.forEach((id, k) => self.set(id, (self.get(id) ?? 0) + profile.timeDeltas[k] / 1000))
    const name = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.replace(/^.*?\/(src|node_modules)\//, '').replace(/\?.*$/, '')}:${n.callFrame.lineNumber}`
    for (const [id, ms] of self) { const seen = new Set(), n0 = by.get(id); own.set(name(n0), (own.get(name(n0)) ?? 0) + ms); for (let k = id; k !== undefined; k = up.get(k)) { const w = name(by.get(k)); if (!seen.has(w)) { seen.add(w); total.set(w, (total.get(w) ?? 0) + ms) } } }
    const top = (m, n, f) => [...m].filter(([w]) => f(w)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w, ms]) => `   ${ms.toFixed(1)} ms  ${w}`).join('\n')
    console.log(`\nSPENT ${SHIP} ${rate}x, ${label}: ${said}; longest ${long.join(', ')}\n  with what they call, ships and scene only\n${top(total, 32, (w) => /lib\/ships|scene\/ships|ShipCockpitLayer|Avatar\.tsx|useShip|Hotbar|shipFuel|sound|voice|audio/i.test(w))}\n  by themselves\n${top(own, 24, (w) => !/^\((idle|program)\)/.test(w))}`)
  }
  await page.evaluate(async () => { await import('/src/terrain/Hotbar.tsx'); await import('/src/store/viewToggle.ts'); await import('/src/store/useShip.ts'); await import('/src/lib/ships/outside.ts') })
  await spent('sitting down', () => page.evaluate(async (SHIP) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, i = t.getState().inventory.hotbar.indexOf(SHIP)
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'NOT SEATED'
  }, SHIP))
  const sit = () => page.evaluate(async (SHIP) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; (await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(SHIP)); return `${(await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'on foot'}` }, SHIP)
  await spent('first VIEW', () => page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView(); return 'ok' }))
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await page.waitForTimeout(1500)
  console.log('up', await sit()); await page.waitForTimeout(1500)
  await spent('sitting down again', sit)
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
