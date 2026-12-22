/**
 * voidsiren-first.mjs: how long the page stands still the first time the Voidsiren is taken in hand, and the first time
 * it is raised, at 390x844: with one shader for all of it, as it was, and with one for each stuff. Each time in a
 * browser of its own, so nothing is left from the time before. Then as it is: made ready while it is on the bar.
 *
 * Usage: node scripts/voidsiren-first.mjs [http://localhost:5391/]   TIMES=4 each, WAYS=2,3 for some, PLAY=1 for a minute of playing as well
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsiren-shots'
mkdirSync(OUT, { recursive: true })
const SK = Uint8Array.from(Buffer.from('7f3c1d0b9a8e6f5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b3a29180f7e6d5', 'hex'))
const PK = getPublicKey(SK), NS = nip19.nsecEncode(SK)
// `brief`: only how it lies and how it is played and walked with there. `side`: a phone on its side, and a tablet: the stick stays at the foot.
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '320x568', w: 320, h: 568, touch: true, brief: true }, { name: '844x390', w: 844, h: 390, touch: true, brief: true, side: true }, { name: '667x375', w: 667, h: 375, touch: true, brief: true, side: true }, { name: '820x1180', w: 820, h: 1180, touch: true, brief: true, side: true }, { name: '1440x900', w: 1440, h: 900, touch: false }].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
let failed = 0
const check = (size, what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${size} ${what}${more ? ` (${more})` : ''}`) }

let browser
const start = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

/** GO on a page of its own; `query` is the address's. */
async function open(size, query, sharp = 2) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: sharp } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  const sent = []
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) } }) })
  const page = await ctx.newPage(), fetched = [], errors = []
  page.on('request', (r) => { if (/voidsiren/i.test(r.url()) && !/voidsiren\.png|voidsiren\/item\.ts|useVoidsiren\.ts|VoidsirenHand\.tsx|voidVoiceKeeper\.ts|voidsiren=1/.test(r.url())) fetched.push(r.url().replace(/^https?:\/\/[^/]+/, '')) })
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /held|WebGL|shader|R3F|three|voidsiren/i.test(m.text())) { errors.push(m.text()); console.log(`${size.name} console: ${m.text().slice(0, 1500)}`) } })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [PK, NS])
  await page.addInitScript(() => { window.__tasks = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push(e.duration) }).observe({ type: 'longtask', buffered: true }) })
  // What the Voidsiren sends out is listened to as well (its own node alone, never the game's other sounds).
  await page.addInitScript(() => {
    const was = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (to, ...a) {
      if (to instanceof AudioDestinationNode && /voidsiren/i.test(new Error().stack ?? '')) { const an = this.context.createAnalyser(); an.fftSize = 1024; was.call(this, an); window.__ear = an }
      return was.call(this, to, ...a)
    }
    const peak = () => { const an = window.__ear; if (!an) return 0; const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return m }
    window.__peak = peak
    /** For `ms`: the loudest it was, and when it was last heard, ms from now. */
    window.__listen = (ms) => new Promise((done) => { const t0 = performance.now(); let top = 0, last = 0; const look = setInterval(() => { const p = peak(), t = performance.now() - t0; top = Math.max(top, p); if (p > 0.0005) last = t; if (t >= ms) { clearInterval(look); done({ top: +top.toFixed(3), last: Math.round(last), at: t0 }) } }, 8) })
  })
  for (const [file, from, to] of query.edits ?? []) await page.route((u) => u.pathname === file, async (r) => { const a = await r.fetch(), was = await a.text(), now = was.replace(from, to); if (was === now) { failed++; console.log(`FAIL ${file} was not changed`) } await r.fulfill({ response: a, body: now }) })
  await page.goto(BASE + query.address, { timeout: 120_000 })
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    if (!t.getState().active) await t.getState().enter()
  })
  await page.waitForTimeout(6000)
  if (!size.touch && await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500, force: true }).catch(() => {})
  return { ctx, page, fetched, errors, sent }
}
const bar = (page) => page.evaluate(async () => { const i = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory; return { hotbar: i.hotbar, slot: i.slot } })
/** `f` asked in the page again and again until it says yes; false when it has not within `ms`. (waitForFunction takes a promise itself for a yes.) */
async function until(page, f, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(200)) if (await page.evaluate(f)) return true
  return false
}
const allMade = async () => (await import('/src/lib/voidsiren/voidVoice.ts')).voidVoiceState().tines === 19
const raised = async () => { const v = await import('/src/store/useVoidsiren.ts'); v.raiseVoidsiren(true); return v.voidsirenPlaying() }
const choose = (page, n) => page.evaluate(async (k) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(k) }, n)
const playing = (page) => page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).voidsirenPlaying())
const pose = (page) => page.evaluate(async () => (await import('/src/lib/cameraPose.ts')).cameraPose.toArray())
const still = (page) => page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === Infinity) { a.pause(); a.currentTime = 0 } })
/** Everything this device keeps, as text. */
const kept = (page) => page.evaluate(async () => {
  let all = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null) })
    if (!db) continue
    for (const s of db.objectStoreNames) all += `${name}/${s}` + await new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(JSON.stringify(r.result.slice(0, 400), (k, v) => (ArrayBuffer.isView(v) ? v.length : v))); r.onerror = () => ok('') })
    db.close()
  }
  return all
})


const oneShader = ['/src/lib/voidsiren/material.ts', /STUFFS\.map\(\(stuff\) => voidsirenMaterial\(moving, sky, noise, false, stuff\)\)/, 'STUFFS.map(() => voidsirenMaterial(moving, sky, noise, false))']
const notReady = ['/src/terrain/voidsiren/VoidsirenHand.tsx', /s\.inventory\.hotbar\.includes\(VOIDSIREN_ID\)/, 'false && VOIDSIREN_ID']
const whenAsked = ['/src/terrain/voidsiren/HeldVoidsiren.tsx', /setTimeout\(\(\) => setEarly\(true\), CALM_MS\)/, 'setInterval(() => { if (window.__calm) setEarly(true) }, 100)']
const ways = [['1 one shader, built in hand', [oneShader, notReady]], ['2 one for each stuff, built in hand', [notReady]], ['3 one for each stuff, made ready on the bar', [whenAsked]]].filter((w) => !process.env.WAYS || process.env.WAYS.split(',').includes(w[0][0]))
const rows = new Map()
for (let k = 0; k < Number(process.env.TIMES ?? 4); k++) for (const [way, edits] of k % 2 ? [...ways].reverse() : ways) {
  browser = await start()
  const { page, errors } = await open(SIZES[0], { address: '?voidsiren=1', edits })
  const b = await bar(page), at = b.hotbar.indexOf(1010)
  check(way, 'something else is in hand', b.slot !== at)
  await until(page, allMade, 120_000)
  await page.waitForTimeout(5000)
  await page.evaluate(() => {
    // Every call that can wait for a shader, timed, and how many programs are linked.
    const G = WebGL2RenderingContext.prototype
    window.__gl = { ms: 0, linked: 0 }
    for (const n of ['linkProgram', 'compileShader', 'getProgramParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation', 'useProgram', 'drawElements', 'drawArrays']) { const was = G[n]; G[n] = function (...a) { const t = performance.now(), r = was.apply(this, a); window.__gl.ms += performance.now() - t; if (n === 'linkProgram') window.__gl.linked++; return r } }
    window.__watch = (ms) => new Promise((done) => {
      window.__gl.ms = 0; window.__gl.linked = 0
      const tasks = [], seen = new PerformanceObserver((l) => { for (const e of l.getEntries()) tasks.push(e.duration) }); seen.observe({ entryTypes: ['longtask'] })
      let last = performance.now(), gap = 0; const t0 = last
      const tick = (now) => { gap = Math.max(gap, now - last); last = now; if (now - t0 < ms) requestAnimationFrame(tick); else setTimeout(() => { seen.disconnect(); done({ gap: Math.round(gap), task: Math.round(Math.max(0, ...tasks)), all: Math.round(tasks.reduce((a, v) => a + v, 0)), gl: Math.round(window.__gl.ms), linked: window.__gl.linked }) }, 50) }
      requestAnimationFrame(tick)
    })
  })
  const note = (what, r) => { const key = `${what}, ${way}`; rows.set(key, [...(rows.get(key) ?? []), r]); console.log(`${key}: ${JSON.stringify(r)}`) }
  note('standing still, on the bar', await page.evaluate(() => { const w = window.__watch(20000); window.__calm = true; return w }))
  note('first time in hand', await page.evaluate(async (n) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain, w = window.__watch(9000); t.getState().selectSlot(n); return w }, at))
  note('first raise', await page.evaluate(async () => { const v = await import('/src/store/useVoidsiren.ts'), w = window.__watch(4000); v.raiseVoidsiren(true); return w }))
  if (process.env.PLAY) note('a minute of playing', await page.evaluate(async () => {
    let i = 0, drawn = 0
    const k = [...document.querySelectorAll('.voidsiren__key')], box = document.querySelector('.voidsiren__fan').getBoundingClientRect(), el = document.querySelector('.voidsiren__fan polygon'), run = { on: true }
    const each = () => { drawn++; if (run.on) requestAnimationFrame(each) }
    requestAnimationFrame(each)
    const play = setInterval(() => { const e = k[(i++ * 4) % 19]; for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 77, clientX: box.left + parseFloat(e.style.left), clientY: box.top + parseFloat(e.style.top) - 20 })) }, 160)
    const r = await window.__watch(60000); clearInterval(play); run.on = false
    return { ...r, pictures: drawn }
  }))
  check(way, 'it is raised', await playing(page)); check(way, 'no errors', errors.length === 0)
  await browser.close()
}
for (const [what, all] of [...rows].sort(([a], [b]) => (a < b ? -1 : 1))) { const mid = (k) => all.map((r) => r[k]).sort((a, b) => a - b)[all.length >> 1]; console.log(`middle of ${all.length}  ${what}: longest between frames ${mid('gap')} ms, longest at one go ${mid('task')}, waiting on drawing calls ${mid('gl')}, programs ${mid('linked')}${all[0].pictures ? `, pictures drawn in the minute ${mid('pictures')}` : ''}`) }
console.log(failed ? `${failed} FAILED` : 'all ok')
process.exit(failed ? 1 : 0)
