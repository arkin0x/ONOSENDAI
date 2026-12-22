// How long the page stands still when you sit down in a ship, on the first VIEW, and as a well comes up. A throwaway branch's script, never merged.
// SHIP=1101|1100  BEFORE=1 (as at 8be5a9374)  RATES=1,4,6 (how many times slower the processor is). The scene is not drawn: software drawing would hide it all.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
if (!process.env.CI) process.exit(2)
const URL = process.argv[2], OUT = process.argv[3], PHONE = (process.env.SIZE ?? 'phone') === 'phone', SHIP = Number(process.env.SHIP ?? 1101)
mkdirSync(OUT, { recursive: true })
let bad = 0
if (process.env.BEFORE === '1') { for (const f of readdirSync('scripts/before')) writeFileSync(f.replace(/\.txt$/, '').replaceAll('~', '/'), readFileSync(`scripts/before/${f}`)); await new Promise((r) => setTimeout(r, 3000)) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const rate of (process.env.RATES ?? '1').split(',').map(Number)) {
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
  const sk = new Uint8Array(32).fill(7); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ }
    let seed = 1; Math.random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
    // The page's clock, held once asked.
    const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window)
    const c = { held: false, now: 0, id: 1e9, q: new Map() }
    performance.now = () => (c.held ? c.now : real())
    window.requestAnimationFrame = (f) => { if (!c.held) return raf(f); c.q.set(++c.id, f); return c.id }
    window.cancelAnimationFrame = (id) => { if (!c.q.delete(id)) caf(id) }
    window.__hold = () => { if (!c.held) { c.now = Math.max(real(), 900000); c.held = true } }
    // The frame already asked of the browser comes when it can: until it has, there is nothing to tick.
    window.__held = async () => { while (c.q.size === 0) await new Promise((r) => setTimeout(r, 50)) }
    window.__tick = (ms) => { c.now += ms; if (!c.held) return 0; const q = [...c.q.values()]; c.q.clear(); for (const f of q) f(c.now); return q.length }
  }, [pk, ns])
  await page.goto(`${URL}?ship=1&skiff=full`)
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
  const SHOWN = process.env.BEFORE !== '1'
  const asked = Date.now()
  await page.evaluate(async (SHIP) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 }); (await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(SHIP)) }, SHIP)
  await page.waitForTimeout(9000)
  // Each material of a kept ship: whether it has its program, and how many it has had made for it.
  const programs = (which) => page.evaluate(async (which) => {
    const id = (await import('/src/store/useShip.ts')).useShip.getState().seated?.id, kept = await import('/src/lib/ships/reflected.ts'), gl = window.__gl, out = []
    ;(which === 'light' ? kept.lightShipMade(id) : kept.outsideShip(id))?.traverse((o) => { if (o.material) { const p = gl.properties.get(o.material); window.__ids ??= new Map(); const cur = [...(p.programs?.values() ?? [])]; for (const q of cur) if (!window.__ids.has(q)) window.__ids.set(q, window.__ids.size); out.push(cur.map((q) => window.__ids.get(q)).join('+') || 'none') } })
    return `${out.join(' ')} (all: ${gl.info.programs.length})`
  }, which)
  if (SHOWN) { console.log(`PROGRAMS ${SHIP} light, seated, not yet drawn: ${await programs('light')}`); console.log(`PROGRAMS ${SHIP} whole, seated, not yet drawn: ${await programs('whole')}`) }
  const still = async (name) => { await page.evaluate(async () => { window.__hold(); await window.__held(); for (let i = 0; i < 6; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 120)) } }); await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 180000 }) }
  const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(1500) }
  await page.evaluate(async () => { window.__hold(); await window.__held(); for (let i = 0; i < 150; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 60)) } })
  await still('seat')
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await page.evaluate(async () => { for (let i = 0; i < 90; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 60)) } })
  if (SHOWN) console.log(`PROGRAMS ${SHIP} whole, after VIEW: ${await programs('whole')}`)
  await still('view')
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await page.evaluate(async () => { for (let i = 0; i < 60; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 60)) } })
  await page.evaluate(async () => {
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells, cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const w = { at: { x: cs.cursor.x, y: cs.cursor.y, z: cs.cursor.z + 24n }, plane: cs.plane, cores: 4, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'clip', id: 'one' }
    const F = (await import('/src/store/wellHold.ts')).wellField, { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    F.set([{ key: `${placementKey(w)}|1`, at: w.at, plane: w.plane, cores: 4, strength: '1' }], performance.now(), true)
    window.__keep = setInterval(() => { if (G.getState().owners[0]?.wells[0] !== w) G.setState((s) => ({ owners: [{ owner: 'clip', wells: [w] }], version: s.version + 1 })) }, 50)
  })
  await page.evaluate(async () => { for (let i = 0; i < 120; i++) { window.__tick(33); await new Promise((r) => setTimeout(r, 60)) } })
  const on = await page.evaluate(async () => { const m = await import('/src/scene/wellMirror.ts'); return `reflecting ${m.mirrorWellsForTest().map((w) => w.mat.uniforms.uReflOn.value.toFixed(2)).join()}, faces drawn ${m.wellMirrorStats.views}` })
  if (SHOWN) console.log(`PROGRAMS ${SHIP} light, after the reflection (${on}): ${await programs('light')}`); else console.log(on)
  await still('mirror')
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
