/**
 * melody-shots.mjs: a melody lock end to end, at 390x844 with a finger and 1440x900 with a mouse and keys: MELODY in the
 * LOCK block empty, with a tune, with sats inside; the hider's card with HEAR IT; then the music bar, a miss, and the
 * melody played right until the chest opens. The composer as production has it is shot too (no MELODY offered). Says how long one try takes in the page's own worker, and that nothing was sent while playing.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load. Usage: start the dev server, then node scripts/melody-shots.mjs [http://localhost:5317/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/melody-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
]
// Made up for this script.
const TUNE = [72, 79, 77, 80, 84]
const PADS = [71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89]
const CODES = ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus']
let bad = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }

try {
  for (const { name, ...opts } of SCREENS) {
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    const sent = []
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'EVENT') sent.push(m); if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => say(false, `[${name}] page error: ${e.message}`))
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    await page.goto(URL)
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    })
    await page.waitForTimeout(500)
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
    const shot = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.png` })
    const press = async (loc) => { const r = await loc.boundingBox(); await (opts.hasTouch ? page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2) : page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)); await page.waitForTimeout(150) }
    const boxes = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}` }).join(' '), sel)
    const play = async (notes, root, keys = false) => {
      for (const n of notes) {
        const pad = PADS.includes(n) ? PADS.indexOf(n) : PADS.indexOf(n - 1), sharp = !PADS.includes(n)
        if (keys) { if (sharp) await page.keyboard.down('ShiftLeft'); await page.keyboard.press(CODES[pad]); if (sharp) await page.keyboard.up('ShiftLeft') }
        else { if (sharp) await press(page.locator(`${root} .mpad--sharp`)); await press(page.locator(`${root} .mpad[data-pad="${pad}"]`)) }
        await page.waitForTimeout(80)
      }
    }

    // The composer, a chest placed where you stand: first as production has it.
    const place = () => page.evaluate(async () => {
      const sh = (await import('/src/store/useShards.ts')).useShards
      sh.getState().startPlaceChest({ name: 'Humming Box', lock: null, requires: '', contents: [{ kind: 'message', text: 'Well played.' }] })
      sh.getState().setDeployHeight(4)
      sh.getState().placeChest()
    })
    const offer = (on) => page.evaluate(async (on) => { (await import('/src/store/melodySeal.ts')).forceMelodySealing(on) }, on)
    await offer(false); await place(); await page.waitForTimeout(900); await shot('composer-production')
    await page.evaluate(() => window.__shards.getState().cancelDeploy()); await offer(null); await page.waitForTimeout(300)
    await place(); await page.waitForTimeout(900)
    await shot('composer')
    {
      await press(page.locator('.lock button', { hasText: /^MELODY$/ }))
      await page.waitForTimeout(300)
      await shot('composer-melody-empty')
      const was = await boxes('.lock__melody .mpad, .shards__actions button')
      await play(TUNE, '.lock__melody')
      await shot('composer-melody-notes')
      say(await boxes('.lock__melody .mpad, .shards__actions button') === was, `[${name}] composer: no pad or button moved while playing`)
      await page.waitForTimeout(1750)
      await shot('composer-melody-played-back')
      await page.waitForTimeout(2500)
      await press(page.locator('.shards__actions button', { hasText: /^SEAL/ }))
      await page.waitForTimeout(3500)
      const made = await page.evaluate(() => { const d = window.__shards.getState().mine.find((m) => m.chest); return d ? { id: d.eventId, tag: d.inner.tags.find((t) => t[0] === 'melody') } : null })
      say(made?.tag?.[2] === String(TUNE.length), `[${name}] sealed: ${JSON.stringify(made?.tag)}`)
      const card = () => page.evaluate((id) => window.__shards.getState().selectSecret(id), made.id)
      await card(); await page.waitForTimeout(1200); await shot('card-own')
      const held = sent.length
      await press(page.locator('.modal .chest__below button', { hasText: /^OPEN$/ }))
      await page.waitForTimeout(900); await shot('bar-empty')
      const still = await boxes('.mbar, .mbar .mpad, .mmark')
      await play([...TUNE.slice(0, -1), 86], '.mbar', !opts.hasTouch); await shot('bar-miss')
      say(await boxes('.mbar, .mbar .mpad, .mmark') === still, `[${name}] bar: nothing moved while playing`)
      await page.waitForTimeout(2600)
      say(await page.locator('.mmark.is-on').count() === 0, `[${name}] a miss: the marks are empty again`)
      if (opts.hasTouch) await press(page.locator('.mbar .mpad--sharp')); else await page.keyboard.down('ShiftLeft')
      await page.waitForTimeout(200); await shot('bar-sharp')
      if (opts.hasTouch) await press(page.locator('.mbar .mpad--sharp')); else await page.keyboard.up('ShiftLeft')
      await play(TUNE.slice(0, 3), '.mbar', !opts.hasTouch); await shot('bar-playing')
      await play(TUNE.slice(3), '.mbar', !opts.hasTouch)
      await page.waitForTimeout(1100); await shot('bar-answer')
      await page.waitForFunction(() => !document.querySelector('.mbar'), null, { timeout: 30000 }).catch(() => undefined)
      await page.waitForTimeout(700); await shot('opened')
      const open = await page.evaluate(async (id) => { const o = await import('/src/store/useOpenedChests.ts'); return o.openedByHand(window.__store.getState().identity.pubkey, id, window.__shards.getState().mine.find((m) => m.eventId === id).chest.lockPubkey) }, made.id)
      say(open, `[${name}] the melody opened it`)
      say(sent.length === held, `[${name}] nothing sent while playing`)
      const ms = await page.evaluate(async () => { const k = await import('/src/lib/melody/keyClient.ts'); const place = new Uint8Array(32).fill(7); await k.melodyLock([72, 73, 74], place, '00'.repeat(16)); const t = []; for (let i = 0; i < 5; i++) { const a = performance.now(); await k.melodyLock([72, 73, 75 + i], place, '00'.repeat(16)); t.push(Math.round(performance.now() - a)) } return t })
      console.log(`     [${name}] one try in the worker, ms: ${ms.join(', ')}`)
      // Sats inside.
      const token = 'cashuA' + Buffer.from(JSON.stringify({ token: [{ mint: 'https://mint.example', proofs: [{ id: '00ad', amount: 21, secret: 'a', C: '02aa' }] }], unit: 'sat' })).toString('base64').replace(/=+$/, '')
      await page.evaluate(async (token) => { const s = window.__shards; s.getState().selectSecret(null); s.getState().cancelDeploy(); s.getState().startPlaceChest({ name: 'Till', lock: null, requires: '', contents: [{ kind: 'message', text: token }] }); s.getState().setDeployHeight(4); s.getState().placeChest() }, token)
      await page.waitForTimeout(700)
      await press(page.locator('.lock button', { hasText: /^MELODY$/ })); await play(TUNE.slice(0, 3), '.lock__melody'); await shot('composer-sats')
    }
    await ctx.close()
  }
} finally { await browser.close() }
process.exit(bad ? 1 : 0)
