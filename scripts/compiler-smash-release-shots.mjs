/**
 * compiler-smash-release-shots.mjs: the Compiler's smash at the moment its hold ends (owner, 2026-12-27: "when the 5
 * second timer is up, the compiler fails to do the normal swing and kinda just flips sideways"). Opens TERRAIN with a
 * fresh throwaway key in LOCAL mode, seals you in a room whose far wall, just ahead at the cross, is placed blocks over
 * natural ground (WALL=placed, the default) or natural ground alone (WALL=natural), puts the Compiler in hand and holds
 * F (or, on a phone size, the SMASH button) to the end. Every frame from the hold's start to a second after it ends is
 * logged (the hold, its swing, the smash's phase, the quick hit's clock), and the held tool is shot at fixed moments
 * after the hold ends by holding its clock there (window.__hammerAt, a dev build's), then let go.
 * Nothing reaches a relay: every socket is answered here and every other host is blocked.
 *
 * STALL=600 LEAD=100 UPAT=50: the page kept busy 600 ms from 100 ms before the hold's end, as a slow phone's frame
 * is, and the let-go 50 ms after the end, heard while it is still busy (on v2 2.59.0: the let-go won, and the tool went
 * back to its corner with nothing smashed). SMASHES=n holds n times in one page; AFTER=-30,90,... the moments shot,
 * in ms from when the hold was resolved (its swing's start, or the let-go that cancelled it); SHOTROUNDS=1,2 which.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/compiler-smash-release-shots.mjs [http://localhost:5241/] [out dir] [tag]   ONLY=desktop|small|phone  WALL=placed|natural
 * Exit 1 when the Compiler does not swing at the end of a hold.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5241/'
const OUT = process.argv[3] ?? 'compiler-smash-release-shots'
const TAG = process.argv[4] ?? 'now'
const WALL = process.env.WALL ?? 'placed'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'desktop', w: 1440, h: 900, touch: false },
  { name: 'small', w: 800, h: 500, touch: false },
  { name: 'phone', w: 390, h: 844, touch: true },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
/** The moments shot, in ms after the hold ended: the swing (180 ms), the impact, the recovery. */
const AFTER = (process.env.AFTER ?? '-30,90,190,320,500').split(',').map(Number)

let failed = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: local test'])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // Every shader program linked, with when and what (three's SHADER_TYPE / SHADER_NAME, and its defines' gist).
  await page.addInitScript(() => {
    window.__progs = []
    for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
      if (!C) continue
      const src = C.prototype.shaderSource, link = C.prototype.linkProgram, attach = C.prototype.attachShader
      const text = new WeakMap(), of = new WeakMap()
      C.prototype.shaderSource = function (sh, s) { text.set(sh, s); return src.call(this, sh, s) }
      C.prototype.attachShader = function (pr, sh) { const l = of.get(pr) ?? []; l.push(sh); of.set(pr, l); return attach.call(this, pr, sh) }
      C.prototype.linkProgram = function (pr) {
        const t0 = performance.now()
        const r = link.call(this, pr)
        const s = (of.get(pr) ?? []).map((sh) => text.get(sh) ?? '').join('\n')
        const name = (s.match(/#define SHADER_(?:TYPE|NAME) (\S+)/g) ?? []).join(' ')
        const lights = (s.match(/#define NUM_(?:POINT|DIR|SPOT|HEMI)_LIGHTS \d+/g) ?? []).join(' ') + ' ' + [...new Set((s.match(/uniform \w+ u\w+/g) ?? []).map((u) => u.split(' ')[2]))].slice(0, 8).join(',')
        window.__progs.push({ at: Math.round(t0), name, lights, w: this.canvas?.width ?? 0 })
        return r
      }
    }
  })
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  const carve = () => page.evaluate(async (wall) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return 'no field'
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const open = (x, y, z) => x >= hx - 6 && x <= hx + 6 && y >= hy && y <= hy + 4 && z >= hz - 4 && z <= hz + 3
    const placed = (x, y, z) => wall === 'placed' && x >= hx - 1 && x <= hx + 1 && y >= hy - 1 && y <= hy + 2 && z >= hz + 4 && z <= hz + 6
    let n = 0
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768), g = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
        const i = x | (z << 5) | (y << 10)
        b[i] = open(X, Y, Z) ? 0 : placed(X, Y, Z) ? 3 : 1
        g[i] = open(X, Y, Z) || placed(X, Y, Z) ? 0 : 1
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      slot.surveyed = true; slot.generated = g; slot.own = b.slice()
      n++
    }
    s.version++
    return `${n} chunks round ${hx},${hy},${hz}`
  }, WALL)
  console.log(`${size.name}: carved ${await carve()} (${WALL})`)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const inv = db.withCompiler(db.withHammer(t.useTerrain.getState().inventory), 'made')
    t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(db.COMPILER_ID) } })
  })
  await page.waitForTimeout(6000)
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  if (!size.touch) await page.mouse.move(size.w / 2, size.h / 2)
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.w}x${size.h}-start.png` })

  const SMASHES = Number(process.env.SMASHES ?? 1)
  for (let round = 1; round <= SMASHES; round++) {
  if (round > 1) { console.log(`${size.name}: round ${round}: carved ${await carve()}`); await page.waitForTimeout(2500) }
    // Every frame: the hold, the swing, the smash's phase and the quick hit, until a second after the hold ends.
    await page.evaluate(async () => {
      const h = await import('/src/terrain/smashHold.ts')
      const hc = await import('/src/terrain/hammerClock.ts')
      const anim = await import('/src/lib/blueprint/hammerAnim.ts')
      const smash = await import('/src/lib/blueprint/smash.ts')
      const hit = await import('/src/terrain/toolHit.ts')
      const t = await import('/src/store/useTerrain.ts')
      window.__log = []
      window.__endAt = null
      window.__startedHold = false
      window.__long = []
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) }) }).observe({ type: 'longtask', buffered: false }) } catch {}
      const tick = () => {
        const now = performance.now()
        const st = h.useSmashHold.getState()
        const clock = hc.hammerClock()
        const { phase } = anim.phaseAt(now, clock, smash.SWING_MS)
        const hk = hit.toolHitClock()
        const hitOn = anim.hitBusy(now, hk)
        const pose = anim.hammerPose(now, clock, smash.SWING_MS, false)
        window.__log.push({ now: Math.round(now), since: st.since !== null, swingAt: st.swingAt && Math.round(st.swingAt), phase, hit: hitOn ? hk.variant : null, roll: +(pose.roll * 57.3).toFixed(0), pitch: +(pose.pitch * 57.3).toFixed(0), yaw: +(pose.yaw * 57.3).toFixed(0), msg: t.useTerrain.getState().message ?? null })
        if (st.since === null && window.__startedHold && window.__endAt === null) window.__endAt = now
        if (window.__endAt !== null && now - window.__endAt > 1200) return
        requestAnimationFrame(tick)
      }
      if (!window.__subbed) { window.__subbed = true; h.useSmashHold.subscribe((s, p) => { if (s.since !== null) window.__startedHold = true; if (p.since !== null && s.since === null && s.swingAt === p.swingAt) window.__letGoBy = (new Error().stack ?? '').split('\n').slice(2, 7).map((l) => l.trim().replace(/\(.*\/src\//, '(').replace(/\?[^:)]*/, '')).join(' < ') }) }
      requestAnimationFrame(tick)
    })
    // STALL=<ms>: the page busy that long from LEAD ms before the hold's end (a slow phone's frame), and the let-go (F up,
    // the finger lifted) UPAT ms after the end, while it is still busy: a let-go heard behind the busy page with the end.
    if (process.env.STALL) {
      await page.evaluate(async ([stall, lead]) => {
        const h = await import('/src/terrain/smashHold.ts')
        const off = h.useSmashHold.subscribe((s) => {
          if (s.since === null) return
          off()
          setTimeout(() => { const t = performance.now(); while (performance.now() - t < stall) { /* busy */ } }, s.ms - lead)
        })
      }, [Number(process.env.STALL), Number(process.env.LEAD ?? 100)])
    }
    // Waits until UPAT ms past the hold's end by the page's own clock (the press may be heard a while after it was sent).
    const letGoAt = async () => {
      const left = await page.evaluate(async () => { const h = (await import('/src/terrain/smashHold.ts')).useSmashHold.getState(); return h.since === null ? 0 : h.since + h.ms - performance.now() })
      await new Promise((r) => setTimeout(r, Math.max(0, left + Number(process.env.UPAT ?? 50))))
    }
    if (size.touch) {
      const btn = page.getByRole('button', { name: /smash/i }).first()
      const box = await btn.boundingBox().catch(() => null)
      console.log(`${size.name}: SMASH button ${box ? 'found' : 'NOT found'}`)
      if (box) {
        const cdp = await ctx.newCDPSession(page)
        const pt = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] })
        if (process.env.STALL) { await page.waitForFunction(async () => (await import('/src/terrain/smashHold.ts')).useSmashHold.getState().since !== null, null, { timeout: 5000 }).catch(() => {}); await letGoAt() }
        else { await page.waitForFunction(() => window.__endAt !== null, null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(400) }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
    } else {
      const cdp = process.env.PROFILE ? await ctx.newCDPSession(page) : null
      if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }) }
      await page.keyboard.down('f')
      if (process.env.STALL) { await letGoAt(); await page.keyboard.up('f') }
      if (cdp) { await page.waitForTimeout(Number(process.env.PROFILE)); await cdp.send('Profiler.start') }
      await page.waitForFunction(() => window.__endAt !== null, null, { timeout: 30000 }).catch(() => {})
      if (cdp) { await page.waitForTimeout(3000); const { profile } = await cdp.send('Profiler.stop'); writeFileSync(`${OUT}/${TAG}-${size.w}x${size.h}.cpuprofile`, JSON.stringify(profile)) }
      await page.waitForTimeout(400)
      if (!process.env.STALL) await page.keyboard.up('f')
    }
    await page.waitForTimeout(1500)
    const log = await page.evaluate(() => ({ log: window.__log, endAt: window.__endAt, long: window.__long, progs: window.__progs }))
    if (log.endAt !== null) for (const p of log.progs.filter((p) => p.at > log.endAt - 6000 && p.at < log.endAt + 5000)) console.log(`${size.name}: program ${Math.round(p.at - log.endAt)} ms: ${p.name} ${p.lights} (canvas ${p.w})`)
    console.log(`${size.name} #${round}: programs in all: ${log.progs.length}`)
    console.log(`${size.name}: long tasks from the end: ${log.long.filter((l) => log.endAt !== null && l.at + l.ms > log.endAt - 2000).map((l) => `${Math.round(l.at - log.endAt)}+${l.ms}`).join(' ')}`)
    writeFileSync(`${OUT}/${TAG}-${size.w}x${size.h}-r${round}-frames.json`, JSON.stringify(log, null, 1))
    const clockNow = await page.evaluate(async () => { const c = (await import('/src/terrain/hammerClock.ts')).hammerClock(); return { swingAt: c.swingAt, cancelAt: c.cancelAt } })
    const letGoBy = await page.evaluate(() => { const b = window.__letGoBy; window.__letGoBy = null; return b ?? null })
    if (letGoBy) console.log(`${size.name} #${round}: let go by: ${letGoBy}`)
    console.log(`${size.name} #${round}: clock: swing ${clockNow.swingAt === null ? 'none' : 'set'}, let-go ${clockNow.cancelAt === null ? 'none' : 'noted'}${clockNow.cancelAt !== null && (clockNow.swingAt === null || clockNow.cancelAt >= clockNow.swingAt) ? ' (CANCELLED: the tool went back to its corner, nothing smashed)' : ''}`)
  const end = log.endAt
    const after = log.log.filter((f) => end !== null && f.now >= end && f.now < end + 600)
    const phases = [...new Set(after.map((f) => f.phase))]
    // The clock says what the held tool draws: a swing, or the let-go's way back to its corner (frames here are too few to tell).
    const swung = clockNow.swingAt !== null && !(clockNow.cancelAt !== null && clockNow.cancelAt >= clockNow.swingAt)
    console.log(`${size.name} #${round}: hold ended ${end === null ? 'NEVER' : 'yes'}; phases after: ${phases.join(' > ')}; hits: ${[...new Set(after.map((f) => f.hit))].join(',')}; message: ${after.at(-1)?.msg}`)
    console.log(`${size.name} #${round}: ${swung ? 'ok' : 'FAILED'}: the Compiler swings when the hold ends`)
    if (!swung) failed++
    // The moments after the hold's end, each held for its shot.
    if (end !== null && (!process.env.SHOTROUNDS || process.env.SHOTROUNDS.split(',').includes(String(round)))) {
      // From the moment the hold was resolved, as the clock has it: its swing's start, or the let-go that cancelled it.
      const base = await page.evaluate(async () => { const c = (await import('/src/terrain/hammerClock.ts')).hammerClock(); return Math.max(c.swingAt ?? -Infinity, c.cancelAt ?? -Infinity) })
      for (const ms of AFTER) {
        await page.evaluate((at) => { window.__hammerAt = at }, (Number.isFinite(base) ? base : end) + ms)
        await page.waitForTimeout(1500)
        await page.screenshot({ path: `${OUT}/${TAG}-${size.w}x${size.h}-r${round}-end${ms >= 0 ? '+' : ''}${ms}.png` })
      }
      await page.evaluate(() => { window.__hammerAt = null })
    }
  await page.waitForTimeout(2000)
  }
  await ctx.close()
}
await browser.close()
process.exit(failed ? 1 : 0)
