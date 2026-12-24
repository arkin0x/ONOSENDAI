/**
 * ride-paid-shots.mjs: RIDE PAID, the bar of a paid ride that stopped short of landing (hud/HyperspaceBar.tsx): at rest in
 * GO and in VIEW, FORFEIT after its first press, and the first step's question over it. The ride is stood in for, on this
 * page's own throwaway chain; CANCEL and the rest are really pressed.
 *
 * Measured: every part of the HUD before the ride, under way and with the bar up; the bar clear of all of them and of the
 * middle of the screen. Nothing reaches a relay or HOSAKA, as in ride-hud-shots.mjs.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/ride-paid-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '360x800', viewport: { width: 360, height: 800 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
let bad = 0
let events = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }

/** The mode's own parts, each by what it is. */
const PARTS = {
  menu: '.hamburger-menu', chat: '.chatdock__chip:not(.goalgroup, .starchip, .goalchip)', star: ':is(.terraindock__btn--star, .viewstar, .goalgroup > .starchip)', bag: '.terraindock__btn--bag',
  mode: ':is(.terraindock__btn--view, .touchops__recall)', slot1: '[data-hotbar-slot="0"]', slot9: '[data-hotbar-slot="8"]',
  move: '.walkstick-home', jump: '.touchpad__key--jump', down: ':is(.walkside) .touchpad__key--down', look: '.walklook',
  air: '.terrain-air', place: '.terrain-act--place', smash: '.terrain-act--smash', gravity: '.terrain-gravity', nudge: '.nudgebtn', scan: '.scanvisor', compass: '.compass-3d',
}
/** Everything of the HUD that may not stand on another part of it. */
const SOLID = { ...PARTS, mark: '.hosaka-pulse', line: '.linescrub__chip', bar: '.hyperbar--ride', fold: '.chipfold', survey: '.terrain-act--survey', next: '.nextchip' }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const { name, ...opts } of SCREENS) {
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => {
      if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
      ws.onMessage((raw) => {
        let m; try { m = JSON.parse(String(raw)) } catch { return }
        if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
        else if (m[0] === 'EVENT') { events++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) }
      })
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(60000)
    page.on('pageerror', (e) => say(false, `[${name}] page error: ${e.message}`))
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`     [${name}] the page loaded`) })
    // Captured, the mouse is the triangle's. Headless Chromium reports a captured mouse's movement wrongly, so the movement
    // is handed to the capturing canvas as a desktop browser reports it. Pressed, by the browser's own button, only once
    // the triangle stands on the spot.
    const at = () => page.evaluate(async () => { const v = await import('/src/hooks/virtualCursor.ts'); return v.virtualCursorOn() ? v.virtualCursorAt() : null })
    const pressAt = async (to, what) => {
      const t = await at()
      if (t) {
        await page.evaluate(([dx, dy]) => { document.pointerLockElement.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, movementX: dx, movementY: dy })) }, [to[0] - t.x, to[1] - t.y])
        const n = await at()
        if (!n || n.x !== to[0] || n.y !== to[1]) throw new Error(`${what}: the triangle is at ${JSON.stringify(n)}, not at ${to}: not pressed`)
      } else await page.mouse.move(...to)
      const under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return `${e?.tagName} ${e?.className} ${e?.textContent?.slice(0, 20)}` }, to)
      console.log(`     [${name}] ${what}: the ${t ? 'triangle' : 'free mouse'} at ${JSON.stringify(t ? await at() : to)}, on "${under}"`)
      await page.mouse.down()
      await page.mouse.up()
    }
    // Its own moves of a captured mouse are kept out (backwards, and a jump of minus the mouse's place within a press), first of all.
    await page.addInitScript(() => { window.addEventListener('pointermove', (e) => { if (e.isTrusted && document.pointerLockElement) e.stopImmediatePropagation() }, true) })
    const press = async (loc) => {
      if (opts.hasTouch) return loc.tap()
      // GO's mouse looks around until Esc frees it, as for every button of the HUD. A browser does that itself and tells
      // the page nothing of the key; headless Chromium does not, so it is let go here the same way.
      if (await page.evaluate(() => document.pointerLockElement !== null) && !await at()) {
        await page.evaluate(() => document.exitPointerLock())
        await page.waitForTimeout(400)
        const held = await page.evaluate(() => document.pointerLockElement !== null)
        console.log(`     [${name}] Esc: the mouse is ${held ? 'still captured' : 'free'}`)
      }
      const b = await loc.boundingBox()
      return pressAt([Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)], (await loc.innerText()) || 'button')
    }
    await page.goto(URL)
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    })
    await page.waitForTimeout(1000)
    if (await page.locator('.hud__col, .mobile-overlay').first().isVisible().catch(() => false)) { await press(page.locator('.hamburger-menu')); await page.waitForTimeout(800) }

    const shot = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.png`, timeout: 120000 })
    /** A ride under way at HOSAKA, paid for and bound to the boarding this chain ends with. */
    const ride = () => page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { enterHyperspaceTemplate } = await import('/src/lib/events.ts')
      const { saveCloudJob } = await import('/src/lib/cloud.ts')
      ;(await import('/src/hud/HyperspacePanel.tsx')).returnToAvatarForRide()
      const s = cs.getState()
      const coordHex = s.coordHex()
      const enter = await s.signEvent(enterHyperspaceTemplate({ createdAt: s.events.at(-1).created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex, proofHash: 'a'.repeat(64) }))
      const zero = { x: '0', y: '0', z: '0' }
      const job = { version: 1, jobId: 'stand-in-ride', pollToken: 'x', action: 'ride', stage: 'computing', pubkey: s.identity.pubkey, from: zero, to: zero, plane: s.plane, prevEventId: enter.id, costMsats: 21000, createdAt: Date.now() - 60000, deposit: null, ride: { fromHeight: 849965, toHeight: 850000, asOf: 850100, toCoordHex: '1'.repeat(64) } }
      saveCloudJob(job)
      cs.setState({ events: [...s.events, enter], prevEventId: enter.id, transit: { stage: 'boarded', enterEventId: enter.id, enterCoordHex: coordHex }, cloud: { ...s.cloud, status: 'computing', progress: 0.34, rideError: null, startedAt: Date.now() - 60000, job } })
    })
    const now = () => page.evaluate(async () => {
      const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const { loadCloudJob } = await import('/src/lib/cloud.ts')
      return { signed: s.events.length, boarded: s.transit !== null, kept: loadCloudJob(s.identity.pubkey) !== null, mode: (await import('/src/store/padMode.ts')).currentPadMode() }
    })
    const read = () => page.evaluate((solid) => {
      const seen = (e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && r.width > 0 && r.height > 0 }
      const box = {}
      for (const [k, sel] of Object.entries(solid)) {
        const e = [...document.querySelectorAll(sel)].find(seen)
        if (e) { const r = e.getBoundingClientRect(); box[k] = [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10) }
      }
      return { box, size: [innerWidth, innerHeight] }
    }, SOLID)
    const meet = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1
    const moved = (a, b, keys) => keys.filter((k) => !!a[k] !== !!b[k] || (a[k] && a[k].some((n, i) => Math.abs(n - b[k][i]) > 1))).map((k) => `${k} ${JSON.stringify(a[k])} -> ${JSON.stringify(b[k])}`).join('; ')
    const KEYS = [...Object.keys(PARTS), 'next', 'fold']
    const words = () => page.locator('.hyperbar--ride').innerText().then((t) => t.replace(/\s+/g, ' ')).catch(() => 'none')
    const resume = page.locator('.hyperbar--ride').getByRole('button', { name: 'RESUME' })
    const end = page.locator('.hyperbar--ride .hyperbar__end').last()
    /** Both presses as close as a hand makes them: a picture between them can outlast the lit button. */
    const twice = async () => { await press(end); await page.waitForTimeout(550); await press(end) }
    const rested = async (what, before, riding, edge = 0.25) => {
      const s = await read()
      await shot(what)
      const at = `[${name}] ${what}`
      console.log(`     ${at}: "${await words()}" bar ${JSON.stringify(s.box.bar)} ${JSON.stringify(await now())}`)
      say(!!s.box.bar && await resume.count() === 1 && (await end.innerText()) === 'FORFEIT', `${at}: RIDE PAID with RESUME and FORFEIT`)
      if (!s.box.bar) return s
      const b = s.box.bar, [w, h] = s.size
      say(!meet(b, [w * edge, h * edge, w * (1 - edge), h * (1 - edge)]), `${at}: the bar is clear of the middle ${Math.round(100 - 200 * edge)}% of the screen`)
      const over = Object.entries(s.box).filter(([k, o]) => k !== 'bar' && meet(b, o)).map(([k]) => k)
      say(over.length === 0, `${at}: the bar covers nothing ${over.join(' ')}`)
      say(b[0] >= 0 && b[2] <= w, `${at}: the bar is whole on the screen`)
      const m1 = moved(before.box, s.box, KEYS)
      say(m1 === '', `${at}: nothing moved since before the ride ${m1}`)
      const m2 = moved(riding.box, s.box, KEYS)
      say(m2 === '', `${at}: nothing moved as the ride's bar became RIDE PAID ${m2}`)
      return s
    }
    // What HOSAKA's side of it goes through here, and why: the network is refused, so nothing answers.
    await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      cs.subscribe((s, was) => { if (s.cloud.status !== was.cloud.status) console.log(`TRACE cloud ${was.cloud.status} -> ${s.cloud.status} ${s.cloud.message ?? s.cloud.rideError ?? ''} ${new Error().stack.split('\n').slice(5, 9).map((l) => l.trim().replace(/\(?http.*?\/src\//, '').replace(/\?t=\d+/, '')).join(' < ')}`) })
    })
    page.on('console', (m) => { if (m.text().startsWith('TRACE')) console.log(`     [${name}] ${m.text()}`) })
    const dialog = page.locator('.modal[aria-label="You have a paid ride from here."]')
    await page.evaluate(async () => { const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); if (s.events.length === 0) await s.signSpawn() })

    for (const mode of ['go', 'view']) {
      await page.evaluate(async (mode) => {
        const pm = await import('/src/store/padMode.ts')
        if (mode === 'go') pm.enterTerrainMode(); else pm.switchMode('view')
      }, mode)
      await page.waitForTimeout(6000)
      const card = page.getByRole('button', { name: /close|dismiss/i }).first()
      if (await card.isVisible().catch(() => false)) { await press(card); await page.waitForTimeout(800) }
      // A button under the mouse stands a little larger: off them all.
      if (!opts.hasTouch) { await page.mouse.move(720, 640); await page.waitForTimeout(600) }
      const start = await now()
      const before = await read()
      await shot(`${mode}-1-before`)
      await ride()
      await page.waitForTimeout(5000)
      const riding = await read()
      await shot(`${mode}-2-ride`)
      await twice()
      await page.waitForTimeout(6500)
      const s = await rested(`${mode}-3-ride-paid`, before, riding)
      const n = await now()
      say(n.kept && !n.boarded && n.mode === start.mode, `[${name}] ${mode}: CANCEL leaves the line for ${n.mode} (${start.mode} before), the ride kept`)

      await press(end)
      await page.waitForTimeout(550)
      const lit = await read()
      const lits = await end.innerText()
      await shot(`${mode}-4-forfeit-lit`)
      say(lits === 'FORFEIT?' && (await now()).kept, `[${name}] ${mode}: the first press only asks (${lits})`)
      const m = moved(s.box, lit.box, [...KEYS, 'bar'])
      say(m === '', `[${name}] ${mode}: nothing moved as it asks ${m}`)
      await page.waitForTimeout(3500)
      say((await end.innerText()) === 'FORFEIT', `[${name}] ${mode}: left alone, it is FORFEIT again`)

      if (mode === 'go') {
        const was = await now()
        await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().press('right'); w.getState().settle() })
        await dialog.waitFor({ timeout: 15000 })
        await page.waitForTimeout(1500)
        await shot('go-5-question')
        const q = await now()
        say(q.kept && q.signed === was.signed, `[${name}] the first step asks, nothing signed, the ride kept`)
        await press(dialog.locator('.modal-close').first())
        for (let i = 0; i < 20 && await dialog.count() > 0; i++) await page.waitForTimeout(200)
        await page.waitForTimeout(2500)
        await rested('go-6-put-aside', before, riding)
        // RESUME, in GO: the ride goes on. Nothing answers for HOSAKA here, so it comes back to RIDE PAID by itself, with why.
        const seen = page.evaluate(async () => {
          const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
          const out = []
          const off = cs.subscribe((s, was) => { if (s.cloud.status !== was.cloud.status) out.push(s.cloud.status) })
          await new Promise((r) => setTimeout(r, 12000))
          off()
          return out
        })
        await press(resume)
        const went = await seen
        console.log(`     [${name}] RESUME in GO: ${went.join(' > ')} ${JSON.stringify(await now())}`)
        say(went.includes('computing') && !went.includes('idle') && (await now()).kept, `[${name}] RESUME in GO sets the ride going, and nothing here lets go of it`)
        await shot('go-7-resumed')
        // HOSAKA never answers: RIDE PAID again, with why, back in GO.
        await resume.waitFor({ timeout: 240000 })
        await page.waitForTimeout(6500)
        // A reason is a line or two more.
        await rested('go-8-why', before, riding, 0.3)
        say((await now()).kept && (await now()).mode === start.mode, `[${name}] no answer from HOSAKA: the ride is kept, and GO is back`)
      }
      await twice()
      await page.waitForTimeout(3000)
      const g = await now()
      say(!g.kept && (await words()) === 'none', `[${name}] ${mode}: the second press gives it up and the bar is gone`)
      const m3 = moved(before.box, (await read()).box, KEYS)
      say(m3 === '', `[${name}] ${mode}: afterwards all stands as before the ride ${m3}`)
    }
    await ctx.close()
  }
} finally { await browser.close() }
say(events === 0, `no event was sent to any relay (${events})`)
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
