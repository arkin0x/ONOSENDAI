/**
 * ship-dots-shots.mjs: the terrain dots from the Skiff's cockpit, the ones before and each waiting look
 * (follow-dots-shots.mjs has the same on foot). First the afterburner held, the ship's own flight: its instruments read 64,
 * but a frame may stand for a quarter of a second at most and software drawing is slower, so less ground is covered
 * (perSecond says how much). Then the engine idle and the place carried by a timer at 64 a second by the clock. Prints the
 * frame times and the heap after a collection, before and after.
 * LOCAL: a fixed made-up key, every socket answered here, every other host blocked, nothing published.
 *
 *   node scripts/ship-dots-shots.mjs [http://localhost:5173/] [out dir] [today|white|soft|purple ...]   SIZE=phone|desk
 */
import { chromium } from 'playwright'
import { getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const [, , URL = 'http://localhost:5173/', OUT = 'ship-dots-shots', ...ONLY] = process.argv
const LOOKS = ONLY.length ? ONLY : ['today', 'white', 'soft', 'purple']
const SIZES = [{ name: 'phone', w: 390, h: 844, dpr: 3, touch: true }, { name: 'desk', w: 1440, h: 900, dpr: 1, touch: false }].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
mkdirSync(OUT, { recursive: true })
const sk = new Uint8Array(32).fill(7); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
let bad = 0

for (const size of SIZES) for (const look of LOOKS) {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] })
  try {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: size.touch, hasTouch: size.touch })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) }) })
    const page = await ctx.newPage()
    // Chromium now and then loses the promise of a dynamic import under load; the ask is made again.
    const ask = page.evaluate.bind(page)
    page.evaluate = async (...a) => { for (let i = 0; ; i++) try { return await ask(...a) } catch (e) { if (i > 4 || !/garbage collected/.test(e.message)) throw e } }
    page.on('pageerror', (e) => { bad++; console.log('page error', e.message) })
    page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE|WebGL/i.test(m.text())) { bad++; console.log('console', m.text().slice(0, 600)) } })
    await page.addInitScript(([pk, ns]) => {
      try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
      // The terrain's workers: every answer three times later again, or not until `held` is let go.
      const t = window.__terrainHold = { slow: 3, held: false, wait: [], runs: 0, ms: 0, cells: 0 }
      window.__letGo = () => { t.held = false; for (const f of t.wait.splice(0)) f() }
      const Native = window.Worker
      window.Worker = class extends Native {
        constructor(url, opts) { super(url, opts); this.terrain = /terrain\.worker/.test(String(url)) }
        addEventListener(type, fn, o) {
          if (!this.terrain || type !== 'message') return super.addEventListener(type, fn, o)
          return super.addEventListener(type, (e) => {
            if ('ready' in e.data) return fn(e)
            t.runs++; t.ms += e.data.elapsedMs; t.cells += e.data.values.length
            const go = () => fn(e)
            if (t.held) t.wait.push(go); else setTimeout(go, e.data.elapsedMs * t.slow)
          }, o)
        }
      }
    }, [pk, ns])
    await page.goto(`${URL}?ship=1&skiff=simple&dots=${look === 'today' ? 'old' : look}`, { waitUntil: 'load' })
    await page.waitForTimeout(12000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    })
    await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
    for (let i = 0; i < 40 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
    await page.waitForTimeout(4000)
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Performance.enable')
    const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); const u = await cdp.send('Runtime.getHeapUsage'); return { js: +(u.usedSize / 1048576).toFixed(1), buffers: +((u.backingStorageSize ?? 0) / 1048576).toFixed(1) } }
    const state = () => page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const st = (await import('/src/store/useShip.ts')).useShip.getState(); const d = window.__dots
      return { seated: st.seated?.id ?? null, burn: st.burn, zoom: cs.scaleExp, ground: window.__burn ? Math.round(window.__burn.gone) : 0, carried: window.__burn ? Math.round(window.__burn.carried) : 0, perSecond: Math.round(window.__burn?.persecond ?? 0), waiting: d ? d.drawn.waiting : null, dotSpeed: d ? d.speed.map((v) => Math.round(v)) : null, geometries: window.__gl?.info.memory.geometries, textures: window.__gl?.info.memory.textures, ratio: window.__gl?.getPixelRatio() }
    })
    const shoot = async (what) => { await page.screenshot({ timeout: 120000, path: `${OUT}/${size.name}-${look}-ship-${what}.png` }); console.log(size.name, look, what, JSON.stringify(await state())) }
    const frames = (ms) => page.evaluate((ms) => new Promise((res) => { const out = []; let last = performance.now(); const t0 = last; const f = (t) => { out.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else { out.sort((a, b) => a - b); res({ frames: out.length, p50: Math.round(out[out.length >> 1]), p95: Math.round(out[Math.floor(out.length * 0.95)]) }) } }; requestAnimationFrame(f) }), ms)
    // The place carried so that it covers 64 gibsons a second by the clock, whatever the flight itself covers.
    const go = (burn) => page.evaluate(async (burn) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { holdBurn } = await import('/src/store/useShip.ts')
      const out = cs.getState().axes().out
      const w = window.__burn = { t0: performance.now(), from: cs.getState().cursor[out.axis], gone: 0, carried: 0, timer: 0 }
      if (burn) holdBurn(true)
      w.timer = setInterval(() => {
        const s = cs.getState()
        w.gone = Number(s.cursor[out.axis] - w.from) * -out.dir
        const owed = Math.floor((performance.now() - w.t0) * 0.064) - w.gone
        if (owed < 1) return
        const p = { ...s.cursor, [out.axis]: s.cursor[out.axis] + BigInt(owed) * BigInt(-out.dir) }
        cs.setState({ position: p, cursor: { ...p }, anchor: { ...p } })
        w.carried += owed; w.gone += owed
      }, 25)
    }, burn)
    const halt = () => page.evaluate(async () => { clearInterval(window.__burn.timer); (await import('/src/store/useShip.ts')).holdBurn(false) })
    const row = async (what) => { const f = await frames(10000); console.log('COST', JSON.stringify({ look, what, ...f, ...(await state()) })) }

    await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
    await page.waitForTimeout(6000)
    const seated = await page.evaluate(async () => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain
      const i = t.getState().inventory.hotbar.indexOf(1100)
      if (i < 0) return null
      ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
      return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null
    })
    if (!seated) { bad++; console.log(size.name, look, 'NOT SEATED'); continue }
    await page.waitForTimeout(8000)
    await shoot('rest')
    const before = await heap()
    await row('ship rest')
    // The ship's own flight, nothing carried: its instruments read 64, and the ground says what this machine managed.
    await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const out = cs.getState().axes().out; const from = cs.getState().cursor[out.axis]; const t0 = performance.now()
      const w = window.__burn = { gone: 0, carried: 0, timer: 0 }
      ;(await import('/src/store/useShip.ts')).holdBurn(true)
      w.timer = setInterval(() => { w.gone = Number(cs.getState().cursor[out.axis] - from) * -out.dir; w.persecond = w.gone / ((performance.now() - t0) / 1000) }, 100)
    })
    await page.waitForTimeout(7000); await shoot('burn-1'); await row('ship burn'); await shoot('burn-2'); await halt()
    await page.waitForTimeout(6000)
    // Engine idle, the place carried at 64 a second by the clock: the full ground speed.
    await go(false); await page.waitForTimeout(4000); await row('ship carried 64'); await shoot('carried-64')
    await page.waitForTimeout(10000); await halt()
    await page.waitForTimeout(5000)
    console.log('HEAP', JSON.stringify({ look, before, after: await heap(), ...(await state()) }))
  } finally { await browser.close() }
}
if (bad) { console.log(`${bad} errors`); process.exit(1) }
