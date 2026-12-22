/**
 * paid-hop-shots.mjs: "You have a paid hop from here." over GO (store/paidRide.ts, hud/PaidRideAsk.tsx), and where putting
 * it aside leaves you. The paid hop is stood in for: the record HOSAKA's hop leaves, on this page's own throwaway chain.
 *
 * Measured: the camera at every frame from the ✕ on, with steps walked ahead of the chain, beside the same steps ended by
 * STOP with nothing paid. Nothing reaches a relay or HOSAKA, as in paid-ride-shots.mjs.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/paid-ride-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
let bad = 0
let events = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }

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

    const keepHop = () => page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { saveCloudJob } = await import('/src/lib/cloud.ts')
      if (cs.getState().events.length === 0) await cs.getState().signSpawn()
      const s = cs.getState()
      const wire = (p) => ({ x: String(p.x), y: String(p.y), z: String(p.z) })
      const p = s.position
      const job = { version: 1, jobId: 'stand-in-hop', pollToken: 'x', action: 'hop', stage: 'computing', pubkey: s.identity.pubkey, from: wire(p), to: wire({ ...p, x: p.x ^ (1n << 20n) }), plane: s.headPlane, prevEventId: s.prevEventId, costMsats: 21000, createdAt: Date.now() - 60000, deposit: null }
      saveCloudJob(job)
      cs.setState({ cloud: { ...s.cloud, status: 'idle', job } })
    })
    const shot = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.png` })
    const now = () => page.evaluate(async () => {
      const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
      const { loadCloudJob } = await import('/src/lib/cloud.ts')
      return { signed: s.events.length, kept: loadCloudJob(s.identity.pubkey) !== null, mode: (await import('/src/store/padMode.ts')).currentPadMode(), queue: w.queue.length, ahead: Math.abs(Number(s.cursor.x - s.position.x)) + Math.abs(Number(s.cursor.y - s.position.y)) + Math.abs(Number(s.cursor.z - s.position.z)), said: s.proof.message }
    })
    const walkOn = (n) => page.evaluate(async (n) => { const w = (await import('/src/store/useWalk.ts')).useWalk; for (let i = 0; i < n; i++) w.getState().press('right'); w.getState().settle() }, n)
    // Every frame: the camera, less where the scene is anchored, and how far the cursor stands from the chain's place.
    const watch = () => page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      window.track = []
      window.tracking = true
      const t0 = performance.now()
      const base = cs.getState().position
      const tick = () => {
        const c = window.__camera.position, s = cs.getState()
        window.track.push([Math.round(performance.now() - t0), +(c.x + Number(s.anchor.x - base.x)).toFixed(2), +(c.y + Number(s.anchor.y - base.y)).toFixed(2), +(c.z + Number(s.anchor.z - base.z)).toFixed(2), Number(s.cursor.x - s.position.x) + Number(s.cursor.z - s.position.z)])
        if (window.tracking) requestAnimationFrame(tick)
      }
      tick()
    })
    const track = async (what) => {
      const t = await page.evaluate(() => { window.tracking = false; return window.track })
      const same = (a, b) => a.slice(1).every((v, i) => Math.abs(v - b.slice(1)[i]) < 0.02)
      const turns = t.filter((f, i) => i === 0 || i === t.length - 1 || !same(f, t[i - 1]) || !same(f, t[i + 1]))
      const d = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3])
      const biggest = Math.max(0, ...t.slice(1).map((f, i) => d(f, t[i])))
      console.log(`     [${name}] ${what}: ${t.length} frames, the camera went ${d(t[0], t.at(-1)).toFixed(2)} in all, ${biggest.toFixed(2)} in its biggest frame`)
      console.log(`     [${name}] ${what}: [ms, x, y, z, cursor from the chain] ${JSON.stringify(turns.slice(0, 40))}`)
    }
    const dialog = page.locator('.modal[aria-label="You have a paid hop from here."]')
    // Not waited for here: a slow frame outlives the call that waits on the page's own promise.
    const later = (path, what) => page.evaluate(([path, what]) => { void import(path).then((m) => setTimeout(() => { if (what === 'exit') m.switchMode('view'); else if (what === 'stop') m.useWalk.getState().stop(); else m.enterTerrainMode() }, 0)) }, [path, what])
    const go = async () => { await later('/src/store/padMode.ts', 'go'); await page.waitForTimeout(6000) }
    const signer = (hold) => page.evaluate(async (hold) => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace; if (hold) { window.realSign = cs.getState().signEvent; cs.setState({ signEvent: () => new Promise(() => {}) }) } else cs.setState({ signEvent: window.realSign }) }, hold)
    await page.evaluate(async () => { const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); if (s.events.length === 0) await s.signSpawn() })
    await go()
    say((await now()).mode === 'terrain', `[${name}] GO is open`)

    // Today's own way back, for measure: steps ended by STOP before they land, nothing paid.
    await signer(true)
    await walkOn(4)
    await page.waitForTimeout(2500)
    console.log(`     [${name}] before STOP ${JSON.stringify(await now())}`)
    await watch()
    await later('/src/store/useWalk.ts', 'stop')
    await page.waitForTimeout(4000)
    await track('STOP, nothing paid')
    await signer(false)
    await page.waitForTimeout(500)

    // The paid hop kept, four steps made: the question, put aside.
    await keepHop()
    const before = await now()
    await shot('1-before')
    await walkOn(4)
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(1500)
    const up = await now()
    console.log(`     [${name}] the question ${JSON.stringify(up)}`)
    say(up.signed === before.signed && up.kept, `[${name}] the question is up, nothing signed, nothing given up`)
    await shot('2-question')
    await watch()
    await press(dialog.locator('.modal-close').first())
    for (let i = 0; i < 20 && await dialog.count() > 0; i++) await page.waitForTimeout(200)
    await shot('3-aside-at-once')
    await page.waitForTimeout(3000)
    await track('put aside in GO')
    await shot('4-aside-later')
    const a = await now()
    console.log(`     [${name}] put aside ${JSON.stringify(a)}`)
    say(a.kept && a.signed === before.signed && a.queue === 0 && a.ahead === 0, `[${name}] put aside: the hop kept, nothing signed, no step waiting, and you stand where the chain has you`)

    // Steps still owed from GO as it was left, the question put aside outside GO; GO opened again, and put aside there.
    await walkOn(3)
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(700)
    await later('/src/store/padMode.ts', 'exit')
    await page.waitForTimeout(2500)
    console.log(`     [${name}] GO left with the question up: asked ${await dialog.count()} ${JSON.stringify(await now())}`)
    await shot('5-left-go')
    if (await dialog.count() > 0) { await press(dialog.locator('.modal-close').first()); await page.waitForTimeout(1500) }
    console.log(`     [${name}] put aside there ${JSON.stringify(await now())}`)
    say((await now()).mode !== 'terrain' && (await now()).signed === before.signed, `[${name}] GO is left, and nothing signed`)
    await go()
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(1000)
    console.log(`     [${name}] GO again: asked ${await dialog.count()} ${JSON.stringify(await now())}`)
    await shot('6-go-again')
    await watch()
    await press(dialog.locator('.modal-close').first())
    await page.waitForTimeout(3000)
    await track('GO again with steps owed, put aside')
    await shot('6-go-again-aside')
    const b = await now()
    say(b.kept && b.signed === before.signed && b.queue === 0 && b.ahead === 0, `[${name}] put aside in GO again: you stand where the chain has you`)
    await page.evaluate(async () => { (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().discardCloudJob() })
    await page.waitForTimeout(3000)
    say((await now()).signed === before.signed, `[${name}] the hop discarded after that: no step comes back`)

    // FORFEIT: the hop given up, the steps land.
    await keepHop()
    await walkOn(2)
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(700)
    await press(dialog.getByRole('button', { name: 'FORFEIT' }))
    let gone = await now()
    for (let i = 0; i < 60 && (gone.signed === before.signed || gone.queue > 0); i++) { await page.waitForTimeout(500); gone = await now() }
    console.log(`     [${name}] FORFEIT ${JSON.stringify(gone)}`)
    say(!gone.kept && gone.signed > before.signed && gone.ahead === 0, `[${name}] FORFEIT gives the hop up and the steps land`)
    await shot('7-left')
    await ctx.close()
  }
} finally { await browser.close() }
say(events === 0, `events sent: ${events}`)
if (bad) { console.log(`${bad} BAD`); process.exit(1) }
