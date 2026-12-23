/**
 * ride-hud-shots.mjs: the HUD before, during and after a hyperspace ride (hud/RideDock.tsx, store/rideScreen.ts), from GO,
 * from VIEW behind you and from a free VIEW, at phone, foldable and desktop sizes. The ride is stood in for: the state
 * BOARD, RIDE and RIDE VIA HOSAKA leave, never a job, a proof or an event.
 *
 * Each picture is checked too: the mode's own parts stand exactly where they stood before the ride, none of the old pad
 * is there, and nothing of the HUD is off the screen or over another part.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here and an EVENT counts as a
 * failure, LOCAL is set before load. Usage: start the dev server, then
 * node scripts/ride-hud-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/ride-hud-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '412x915', viewport: { width: 412, height: 915 }, ...phone },
  { name: '360x800', viewport: { width: 360, height: 800 }, ...phone },
  { name: '915x412', viewport: { width: 915, height: 412 }, ...phone },
  { name: '844x390', viewport: { width: 844, height: 390 }, ...phone },
  // A foldable, open: nearly square.
  { name: '700x815', viewport: { width: 700, height: 815 }, ...phone },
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
const SOLID = { ...PARTS, mark: '.hosaka-pulse', line: '.linescrub__chip', bar: '.hyperbar--ride', fold: '.chipfold', card: '.bpunlock-line > *', survey: '.terrain-act--survey', next: '.nextchip' }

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
    /** A finger where there is one: a mouse on a phone brings the mouse's controls. */
    const press = (at) => opts.hasTouch ? at.tap() : at.click()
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

    // A page that stops answering says where it is stuck, and the run ends there.
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Debugger.enable')
    const answers = async (what, run) => {
      const done = run().then(() => true)
      if (await Promise.race([done, new Promise((r) => setTimeout(() => r(false), 60000))])) return
      say(false, `[${name}] ${what}: the page stopped answering`)
      for (let i = 0; i < 4; i++) {
        const paused = new Promise((r) => cdp.once('Debugger.paused', r))
        await cdp.send('Debugger.pause')
        const p = await Promise.race([paused, new Promise((r) => setTimeout(() => r(null), 10000))])
        console.log(p ? p.callFrames.slice(0, 25).map((f) => `  ${f.functionName || '(anonymous)'} ${f.url.replace(/^.*?\/(src|node_modules)\//, '$1/').split('?')[0]}:${f.location.lineNumber + 1}`).join('\n') : '  no stack')
        console.log('  --')
        if (p) await cdp.send('Debugger.resume')
        await new Promise((r) => setTimeout(r, 1500))
      }
      process.exit(1)
    }

    const mode = () => page.evaluate(async () => (await import('/src/store/padMode.ts')).currentPadMode())
    /** A block in hand, so PLACE has its distance beside it: landing elsewhere reads the bag again. */
    const stock = () => page.evaluate(async () => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain
      const inv = t.getState().inventory
      t.setState({ inventory: { ...inv, counts: { ...inv.counts, 1: 40 }, hotbar: [1, ...inv.hotbar.slice(1)], slot: 0 } })
    })
    /** Into GO, VIEW behind you, or a free VIEW. */
    const into = async (from) => {
      await page.evaluate(async (from) => {
        const pm = await import('/src/store/padMode.ts'), fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts')
        pm.enterTerrainMode()
        fv.closeFollow()
        if (from === 'view') fv.openFollow()
        if (from === 'free') vt.openFreeView()
      }, from)
      await stock()
      await page.waitForTimeout(4500)
    }
    /** As BOARD and the ride leave it. */
    const ride = (kind, paid = true) => page.evaluate(async ([kind, paid]) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const rr = (await import('/src/store/rideRun.ts')).useRideRun
      ;(await import('/src/hud/HyperspacePanel.tsx')).returnToAvatarForRide()
      const s = cs.getState()
      cs.setState({ transit: { stage: 'boarded', enterEventId: 'e'.repeat(64), enterCoordHex: '0'.repeat(64) } })
      if (kind === 'hosaka') cs.setState({ cloud: { ...s.cloud, status: 'computing', progress: 0.34, rideError: null, startedAt: Date.now() - 60000, job: { version: 1, jobId: 'stand-in', pollToken: 'x', action: 'ride', stage: paid ? 'computing' : 'awaiting_payment', pubkey: s.identity.pubkey, from: { x: '0', y: '0', z: '0' }, to: { x: '0', y: '0', z: '0' }, plane: s.plane, prevEventId: 'e'.repeat(64), costMsats: 21000, createdAt: Date.now() - 60000 } } })
      else { rr.setState({ progress: { done: 12, total: 35, etaMs: 95000, price: null }, path: { fromHeight: 849965, toHeight: 850000 } }); (await import('/src/store/rideScreen.ts')).rideLook() }
    }, [kind, paid])
    /** The landing completeRide makes, or HOSAKA failing off the line. */
    const end = (how) => answers(`the ride ending (${how})`, () => page.evaluate(async (how) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const rr = (await import('/src/store/rideRun.ts')).useRideRun
      const s = cs.getState()
      const cloud = how === 'fail' ? { ...s.cloud, status: 'error', progress: null, message: 'HOSAKA could not finish the ride.' } : { ...s.cloud, status: 'idle', progress: null, job: null }
      const at = { ...s.position, x: s.position.x + (1n << 30n) }
      cs.setState({ transit: null, cloud, ...(how === 'land' ? { position: at, cursor: { ...at }, anchor: { ...at } } : {}) })
      const rs = await import('/src/store/rideScreen.ts')
      rr.setState({ progress: null, path: null })
      if (rs.rideLookUp()) { if (cs.getState().viewing()) (await import('/src/store/padMode.ts')).viewHome(); else (await import('/src/store/viewToggle.ts')).returnToAvatar() }
    }, how))
    const read = () => page.evaluate((solid) => {
      const seen = (e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && r.width > 0 && r.height > 0 }
      const box = {}
      for (const [k, sel] of Object.entries(solid)) {
        const e = [...document.querySelectorAll(sel)].find(seen)
        if (e) { const r = e.getBoundingClientRect(); box[k] = [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10) }
      }
      const word = document.querySelector('.chatdock__chip:not(.goalgroup, .starchip, .goalchip) .chatdock__word')
      return {
        box,
        old: [...document.querySelectorAll('.touchhint, .touchpad:not(.touchpad--nudge, .touchpad--mode-walk), .touchops--mode-hop')].filter(seen).map((e) => e.className),
        worded: word ? getComputedStyle(word).display !== 'none' : null,
        size: [innerWidth, innerHeight],
      }
    }, SOLID)
    let before = null
    let button = null
    const shot = async (label, { first = false, bar = false } = {}) => {
      if (!bar && !first) { await stock(); await page.waitForTimeout(1500) }
      const s = await read()
      await page.screenshot({ path: `${OUT}/${name}-${label}.png`, timeout: 120000 })
      const at = `[${name}] ${label}`
      if (first) before = s
      say(s.old.length === 0, `${at}: none of the old pad ${s.old.join(' | ')}`)
      say(s.worded === false, `${at}: CHAT is the square button`)
      if (s.box.bar) say(s.box.bar[3] - s.box.bar[1] <= (s.box.line ? s.box.line[3] - s.box.line[1] : 44) + 0.5, `${at}: the bar is no taller than HYPERSPACE above it ${JSON.stringify([s.box.bar, s.box.line])}`)
      const x = await page.locator('.hyperbar--ride .hyperbar__end').boundingBox({ timeout: 500 }).catch(() => null)
      // Under the arrow, whose column steps aside for the stick on a phone on its side.
      if (x && s.box.fold) { const off = x.x - s.box.fold[0]; button ??= off; say(Math.abs(off - button) < 1, `${at}: CANCEL stands where it always does under the arrow (${x.x})`) }
      say(!!s.box.bar === bar, `${at}: the ride's bar is ${bar ? 'up' : 'gone'}`)
      const moved = Object.keys(PARTS).filter((k) => {
        const a = before.box[k], b = s.box[k]
        return !!a !== !!b || (a && a.some((n, i) => Math.abs(n - b[i]) > 1))
      })
      say(moved.length === 0, `${at}: every part where it was before the ride ${moved.map((k) => `${k} ${JSON.stringify(before.box[k])} -> ${JSON.stringify(s.box[k])}`).join('; ')}`)
      const off = Object.entries(s.box).filter(([, b]) => b[0] < -0.5 || b[1] < -0.5 || b[2] > s.size[0] + 0.5 || b[3] > s.size[1] + 0.5)
      say(off.length === 0, `${at}: nothing cut by the screen ${JSON.stringify(off)}`)
      const over = []
      const list = Object.entries(s.box)
      list.forEach(([k, a], i) => list.slice(i + 1).forEach(([l, b]) => { if (Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1) over.push(`${k}/${l}`) }))
      say(over.length === 0, `${at}: nothing over anything else ${over.join(' ')}`)
      return s
    }
    /** CANCEL's two presses, on the bar; the first moves nothing. */
    const cancel = async (at) => {
      const button = page.locator('.hyperbar--ride .hyperbar__end')
      const was = await button.boundingBox()
      await press(button)
      await page.waitForTimeout(550)
      const armed = await button.boundingBox()
      say((await button.innerText()) === 'CANCEL?' && Math.abs(armed.width - was.width) < 1 && Math.abs(armed.x - was.x) < 1, `[${name}] ${at}: the first press lights CANCEL? in its place`)
      await page.screenshot({ path: `${OUT}/${name}-${at}-armed.png`, timeout: 120000 })
      // The picture can take longer than the lit button waits, so the two presses are made again, nothing between them.
      await page.waitForTimeout(3500)
      say((await button.innerText()) === 'CANCEL', `[${name}] ${at}: left alone, it goes back to CANCEL`)
      await press(button)
      await page.waitForTimeout(550)
      await press(button)
    }
    const wait = (ms = 5000) => page.waitForTimeout(ms)
    const is = async (want, at) => { const m = await mode(); say(m === want, `[${name}] ${at}: the mode is ${m}`) }

    await into('go')
    // The card the block in hand earned is no part of this.
    const card = page.getByRole('button', { name: /close|dismiss/i }).first()
    if (await card.isVisible().catch(() => false)) { await press(card); await wait(800) }
    await shot('go-1-before', { first: true })
    await ride('hosaka'); await wait()
    await shot('go-2-ride', { bar: true })
    await end('land'); await wait(6500)
    await is('terrain', 'landed from GO')
    await shot('go-3-landed')
    await ride('hosaka', false); await wait(3000)
    await cancel('go-4-cancel')
    await wait(6500)
    await is('terrain', 'cancelled from GO')
    await shot('go-4-cancelled')
    await page.evaluate(async () => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace; cs.setState({ cloud: { ...cs.getState().cloud, status: 'idle', job: null, message: null } }) })
    await ride('hosaka'); await wait(3000)
    await end('fail'); await wait(6500)
    await is('terrain', 'failed from GO')
    await shot('go-5-failed')
    await end('clear'); await wait(1000)
    await ride('local'); await wait()
    await shot('go-6-ride-here', { bar: true })
    await end('stop'); await wait(6500)
    await is('terrain', 'a ride here ended, from GO')
    // No share known. What CANCEL leaves of a paid ride is ride-paid-shots.mjs's.
    await ride('hosaka')
    await page.evaluate(async () => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace; cs.setState({ cloud: { ...cs.getState().cloud, progress: null } }) })
    await wait(3000)
    await shot('go-7-unknown', { bar: true })
    await end('stop'); await wait(6500)

    await into('view')
    await shot('view-1-before', { first: true })
    await ride('hosaka'); await wait()
    await shot('view-2-ride', { bar: true })
    await end('land'); await wait(6500)
    say(await page.evaluate(async () => (await import('/src/store/followView.ts')).following()), `[${name}] landed from VIEW behind you: behind you again`)
    await shot('view-3-landed')

    await into('free')
    await shot('free-1-before', { first: true })
    await ride('hosaka', false); await wait()
    await shot('free-2-ride', { bar: true })
    await cancel('free-3-cancel')
    await wait()
    await is('view', 'cancelled from a free VIEW')
    await shot('free-3-cancelled')
    await ride('local'); await wait()
    await shot('free-4-ride-here', { bar: true })
    await end('land'); await wait()
    await is('view', 'landed in a free VIEW')
    await shot('free-5-landed')
    await ctx.close()
  }
} finally { await browser.close() }
say(events === 0, `no event was sent to any relay (${events})`)
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
