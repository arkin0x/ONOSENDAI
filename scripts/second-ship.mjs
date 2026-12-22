// How long the page stands still when you sit down in a ship, on the first VIEW, and as a well comes up. A throwaway branch's script, never merged.
// SHIP=1101|1100  BEFORE=1 (as at 8be5a9374)  RATES=1,4,6 (how many times slower the processor is). The scene is not drawn: software drawing would hide it all.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
if (!process.env.CI) process.exit(2)
const URL = process.argv[2], OUT = process.argv[3], PHONE = true, SHIP = Number(process.env.SHIP ?? 1101)
mkdirSync(OUT, { recursive: true })
let bad = 0
if (process.env.BEFORE === '1') { for (const f of readdirSync('scripts/before2')) writeFileSync(f.replace(/\.txt$/, '').replaceAll('~', '/'), readFileSync(`scripts/before2/${f}`)); await new Promise((r) => setTimeout(r, 3000)) }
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
  await page.addInitScript(([pk, ns, WORKER_SLOW]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ }
    // The ships' worker takes `slow` times as long, as on a phone: slowing the page's processor leaves workers alone.
    const Real = window.Worker, slow = Number(WORKER_SLOW); window.__parts = []
    window.Worker = class extends Real {
      constructor(u, o) { super(u, o); this.ships = /ships\.worker/.test(String(u)); this.real = 0; this.told = 0 }
      postMessage(m, t) { if (this.ships) this.sent = performance.now(); super.postMessage(m, t) }
      set onmessage(f) {
        if (!this.ships) { super.onmessage = f; return }
        super.onmessage = (e) => { const now = performance.now(), took = now - Math.max(this.real, this.sent); this.real = now; this.told = Math.max(this.told, this.sent) + took * slow; setTimeout(() => { const d = e.data; window.__parts.push([performance.now(), d === null ? 'end' : 'sky' in d ? 'sky' : `${d.id} ${d.view}`]); f(e) }, Math.max(0, this.told - now)) }
      }
    }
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
  }, [pk, ns, rate])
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
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  // Into WALK, and straight down in the ship, both being on the bar: how long until its cockpit is in the scene.
  const said = await page.evaluate(async (SHIP) => {
    const R = await import('/src/lib/ships/ready.ts')
    const [pad, T, W, bar, U] = await Promise.all([import('/src/store/padMode.ts'), import('/src/store/useTerrain.ts'), import('/src/store/useWalk.ts'), import('/src/terrain/Hotbar.tsx'), import('/src/store/useShip.ts')])
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const was = `walking already ${C.getState().walking}, parts already ${window.__parts.length}`
    let sat = NaN, up = NaN, walk = NaN
    pad.enterTerrainMode({ noFall: true })
    const going = (async () => { if (!T.useTerrain.getState().active) await T.useTerrain.getState().enter(); await T.syncTerrain(); W.useWalk.getState().setGravity(false) })()
    const t0 = performance.now()
    while (performance.now() - t0 < 60000) {
      if (Number.isNaN(walk) && C.getState().walking) walk = performance.now()
      if (!U.useShip.getState().seated) { const at = T.useTerrain.getState().inventory.hotbar.indexOf(SHIP); if (at >= 0) try { bar.pressSlot(at) } catch { /* not yet */ } if (U.useShip.getState().seated) sat = performance.now() }
      let has = false; window.__scene.traverse((o) => { if (o.name === 'hull-depth') has = true })
      if (has && !Number.isNaN(sat)) { up = performance.now(); break }
      await new Promise((r) => setTimeout(r, 10))
    }
    await going
    return `${was}; seated ${(sat - walk).toFixed(0)} ms after WALK, cockpit ${(up - sat).toFixed(0)} ms after that; parts from sitting down: ${window.__parts.map(([t, n]) => `${n} ${(t - sat).toFixed(0)}`).join(', ')}`
  }, SHIP)
  console.log(`SECOND ship ${SHIP} ${process.env.BEFORE === '1' ? 'before' : 'after '} ${rate}x slower: ${said}`)
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/done.png`, '')
process.exit(bad ? 1 : 0)
