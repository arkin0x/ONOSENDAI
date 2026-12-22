/**
 * follow-dots-shots.mjs: the terrain dots in flight (owner, 2026-12-22: "you leave them behind almost immediately").
 *
 * One place, one line of flight, first person, at 16, 32 and 64 gibsons a second and then at rest: today's dots and each
 * waiting look (`?dots=white|soft|purple`, scene/dotLooks.ts). The terrain workers are the page's own, each answer held
 * back three times as long again as it took (a phone's). Then the looks at their purest: a flight with every answer held,
 * and the answers let go at rest, caught as the dots turn. The flight is the store's own place moved each frame, as a walk
 * moves it. LOCAL: a fixed made-up key, every socket answered here, every other host blocked, nothing published.
 *
 * Usage: start the dev server, then
 *   node scripts/follow-dots-shots.mjs [http://localhost:5173/] [out dir] [today|white|soft|purple ...]
 * Env: SIZE=phone|desk (both), COST=1 (no pictures: frame times instead, see the end)
 */
import { chromium } from 'playwright'
import { getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const [, , URL = 'http://localhost:5173/', OUT = 'follow-dots-shots', ...ONLY] = process.argv
const LOOKS = ONLY.length ? ONLY : ['today', 'white', 'soft', 'purple']
const COST = process.env.COST === '1'
const SIZES = [{ name: 'phone', w: 390, h: 844, dpr: 3, touch: true }, { name: 'desk', w: 1440, h: 900, dpr: 1, touch: false }].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
mkdirSync(OUT, { recursive: true })
const sk = new Uint8Array(32).fill(7); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
const costs = []
let bad = 0

for (const size of SIZES) for (const look of LOOKS) {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: size.touch, hasTouch: size.touch })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) }) })
    const page = await ctx.newPage()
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
    await page.goto(URL + (look === 'today' ? '' : `?dots=${look}`), { waitUntil: 'load' })
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const { useWalk } = await import('/src/store/useWalk.ts')
      const { useCyberspace } = await import('/src/store/useCyberspace.ts')
      useWalk.getState().setGravity(false)
      ;(await import('/src/store/padMode.ts')).switchMode('walk')
      // The flight: `speed` gibsons a second along the way the eye looks, the store's place moved as a walk's crossing moves it.
      const f = window.__fly = { speed: 0, at: 0, last: performance.now(), from: useCyberspace.getState().position }
      const tick = () => {
        const now = performance.now(); const dt = Math.min(0.25, (now - f.last) / 1000); f.last = now
        const was = Math.floor(f.at); f.at += f.speed * dt
        const is = Math.floor(f.at)
        if (is !== was) {
          const s = useCyberspace.getState(); const out = s.axes().out
          const p = { ...s.position, [out.axis]: f.from[out.axis] - BigInt(is) * BigInt(out.dir) }
          useCyberspace.setState({ position: p, cursor: p, anchor: p })
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      const css = document.createElement('style'); css.id = 'bare'; css.textContent = 'body.bare :not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(css)
    })
    await page.waitForTimeout(5000)
    const state = () => page.evaluate(async () => {
      const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const d = window.__dots
      const h = window.__terrainHold
      return { walking: s.walking, at: Math.round(window.__fly.at), pos: String(s.position.x).slice(-6), waiting: d ? d.drawn.waiting : null, speed: d ? d.speed.map((v) => Math.round(v)) : null, runs: h.runs, msPerCell: +(h.ms / Math.max(1, h.cells)).toFixed(4) }
    })
    const say = async (what) => console.log(size.name, look, what, JSON.stringify(await state()))
    const shoot = async (what) => { await page.screenshot({ timeout: 120000, path: `${OUT}/${size.name}-${look}-${what}.png` }); await say(what) }
    const fly = (v) => page.evaluate((v) => { window.__fly.speed = v }, v)
    const bare = (on) => page.evaluate((on) => document.body.classList.toggle('bare', on), on)

    if (COST) {
      const cdp = await ctx.newCDPSession(page)
      await cdp.send('Performance.enable')
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      for (const v of [0, 16, 32, 64]) {
        await fly(v)
        await page.waitForTimeout(1500)
        await page.evaluate(() => { const r = window.__rec = { frames: [], long: 0, on: true, heap: performance.memory?.usedJSHeapSize ?? 0 }; let last = performance.now(); const t = (n) => { if (!r.on) return; r.frames.push(n - last); last = n; requestAnimationFrame(t) }; requestAnimationFrame(t); new PerformanceObserver((l) => { for (const e of l.getEntries()) r.long = Math.max(r.long, e.duration) }).observe({ entryTypes: ['longtask'] }) })
        const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
        await page.waitForTimeout(8000)
        const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
        const r = await page.evaluate(() => { const r = window.__rec; r.on = false; return { frames: r.frames.slice(1), long: r.long } })
        const s = r.frames.sort((a, b) => a - b); const q = (p) => +(s[Math.floor(p * (s.length - 1))] ?? 0).toFixed(1)
        const row = { size: size.name, look, speed: v, frames: s.length, p50: q(0.5), p95: q(0.95), max: q(1), scriptMsPerFrame: +((m1.ScriptDuration - m0.ScriptDuration) * 1000 / s.length).toFixed(2), taskMsPerFrame: +((m1.TaskDuration - m0.TaskDuration) * 1000 / s.length).toFixed(2), longest: Math.round(r.long), ...(await state()) }
        costs.push(row); console.log(JSON.stringify(row))
      }
      continue
    }

    await bare(true)
    await shoot('0-rest')
    for (const v of [16, 32, 64]) { await fly(v); await page.waitForTimeout(3500); await shoot(`${v}`) }
    await fly(0)
    if (look !== 'today') {
      // With nothing worked out in time: the waiting look alone, then the answers let go, caught as the dots turn.
      await page.evaluate(() => { window.__terrainHold.held = true })
      await fly(32); await page.waitForTimeout(3500); await shoot('32-held')
      await fly(0); await page.waitForTimeout(1500)
      await page.evaluate(() => window.__letGo())
      for (const i of [1, 2, 3, 4]) { await page.waitForTimeout(150); await shoot(`turn-${i}`) }
      await page.waitForTimeout(3000); await shoot('turn-done')
    }
    await bare(false)
    await page.waitForTimeout(500)
    await fly(32); await page.waitForTimeout(3000); await shoot('32-hud')
  } finally { await browser.close() }
}
if (COST) writeFileSync(`${OUT}/costs.json`, JSON.stringify(costs, null, 1))
if (bad) { console.log(`${bad} errors`); process.exit(1) }
