/**
 * skiff-shots.mjs: the black-metal Skiff in the app (lib/ships/skiff), at 390x844 with a finger, 844x390 with a finger
 * and 1440x900 with a mouse, in the full look and (on the phone) the simple look for a weak phone (?skiff=simple):
 *   k1-slot          the hotbar slot's picture, four times its size
 *   k2-seat          seated, stopped
 *   k3-cruise        the second throttle step
 *   k4-burn          the afterburner
 *   k5-behind        VIEW: the ship from behind, cruising
 *   k6-behind-burn   from behind on the afterburner
 *   k7-out-space     out of the ship in open space
 *   k7-out-terrain   out of it next to terrain
 *
 * It checks what it sees: the head-up display's panels overlap none of the app's own controls (their boxes are read
 * from the page), the cockpit and the outside are each drawn only when they should be, and the display's numbers are
 * the flight's. In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/skiff-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/skiff-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '390x844-simple', simple: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  // The report a phone gives of itself (?skiff=check, src/lib/ships/skiff/check.ts): seen once, at phone size.
  { name: '390x844-check', report: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '844x390', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
/** The app's own controls the display must stay clear of. */
const CONTROLS = ['.terrain-hotbar', '.ship-throttle', '.walkside', '.terraindock__plate--menu', '.terraindock__plate--chat', '.terrain-tools', '.lookball', '.terrain-act', '.terrain-shipkeys', '.chips', '.minimap', '.compass', '.terraindock']

for (const screen of SCREENS) {
  const { name, simple, report, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  // Never to a relay: every REQ and EVENT is answered here and goes nowhere.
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
  await page.goto(`${URL}?ship=1${simple ? '&skiff=simple' : ''}${report ? '&skiff=check' : ''}`)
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
  const quality = await page.evaluate(async () => (await import('/src/lib/ships/skiff/quality.ts')).skiffQuality())
  if (!report) check(name, `the look is ${simple ? 'simple' : 'full'}`, quality === (simple ? 'simple' : 'full'), quality)

  // The slot's picture, large.
  const slot = page.locator('.terrain-slot--ship').first()
  if (await slot.count()) {
    const b = await slot.boundingBox()
    if (b) await page.screenshot({ path: `${OUT}/k1-slot-${name}.png`, clip: { x: Math.max(0, b.x - 6), y: Math.max(0, b.y - 6), width: b.width + 12, height: b.height + 12 }, scale: 'device' })
    const art = await page.evaluate(() => { const i = document.querySelector('.terrain-slot--ship img'); return i ? { w: i.naturalWidth, h: i.naturalHeight, shown: Math.round(i.getBoundingClientRect().width) } : null })
    check(name, 'the slot shows a picture', !!art && art.w > 0, JSON.stringify(art))
  } else check(name, 'a ship slot is drawn', false)

  const seated = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(1100)
    if (i < 0) return 'no ship on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 1500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check(name, 'seated in the Skiff', seated === 'skiff', String(seated))
  if (report) {
    await page.waitForTimeout(4000)
    const text = await page.evaluate(() => document.querySelector('[data-skiff-check]')?.textContent ?? null)
    await page.screenshot({ path: `${OUT}/k9-check-${name}.png`, timeout: 90000 })
    console.log(`[${name}] the report:\n${text}`)
    check(name, 'the report is on the page, with the chip, the three questions and the look', !!text && /chip: /.test(text) && /power of under zero: /.test(text) && /cockpit look: (full|simple)/.test(text) && /shader trouble: none/.test(text))
    await ctx.close(); continue
  }
  const ship = (fn, arg) => page.evaluate(async ([fn, arg]) => { (await import('/src/store/useShip.ts'))[fn](arg) }, [fn, arg])
  const drawn = () => page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const fv = (await import('/src/store/followView.ts')).useFollowView.getState()
    return { step: f.step, speed: Math.round(f.speed * 10) / 10, burn: Math.round(f.burn * 100) / 100, outside: fv.outside }
  })
  // The display's panels on this screen, from the layout it is built with, against every control's box on the page.
  const clearOfControls = async () => {
    const boxes = await page.evaluate(async ([w, h]) => {
      const hud = await import('/src/lib/ships/skiff/hud.ts')
      const l = hud.hudLayout(w / h)
      return Object.entries(l).map(([k, p]) => { const b = hud.panelBox(p, w / h); return { k, x: b.left * w, y: b.top * h, width: (b.right - b.left) * w, height: (b.bottom - b.top) * h } })
    }, [opts.viewport.width, opts.viewport.height])
    // Every control on the page: each button, each chamfered plate, each small canvas (the map, the compass), and the
    // named ones. The scene's own canvas and anything as big as half the screen are not controls.
    const controls = await page.evaluate(([sels, w, h]) => {
      const out = []
      for (const e of document.querySelectorAll(['button', '[role="button"]', '.chamfered', 'canvas', ...sels].join(','))) {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e)
        if (r.width < 4 || r.height < 4 || r.width * r.height > w * h * 0.5) continue
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue
        if (r.right <= 0 || r.bottom <= 0 || r.left >= w || r.top >= h) continue
        out.push({ what: `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.')}`, x: r.left, y: r.top, width: r.width, height: r.height })
      }
      return out
    }, [CONTROLS, opts.viewport.width, opts.viewport.height])
    const hits = []
    for (const b of controls) for (const p of boxes) if (p.x < b.x + b.width && b.x < p.x + p.width && p.y < b.y + b.height && b.y < p.y + p.height) hits.push(`${p.k} over ${b.what} ${JSON.stringify({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) })}`)
    console.log(`[${name}] ${controls.length} controls on the page; lowest edge of those in the top third ${Math.round(Math.max(0, ...controls.filter((c) => c.y < opts.viewport.height / 3 && c.y + c.height < opts.viewport.height / 2).map((c) => c.y + c.height)))}, highest edge of those in the bottom half ${Math.round(Math.min(opts.viewport.height, ...controls.filter((c) => c.y > opts.viewport.height / 2).map((c) => c.y)))}`)
    console.log(`[${name}] display panels ${JSON.stringify(boxes.map((b) => `${b.k} ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}`))}`)
    return hits
  }
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${step}-${name}.png`, timeout: 90000 }); const s = await drawn(); console.log(`[${name}] ${step} ${JSON.stringify(s)}`); return s }

  await page.waitForTimeout(1500)
  const hits = await clearOfControls()
  check(name, 'the display overlaps none of the app\'s controls', hits.length === 0, hits.join('; '))
  check(name, 'in the seat, stopped', (await shot('k2-seat')).step === 0)
  await ship('setThrottle', 2); await page.waitForTimeout(3500)
  const cruise = await shot('k3-cruise')
  check(name, 'the second step is on', cruise.step === 2, JSON.stringify(cruise))
  await ship('holdBurn', true); await page.waitForTimeout(2500)
  const burn = await shot('k4-burn')
  check(name, 'the afterburner is on', burn.burn > 0.5, JSON.stringify(burn))
  await ship('holdBurn', false); await page.waitForTimeout(800)

  // VIEW: from behind.
  const viewAt = await page.evaluate(() => {
    const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = e?.getBoundingClientRect()
    return b ? [b.left + b.width / 2, b.top + b.height / 2] : null
  })
  if (opts.hasTouch && viewAt) await page.touchscreen.tap(viewAt[0], viewAt[1])
  else await page.keyboard.press('KeyV')
  await page.waitForTimeout(1800)
  await page.waitForTimeout(1500)
  const behind = await shot('k5-behind')
  check(name, 'VIEW shows the ship from outside', behind.outside === true, JSON.stringify(behind))
  await ship('holdBurn', true); await page.waitForTimeout(2200)
  await shot('k6-behind-burn')
  await ship('holdBurn', false); await page.waitForTimeout(1200)
  // From behind at rest: the ship fills about half a phone's width, and none of the flying controls is over it.
  const boxOf = () => page.evaluate(async ([w, h]) => {
    let ship = null
    window.__scene?.traverse((o) => { if (o.name === 'ship-outside') ship = o })
    const cam = window.__camera
    if (!ship || !cam) return null
    ship.updateWorldMatrix(true, false); cam.updateMatrixWorld()
    const mul = (m, [x, y, z, k]) => [0, 1, 2, 3].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12] * k)
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity
    for (const x of [-4.75, 4.75]) for (const y of [-0.95, 0.75]) for (const z of [-6, 3.7]) {
      const p = mul(cam.projectionMatrix.elements, mul(cam.matrixWorldInverse.elements, mul(ship.matrixWorld.elements, [x, y, z, 1])))
      if (p[3] <= 0) return null
      l = Math.min(l, p[0] / p[3]); r = Math.max(r, p[0] / p[3]); t = Math.min(t, -p[1] / p[3]); b = Math.max(b, -p[1] / p[3])
    }
    return { x: ((l + 1) / 2) * w, y: ((t + 1) / 2) * h, width: ((r - l) / 2) * w, height: ((b - t) / 2) * h }
  }, [opts.viewport.width, opts.viewport.height]).catch(() => null)
  const rest = await boxOf()
  if (rest) {
    const share = rest.width / opts.viewport.width
    console.log(`[${name}] from behind at rest the ship is ${Math.round(rest.x)}..${Math.round(rest.x + rest.width)} of ${opts.viewport.width} (${Math.round(share * 100)}% of the width), ${Math.round(rest.y)}..${Math.round(rest.y + rest.height)} down`)
    if (opts.viewport.width < opts.viewport.height) check(name, 'on an upright phone the ship fills about half the width', share > 0.45 && share < 0.7, `${Math.round(share * 100)}%`)
    const over = await page.evaluate((r) => {
      const hit = []
      const named = [...document.querySelectorAll('.ship-throttle')]
      for (const b of document.querySelectorAll('button')) if (/^\s*(JUMP|DOWN)\s*$/.test(b.textContent ?? '')) named.push(b)
      for (const e of named) { const b = e.getBoundingClientRect(); if (b.width > 0 && r.x < b.right && b.left < r.x + r.width && r.y < b.bottom && b.top < r.y + r.height) hit.push(String(e.className).split(' ')[0] || e.textContent) }
      return { hit, seen: named.length }
    }, rest)
    check(name, 'the throttle, JUMP and DOWN are not over the ship', over.hit.length === 0, `${over.hit.join(', ')} (${over.seen} controls looked at)`)
  } else check(name, 'the ship is in front of the camera from behind', false)

  // A slide on the side thrusters, seen from behind: the ship leans into it, the wing on that side the lower one.
  const tips = () => page.evaluate(() => {
    let ship = null
    window.__scene?.traverse((o) => { if (o.name === 'ship-outside') ship = o })
    const cam = window.__camera
    if (!ship || !cam) return null
    ship.updateWorldMatrix(true, false); cam.updateMatrixWorld()
    const mul = (m, [x, y, z, k]) => [0, 1, 2, 3].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12] * k)
    const at = (x) => { const p = mul(cam.projectionMatrix.elements, mul(cam.matrixWorldInverse.elements, mul(ship.matrixWorld.elements, [x, 0, 2, 1]))); return { x: p[0] / p[3], down: -p[1] / p[3] } }
    return { left: at(-4.75), right: at(4.75) }
  }).catch(() => null)
  for (const [side, push] of [['right', 1], ['left', -1]]) {
    await ship('pushSide', push); await page.waitForTimeout(1800)
    const t = await tips()
    await page.screenshot({ path: `${OUT}/k8-slide-${side}-${name}.png`, timeout: 90000 })
    const state = await page.evaluate(async () => { const d = (await import('/src/lib/ships/drive.ts')).shipDrive; const f = await import('/src/store/followView.ts'); return { side: d.side, steer: f.steerNow(), behind: f.following() } }).catch((e) => ({ error: String(e).slice(0, 120) }))
    const lower = t ? (t.right.down > t.left.down ? 'right' : 'left') : 'none'
    check(name, `the throttle pushed ${side} from behind slides (no turn), and the ${side} wing is the lower one`, !!t && lower === side && state.side === push && state.steer === 0, `${JSON.stringify(state)} tips ${JSON.stringify(t)}`)
    await ship('pushSide', 0); await page.waitForTimeout(900)
  }

  // Getting out, in open space and next to terrain: on foot again, WALK still on, the stick back, the throttle gone.
  const terrain = (near) => page.evaluate(async (near) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession, h = t.offsetOf(s, t.headNow())
    // This page's own field, never saved or sent: every chunk round the ship open, then a floor and a wall beside it.
    for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
    let n = 0
    if (near) {
      for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) if (s.world.setCs(h[0] + x, h[1] - 2, h[2] + z, 1)) n++
      for (let y = -1; y <= 3; y++) for (let z = -5; z <= 5; z++) if (s.world.setCs(h[0] + 2, h[1] + y, h[2] + z, 5)) n++
    }
    s.version++
    return n
  }, near)
  const pressShip = () => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(1100))
    await new Promise((r) => setTimeout(r, 2500))
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    return { seated: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null, walking: cs.walking, throttle: document.querySelectorAll('.ship-throttle').length, stick: document.querySelectorAll('.walkstick-home').length }
  })
  await ship('allStop'); await page.waitForTimeout(600)
  for (const [where, near] of [['space', false], ['terrain', true]]) {
    const cells = await terrain(near); await page.waitForTimeout(2500)
    const out = await pressShip()
    await page.screenshot({ path: `${OUT}/k7-out-${where}-${name}.png`, timeout: 90000 })
    check(name, `getting out ${near ? 'next to terrain' : 'in open space'}: on foot, WALK on, no throttle${opts.hasTouch ? ', the stick back' : ''}`, out.seated === null && out.walking && out.throttle === 0 && (!opts.hasTouch || out.stick > 0), `${JSON.stringify(out)} cells ${cells}`)
    const again = await pressShip()
    check(name, `and in again ${near ? 'next to terrain' : 'in open space'}`, again.seated === 'skiff', JSON.stringify(again))
  }
  await ship('allStop')
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
