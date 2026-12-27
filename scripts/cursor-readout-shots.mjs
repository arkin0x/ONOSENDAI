/**
 * cursor-readout-shots.mjs: VIEW's cursor readout (hud/CursorReadout.tsx; owner, 2026-12-13 and 2026-12-27): the
 * cursor's distance, OPS, K and LCA per axis while the cursor is off your avatar in VIEW.
 *
 * At 412x915, 360x800, 915x412, 844x390 (touch) and 2000x1248: VIEW (free) from MAIN, the readout hidden with the cursor on
 * the avatar; the cursor stepped off, the readout up and meeting none of the reticle's middle, the NUDGE pad, SCAN,
 * HOP HERE, RECALL, ROUTE, the compass or the gravity chip, with NUDGE shut and open; then RECALL, and it hides again.
 * Its figures are checked against estimateHopCost for the same two places. Then, at 412x915, the time a frame takes
 * while the cursor is stepped every 33 ms (a held key), with the readout and without it (NOPERF=1 skips this).
 *
 * Never publishes: LOCAL mode, every socket is answered here (EOSE to a REQ, OK false to an EVENT), every other host
 * blocked.
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   node scripts/cursor-readout-shots.mjs http://localhost:53xx/ <out dir> [only size names...]
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5391/', OUT = 'cursor-readout', ...ONLY] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const ALL = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '360x800', w: 360, h: 800, touch: true },
  { name: '915x412', w: 915, h: 412, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '2000x1248', w: 2000, h: 1248, touch: false },
]
const SIZES = ONLY.length ? ALL.filter((s) => ONLY.includes(s.name)) : ALL
const PERF = !process.env.NOPERF
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)
const OTHERS = {
  compass: '.compass-3d', hop: '.viewhop', recall: '.touchops__recall', scan: '.scanvisor', nudge: '.nudgebtn',
  pad: '.touchpad', routebtn: '.routebtn', gravity: '.terrain-gravity', viewbtn: '.touchops__commit.is-view',
  dock: '.terraindock--view', menu: '.hamburger-menu', hudline: '.hud-line', planechip: '.planechip',
  recentre: '.recentre', viewmenu: '.viewmenu', route: '.routeov', stack: '.instruments__group > *', fly: '.flyorbs',
  panels: 'section.panel',
}
function measure(sels) {
  const box = (e) => {
    if (!e) return null
    const cs = getComputedStyle(e)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
  }
  const out = Object.fromEntries(Object.entries(sels).map(([k, sel]) => [k, [...document.querySelectorAll(sel)].map(box).filter(Boolean)]))
  // The reticle's middle: the aim at the screen's middle, and the cursor's own mark round it.
  const cx = innerWidth / 2, cy = innerHeight / 2
  out.reticle = [{ l: cx - 28, t: cy - 28, r: cx + 28, b: cy + 28 }]
  out.readout = [...document.querySelectorAll('.cursorreadout')].map(box).filter(Boolean)
  return out
}
const meet = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5

async function openView(size, stub = false) {
  const ctx = await browser.newContext(size.touch
    ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' }
    : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1, serviceWorkers: 'block' })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  // Without the readout, for the frame-time comparison: its module answered with one that draws nothing.
  if (stub) await ctx.route(/\/src\/hud\/CursorReadout\.tsx/, (r) => r.fulfill({ contentType: 'application/javascript', body: 'export function CursorReadout() { return null }\n' }))
  await ctx.routeWebSocket(/.*/, (ws) => {
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe']))
    })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__scene, null, { timeout: 120_000 })
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  await settle(page, 6000)
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE|NOT NOW/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast')); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }
  await page.evaluate(() => document.activeElement?.blur?.())
  // VIEW, free (the camera off you, the cursor yours to move), as a drag from VIEW behind you opens it.
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).openFreeView())
  await settle(page, 2500)
  return { ctx, page }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const label = size.name
  const { ctx, page } = await openView(size)
  check(await page.evaluate(() => window.__store.getState().viewing()), `${label}: VIEW is up`)
  const shown = () => page.evaluate(() => { const e = document.querySelector('.cursorreadout'); return !!e && !e.classList.contains('is-away') && getComputedStyle(e).visibility !== 'hidden' })
  check(!(await shown()), `${label}: no readout with the cursor on the avatar`)
  await page.screenshot({ path: `${OUT}/${label}-0-on-avatar.png` })

  // Off the avatar: three steps right, two up, one away (the store's own moves, as the pad's keys make).
  await page.evaluate(() => {
    const s = window.__store.getState(); const ax = s.axes()
    for (let i = 0; i < 3; i++) s.moveCursor({ axis: ax.right.axis, dir: ax.right.dir })
    for (let i = 0; i < 2; i++) s.moveCursor({ axis: ax.up.axis, dir: ax.up.dir })
    s.moveCursor({ axis: ax.out.axis, dir: -ax.out.dir })
  })
  await settle(page, 1200)
  check(await shown(), `${label}: the readout shows with the cursor off the avatar`)
  const figures = await page.evaluate(async () => {
    const { estimateHopCost } = await import('/node_modules/cyberspace-core/dist/index.js')
    const { hopPlane, MAX_COMPUTE_HEIGHT } = await import('/src/store/useCyberspace.ts')
    const s = window.__store.getState(); const p = s.position, c = s.cursor
    const e = estimateHopCost(p.x, p.y, p.z, c.x, c.y, c.z, hopPlane(s), MAX_COMPUTE_HEIGHT)
    const t = (sel) => document.querySelector(`.cursorreadout ${sel}`)?.textContent ?? null
    return { want: { k: String(e.terrainK), x: String(e.lcaX), y: String(e.lcaY), z: String(e.lcaZ) }, got: { k: t('[data-v="k"]'), x: t('[data-v="x"]'), y: t('[data-v="y"]'), z: t('[data-v="z"]'), ops: t('[data-v="ops"]'), dist: t('[data-v="dist"]') } }
  })
  console.log(`${label}: ${JSON.stringify(figures)}`)
  for (const k of ['k', 'x', 'y', 'z']) check(figures.got[k] === figures.want[k], `${label}: ${k} reads ${figures.got[k]}, estimateHopCost says ${figures.want[k]}`)
  for (const nudge of ['shut', 'open', 'open-route-on']) {
    if (nudge === 'open-route-on') {
      // ROUTE on: its plan over VIEW's row, right of NUDGE's arrows.
      await page.evaluate(async () => (await import('/src/store/routePlan.ts')).useRoutePlan.setState({ on: true }))
      await settle(page, 1500)
    }
    if (nudge === 'open') {
      // A click of its own toggles NUDGE (a keyboard's, TalkBack's), as a finger's press does.
      await page.evaluate(() => document.querySelector('.nudgebtn')?.click())
      await settle(page, 900)
    }
    await page.screenshot({ path: `${OUT}/${label}-${nudge === 'shut' ? 1 : nudge === 'open' ? 2 : 3}-off-avatar-nudge-${nudge}.png` })
    const r = await page.evaluate(`(${measure.toString()})(${JSON.stringify(OTHERS)})`)
    console.log(`${label} NUDGE ${nudge}: ${JSON.stringify(r)}`)
    const ro = r.readout[0]
    if (!ro) { check(false, `${label} NUDGE ${nudge}: no readout box`); continue }
    check(ro.l >= 0 && ro.t >= 0 && ro.r <= size.w && ro.b <= size.h, `${label} NUDGE ${nudge}: on screen ${JSON.stringify(ro)}`)
    for (const [k, boxes] of Object.entries(r)) {
      if (k === 'readout') continue
      for (const b of boxes) check(!meet(ro, b), `${label} NUDGE ${nudge}: clear of ${k}`)
    }
  }
  // The widest figures (a cursor about 2^84 away on every axis: tens of yotta gibsons, two-digit LCA heights): the plate
  // keeps its size, nothing wraps.
  const plateBox = () => page.evaluate(() => { const r = document.querySelector('.cursorreadout').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) } })
  const near = await plateBox()
  await page.evaluate(() => {
    const s = window.__store.getState(); const p = s.position; const far = 1n << 84n
    const away = (v) => (v >= far ? v - far + 12345n : v + far - 12345n)
    window.__store.setState({ cursor: { ...s.cursor, x: away(p.x), y: away(p.y), z: away(p.z) } })
  })
  await settle(page, 1200)
  const wide = await plateBox()
  const farText = await page.evaluate(() => document.querySelector('.cursorreadout')?.innerText.replace(/\s+/g, ' '))
  console.log(`${label}: far cursor reads "${farText}"; plate ${JSON.stringify(near)} near, ${JSON.stringify(wide)} far`)
  check(near.w === wide.w && near.h === wide.h, `${label}: the plate keeps its size with the widest figures`)
  await page.screenshot({ path: `${OUT}/${label}-4-far-cursor.png` })
  // RECALL: the cursor back on the avatar, and the readout goes.
  await page.evaluate(() => { const s = window.__store.getState(); window.__store.setState({ cursor: { ...s.cursor, x: s.position.x, y: s.position.y, z: s.position.z } }) })
  await settle(page, 900)
  check(!(await shown()), `${label}: the readout hides with the cursor back on the avatar`)
  await ctx.close()
}

if (PERF) {
  // The time a frame takes while the cursor is stepped every 33 ms (a held arrow key) for 4 s, at 412x915, with the
  // readout and without it (its module swapped for one that draws nothing), twice each, alternating.
  const size = ALL[0]
  // The main thread's own work over the run (Chrome's counters: script, style, layout), so the 3D view drawn in software
  // here, a few frames a second, does not hide what the readout adds to each step.
  const held = async (page) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
    const a = await metric()
    const frames = await heldFrames(page)
    const b = await metric()
    const ms = (k) => +(((b[k] - a[k]) * 1000) / 120).toFixed(3)
    return { ...frames, perStepMs: { script: ms('ScriptDuration'), style: ms('RecalcStyleDuration'), layout: ms('LayoutDuration'), task: ms('TaskDuration') } }
  }
  const heldFrames = (page) => page.evaluate(async () => {
    const ax = window.__store.getState().axes()
    const times = []; let last = performance.now(); let on = true
    const tick = (t) => { times.push(t - last); last = t; if (on) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    for (let i = 0; i < 120; i++) {
      const a = [ax.right, ax.up, ax.out][i % 3]
      window.__store.getState().moveCursor({ axis: a.axis, dir: i % 6 < 3 ? a.dir : -a.dir })
      await new Promise((r) => setTimeout(r, 33))
    }
    on = false
    times.shift()
    times.sort((a, b) => a - b)
    const mean = times.reduce((a, b) => a + b, 0) / times.length
    return { frames: times.length, mean: +mean.toFixed(1), p50: +times[Math.floor(times.length / 2)].toFixed(1), p95: +times[Math.floor(times.length * 0.95)].toFixed(1) }
  })
  const results = { with: [], without: [] }
  for (const round of [0, 1, 2]) {
    for (const variant of ['with', 'without']) {
      const { ctx, page } = await openView(size, variant === 'without')
      await page.evaluate(() => { const s = window.__store.getState(); const ax = s.axes(); s.moveCursor({ axis: ax.right.axis, dir: ax.right.dir }) })
      await settle(page, 1500)
      results[variant].push(await held(page))
      if (variant === 'with' && round === 0) {
        const cost = await page.evaluate(async () => {
          const { readoutFigures } = await import('/src/hud/CursorReadout.tsx')
          const s = window.__store.getState()
          const t0 = performance.now()
          for (let i = 0; i < 500; i++) readoutFigures(s.position, { ...s.cursor, x: s.cursor.x + BigInt(i) }, 0)
          return +((performance.now() - t0) / 500).toFixed(3)
        })
        console.log(`PERF ${size.name}: one step's figures (estimateHopCost, distance, words) ${cost} ms`)
      }
      await ctx.close()
    }
  }
  console.log(`PERF ${size.name} held key, readout shown: ${JSON.stringify(results.with)}`)
  console.log(`PERF ${size.name} held key, no readout:   ${JSON.stringify(results.without)}`)
  const avg = (rs, k) => +(rs.reduce((t, r) => t + r.perStepMs[k], 0) / rs.length).toFixed(3)
  for (const k of ['script', 'style', 'layout', 'task']) console.log(`PERF ${size.name} per step, ${k}: ${avg(results.with, k)} ms with, ${avg(results.without, k)} ms without, +${(avg(results.with, k) - avg(results.without, k)).toFixed(3)} ms`)
}
await browser.close()
console.log(fails.length ? `${fails.length} failure(s)` : 'all good')
process.exit(fails.length ? 1 : 0)
