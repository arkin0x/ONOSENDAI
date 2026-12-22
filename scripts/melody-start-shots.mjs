/**
 * melody-start-shots.mjs: ?melody=1 as a first visitor meets it, nothing set beforehand and LIVE as the app ships: the
 * chest's card, then OPEN, HEAR IT and the tune, tapped as a person would, at 390x844 and 1440x900. Says how long the card
 * took, which taps it needed, and that no lock reached a socket. The composer's note while LIVE is shot too.
 *
 * Every non-localhost request is refused and every socket answered here. Usage: start the dev server, then
 * node scripts/melody-start-shots.mjs [http://localhost:5317/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/melody-start-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
]
let pads = null
// A posted song, made up here: nine notes, the longest row of marks a phone has to fold.
const SONG = finalizeEvent({ kind: 1853, created_at: 1766000000, content: '', tags: [['title', 'Pocket Lantern'], ['bpm', '140'], ...[74, 81, 76, 84, 79, 77, 86, 72, 83].map((n) => ['note', String(n), '1'])] }, generateSecretKey())
let bad = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }

try {
  for (const { name, ...opts } of SCREENS) {
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    const sent = []
    const asked = []
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'EVENT') { sent.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } if (m[0] === 'REQ' && m[2]?.kinds?.includes(1853)) { asked.push(m[2]); ws.send(JSON.stringify(['EVENT', m[1], SONG])) } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => say(false, `[${name}] page error: ${e.message}`))
    const shot = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.png` })
    const press = async (loc) => { const r = await loc.boundingBox(); if (!r) { say(false, `[${name}] nothing to press: ${loc}`); return } await (opts.hasTouch ? page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2) : page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)); await page.waitForTimeout(200) }
    const t0 = Date.now()
    await page.goto(`${URL.replace(/\/$/, '')}/?melody=1`)
    const open = page.locator('.modal .chest__below button', { hasText: /^OPEN$/ })
    const up = await open.waitFor({ timeout: 60000 }).then(() => true, () => false)
    say(up, `[${name}] the card came up by itself after ${Math.round((Date.now() - t0) / 100) / 10} s`)
    await page.waitForTimeout(1500); await shot('start-card')
    if (!up) { await ctx.close(); continue }
    const row = await page.evaluate(() => { const s = window.__shards.getState(); const d = s.mine.find((m) => m.chest); return { live: window.__store.getState().live, published: d.published, tag: d.inner.tags.find((t) => t[0] === 'melody'), id: d.eventId } })
    say(row.published === false, `[${name}] app is ${row.live ? 'LIVE' : 'LOCAL'}, the chest is on this device only: ${JSON.stringify(row.tag)}`)
    await press(page.locator('.pubswitch__go')); await page.waitForTimeout(400); await shot('start-live-refused')
    await press(open); await page.waitForTimeout(900); await shot('start-bar')
    await press(page.locator('.mbar button', { hasText: /HEAR IT/ })); await page.waitForTimeout(700); await shot('start-hear')
    await page.waitForTimeout(2600)
    pads ??= await page.evaluate(async () => (await import('/src/lib/melody/keys.ts')).PADS.map((p) => p.midi))
    for (const midi of [72, 79, 77, 81, 84]) { await press(page.locator(`.mbar .mpad[data-pad="${pads.indexOf(midi)}"]`)); await page.waitForTimeout(250) }
    await page.waitForFunction(() => !document.querySelector('.mbar'), null, { timeout: 30000 }).catch(() => undefined)
    await page.waitForTimeout(900); await shot('start-opened')
    say(await page.evaluate(async (id) => { const o = await import('/src/store/useOpenedChests.ts'); return o.openedByHand(window.__store.getState().identity.pubkey, id, window.__shards.getState().mine.find((m) => m.eventId === id).chest.lockPubkey) }, row.id), `[${name}] played, it opened`)
    // A new one from the composer, LIVE: its words and its button.
    await page.evaluate(() => { const s = window.__shards; s.getState().selectSecret(null); s.getState().startPlaceChest({ name: 'Mine', lock: null, requires: '', contents: [{ kind: 'message', text: 'x' }] }); s.getState().setDeployHeight(4); s.getState().placeChest() })
    await page.waitForTimeout(900)
    await press(page.locator('.lock button', { hasText: /^MELODY$/ })); await page.waitForTimeout(400); await shot('start-composer')
    const marksAt = await page.locator('.lock__melody .mpad[data-pad="1"]').boundingBox()
    await press(page.locator('.lock__melody .mtool[title="From a song"]')); await page.waitForTimeout(300); await shot('song-asked')
    await page.locator('.lock__melody-link').fill(`https://ditto.pub/${nip19.noteEncode('cd'.repeat(32))}`); await page.waitForTimeout(500); await shot('song-missing')
    await page.locator('.lock__melody-link').fill(`https://ditto.pub/${nip19.neventEncode({ id: SONG.id })}`); await page.waitForTimeout(900); await shot('song-in')
    const nowAt = await page.locator('.lock__melody .mpad[data-pad="1"]').boundingBox()
    say(marksAt.y === nowAt.y, `[${name}] a song came in and the pads stayed where they were (${marksAt.y} and ${nowAt.y})`)
    say((await page.locator('.lock__melody-line').textContent()) === 'This song is public. Others may know it.', `[${name}] and it says the song is public`)
    say(asked.length > 0 && asked.every((f) => !f.ids && !f['#e']), `[${name}] relays were asked for every song alike: ${JSON.stringify(asked[0])}`)
    console.log(`     [${name}] sent to sockets, by kind: ${JSON.stringify(sent.reduce((n, e) => ({ ...n, [e.kind]: (n[e.kind] ?? 0) + 1 }), {}))}`)
    say(!sent.some((e) => e.kind === 33330 || e.kind === 3341 || JSON.stringify(e.tags).includes('onosendai/melodies')), `[${name}] no bag, chest or record of tunes was sent`)
    await ctx.close()
  }
} finally { await browser.close() }
process.exit(bad ? 1 : 0)
