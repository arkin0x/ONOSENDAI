/**
 * paid-ride-shots.mjs: the question before a move that would give up a ride you paid for (store/paidRide.ts,
 * hud/PaidRideAsk.tsx), over GO, and the ride's bar beside it. The paid ride is stood in for: a boarding signed on this
 * page's own throwaway chain and the record RIDE VIA HOSAKA leaves, never a job.
 *
 * Checked as well: a real step in GO brings the question up and signs nothing; the ✕ gives nothing up; LEAVE does, and
 * the step then lands.
 *
 * Nothing reaches a relay or HOSAKA: every non-localhost request is refused, every socket is answered here and an EVENT
 * counts as a failure, LOCAL is set before load. Usage: start the dev server, then
 * node scripts/paid-ride-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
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

    // Boarded on this page's own chain, then a ride paid for and kept, as CANCEL leaves it.
    const keepRide = (onLine) => page.evaluate(async (onLine) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { enterHyperspaceTemplate } = await import('/src/lib/events.ts')
      const { saveCloudJob } = await import('/src/lib/cloud.ts')
      if (cs.getState().events.length === 0) await cs.getState().signSpawn()
      const s = cs.getState()
      const coordHex = s.coordHex()
      const enter = await s.signEvent(enterHyperspaceTemplate({ createdAt: s.events.at(-1).created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex, proofHash: 'a'.repeat(64) }))
      const zero = { x: '0', y: '0', z: '0' }
      const job = { version: 1, jobId: 'stand-in-ride', pollToken: 'x', action: 'ride', stage: 'computing', pubkey: s.identity.pubkey, from: zero, to: zero, plane: s.plane, prevEventId: enter.id, costMsats: 21000, createdAt: Date.now() - 60000, deposit: null, ride: { fromHeight: 849965, toHeight: 850000, asOf: 850100, toCoordHex: '1'.repeat(64) } }
      saveCloudJob(job)
      cs.setState({ events: [...s.events, enter], prevEventId: enter.id, transit: onLine ? { stage: 'boarded', enterEventId: enter.id, enterCoordHex: coordHex } : null, cloud: { ...s.cloud, status: 'idle', job } })
    }, onLine)
    await keepRide(true)
    await page.waitForTimeout(1500)
    const shot = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.png` })
    const exit = page.locator('.hyperbar__end')
    await press(exit)
    await page.waitForTimeout(150)
    say(/EXIT\?/.test(await exit.innerText()), `[${name}] EXIT asks a second time while a paid ride is kept`)
    await shot('1-exit')
    // Drawing the picture can outlast the three seconds EXIT? waits: from the start, both presses in one go.
    await page.waitForTimeout(3500)
    // Not waited for here: a slow frame outlives the call that waits on the page's own promise.
    await page.evaluate(() => {
      const b = () => document.querySelector('.hyperbar__end')
      b().click()
      let asks = 0
      const look = setInterval(() => {
        if (++asks > 100) { clearInterval(look); return }
        if (!/EXIT\?/.test(b()?.textContent ?? '')) return
        clearInterval(look)
        setTimeout(() => b()?.click(), 450)
      }, 50)
    })
    for (let i = 0; i < 20 && await exit.count() > 0; i++) await page.waitForTimeout(300)
    say(await exit.count() === 0, `[${name}] the second EXIT leaves the line`)

    // One real step in GO.
    await page.evaluate(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode() })
    await page.waitForTimeout(5000)
    const now = () => page.evaluate(async () => {
      const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const { loadCloudJob } = await import('/src/lib/cloud.ts')
      return { signed: s.events.length, kept: loadCloudJob(s.identity.pubkey) !== null, mode: (await import('/src/store/padMode.ts')).currentPadMode() }
    })
    const state = async (when) => console.log(`     [${name}] ${when} ${JSON.stringify(await page.evaluate(async () => {
      const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
      const a = (await import('/src/store/paidRide.ts')).usePaidRideAsk.getState().ask
      return { t: Math.round(performance.now()), ask: a?.id ?? null, dialogs: document.querySelectorAll('.modal').length, walking: s.walking, queue: w.queue.length, running: w.running !== null, signed: s.events.length, job: s.cloud.job?.jobId ?? null, cloud: s.cloud.status, proof: s.proof.status, said: s.proof.message, plan: s.plan?.status ?? null, atHead: s.atHead(), locked: document.pointerLockElement !== null }
    }))}`)
    const before = await now()
    say(before.mode === 'terrain', `[${name}] GO opens with a paid ride kept`)
    await shot('2-go')
    const step = () => page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().press('right'); w.getState().settle() })
    const dialog = page.locator('.modal[aria-label="You have a paid ride from here."]')
    await step()
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(700)
    await shot('3-question')
    const up = await now()
    say(up.signed === before.signed && up.kept, `[${name}] the question is up, nothing signed, nothing given up`)
    const box = await dialog.locator('.modal__card').boundingBox()
    say(box.x >= 0 && box.y >= 0 && box.x + box.width <= opts.viewport.width && box.y + box.height <= opts.viewport.height, `[${name}] the question fits the screen`)
    await state('question')
    await press(dialog.locator('.modal-close').first())
    await state('X pressed')
    for (let i = 0; i < 20 && await dialog.count() > 0; i++) await page.waitForTimeout(300)
    await state('X after')
    const aside = await now()
    say(await dialog.count() === 0 && aside.kept && aside.signed === before.signed, `[${name}] the X gives nothing up`)
    await page.waitForTimeout(4000)
    if ((await now()).mode !== 'terrain') { await page.evaluate(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode() }); await page.waitForTimeout(3000) }
    await step()
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(700)
    await state('question again')
    await press(dialog.getByRole('button', { name: 'LEAVE' }))
    await state('LEAVE pressed')
    let gone = await now()
    for (let i = 0; i < 40 && gone.signed === before.signed; i++) { await page.waitForTimeout(500); gone = await now() }
    await state('LEAVE after')
    say(!gone.kept && gone.signed > before.signed, `[${name}] LEAVE gives the ride up and the step lands`)
    await shot('4-left')
    if (process.env.TOUR !== '1') { await ctx.close(); continue }
    // On the tour taken again: the same question, over its card, both buttons in reach.
    await page.evaluate(async () => {
      const w = (await import('/src/store/useWalk.ts')).useWalk
      w.getState().exit()
    })
    await page.evaluate(async () => {
      (await import('/src/store/useTutorial.ts')).useTutorial.getState().start({ restart: true })
    })
    await page.waitForTimeout(5000)
    say(await page.evaluate(async () => (await import('/src/store/useTutorial.ts')).useTutorial.getState().active), `[${name}] the tour is on`)
    await keepRide(false)
    const start = await now()
    await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { position: p } = cs.getState()
      cs.setState({ cursor: { ...p, x: p.x + 1n } })
      void cs.getState().commit()
    })
    await dialog.waitFor({ timeout: 15000 })
    await page.waitForTimeout(700)
    await shot('5-tour')
    for (const word of ['RESUME', 'LEAVE']) {
      const at = await dialog.getByRole('button', { name: word }).boundingBox()
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent ?? '', [at.x + at.width / 2, at.y + at.height / 2])
      say(hit === word, `[${name}] on the tour, ${word} is in reach`)
    }
    const toured = await now()
    say(toured.kept && toured.signed === start.signed, `[${name}] on the tour, nothing signed before the answer`)
    await press(dialog.locator('.modal-close').first())
    await ctx.close()
  }
} finally { await browser.close() }
say(events === 0, `events sent: ${events}`)
if (bad) { console.log(`${bad} BAD`); process.exit(1) }
