// How long the page stands still when you sit down in a ship, on the first VIEW, and as a well comes up. A throwaway branch's script, never merged.
// SHIP=1101|1100  BEFORE=1 (as at 8be5a9374)  RATES=1,4,6 (how many times slower the processor is). The scene is not drawn: software drawing would hide it all.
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
  const during = async (label, act) => {
    const longest = async (ms) => { await page.evaluate(() => { window.__long.length = 0 }); if (label === null) return 0; await page.waitForTimeout(ms); return page.evaluate(() => Math.max(0, ...window.__long.map((x) => x[1]))) }
    const idle = await longest(4000)
    await page.evaluate(() => { window.__long.length = 0 })
    const said = await act()
    await page.waitForTimeout(6000)
    const all = await page.evaluate(() => window.__long.map((x) => +x[1].toFixed(1)).sort((a, b) => b - a).slice(0, 4))
    console.log(`FREEZE ${process.env.FOOT === '1' ? 'on foot' : `ship ${SHIP}`} ${process.env.BEFORE === '1' ? 'before' : 'after '} ${rate}x slower, ${label}: longest ${all[0] ?? 0} ms (then ${all.slice(1).join(', ') || 'none'}); standing by just before: ${idle.toFixed(1)} ms${said ? `; ${said}` : ''}`)
  }
  await page.evaluate(async () => { await import('/src/terrain/Hotbar.tsx'); await import('/src/store/viewToggle.ts'); await import('/src/store/useShip.ts'); await import('/src/lib/ships/outside.ts') })
  if (process.env.FOOT !== '1') await during('sitting down', () => page.evaluate(async (SHIP) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, i = t.getState().inventory.hotbar.indexOf(SHIP)
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'NOT SEATED'
  }, SHIP))
  const well = (on) => page.evaluate(async (on) => {
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells, cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    clearInterval(window.__keep)
    const w = { at: { x: cs.cursor.x, y: cs.cursor.y, z: cs.cursor.z + 40n }, plane: cs.plane, cores: 4, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'clip', id: 'one' }
    const keep = () => { if (on ? G.getState().owners[0]?.wells[0] !== w : G.getState().owners.length) G.setState((s) => ({ owners: on ? [{ owner: 'clip', wells: [w] }] : [], version: s.version + 1 })) }
    keep(); window.__keep = setInterval(keep, 50)
    await new Promise((r) => setTimeout(r, 1500))
    let n = 0; window.__scene.traverse((o) => { if (o.name === 'ship-outside') n++ }); return `ships in the scene ${n}`
  }, on)
  await during('a well comes up', () => well(true))
  await well(false)
  if (process.env.FOOT !== '1') await during('the first VIEW', () => page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView(); await new Promise((r) => setTimeout(r, 1500)); return `behind you ${(await import('/src/store/followView.ts')).useFollowView.getState().on}` }))
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  const press = () => page.evaluate(async (SHIP) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; (await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(SHIP)); return !!(await import('/src/store/useShip.ts')).useShip.getState().seated }, SHIP)
  const again = []
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(1200); if (await press()) throw new Error('still seated')
    await page.waitForTimeout(1500); await page.evaluate(() => { window.__long.length = 0 })
    if (!(await press())) throw new Error('not seated'); await page.waitForTimeout(1500)
    again.push(await page.evaluate(() => Math.max(0, ...window.__long.map((x) => x[1]))))
  }
  again.sort((x, y) => x - y)
  console.log(`AGAIN ship ${SHIP} ${process.env.BEFORE === '1' ? 'before' : 'after '} ${rate}x slower, sat down 8 times more: middle ${again[4].toFixed(1)}, lowest ${again[0].toFixed(1)}, highest ${again[7].toFixed(1)} ms`)
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
