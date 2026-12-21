/**
 * on-site-shots.mjs: TAKE and OPEN where a thing is, and from the next h12 (store/onSite.ts), at 390x844 with a finger
 * and 1440x900 with a mouse. Each card is shot with your chain's head beside the thing and then one h12 away, VIEW on
 * the thing both times, and every button and line on it is measured: none may move. What the card says is read too: "Too
 * far away" in place of what it requires, and a Cashu token nowhere on a letter's card from afar. Then the buttons are
 * pressed for real, from afar (nothing may happen) and from beside it.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load. Usage: start the dev server, then node scripts/on-site-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/on-site-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
let bad = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }

try {
  for (const { name, ...opts } of SCREENS) {
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => say(false, `[${name}] page error: ${e.message}`))
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    await page.goto(URL)
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    const ids = await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const { finalizeEvent, generateSecretKey } = await import('/node_modules/nostr-tools/lib/esm/pure.js')
      const ch = await import('/src/lib/chests.ts'), hi = await import('/src/lib/hidden.ts'), dr = await import('/src/lib/doors.ts')
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const sh = (await import('/src/store/useShards.ts')).useShards
      const inv = (await import('/src/store/useInventory.ts')).useInventory
      const hider = generateSecretKey(), T = Math.floor(Date.now() / 1000) - 90000
      const p = cs.getState().position, plane = cs.getState().headPlane
      const at = (dx, dy, dz) => ({ x: p.x + BigInt(dx), y: p.y + BigInt(dy), z: p.z + BigInt(dz) })
      const sign = (t) => finalizeEvent(t, hider)
      const find = (event, at, body) => ({ eventId: event.id, inner: event, keyHex: 'aa'.repeat(32), bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: event.pubkey, at, plane, height: 4, createdAt: T, ...body })
      const lock = ch.forgeKey('Brass Key'), wind = ch.forgeKey('Wind Key', 'Cold to the touch.')
      const keyAt = (k, a) => sign(hi.keyInnerTemplate(k, a, plane, T))
      const chestAt = (title, a, inside, extra = []) => {
        const s = ch.sealEntries(inside, lock.itemPubkey)
        const t = hi.chestInnerTemplate({ name: title, lockPubkey: lock.itemPubkey, senderPubkey: s.senderPubkey, requires: 'the Brass Key', payload: s.payload }, a, plane, T)
        t.tags.splice(t.tags.length - 1, 0, ...extra)
        const e = sign(t)
        return find(e, a, { type: 'chest', chest: hi.chestItemOf(e) })
      }
      const letter = (text, a) => sign(hi.messageInnerTemplate(text, a, plane, T))
      const a1 = at(2, 0, 3), a2 = at(-2, 0, 3), a3 = at(0, 0, 5), a4 = at(4, 0, 4)
      const chest = chestAt('Strongbox', a1, [keyAt(ch.forgeKey('Moon Key'), a1), letter('The second key is under the stairs.', a1)])
      const other = chestAt('Sea Chest', a4, [keyAt(ch.forgeKey('Tide Key'), a4), letter('Look up.', a4)])
      const door = chestAt('Cellar Door', a3, dr.roomEntries(dr.newDoorSecret()), [['door', '3']])
      const key = find(keyAt(wind, a2), a2, { type: 'key', key: wind })
      const token = 'cashuA' + btoa(JSON.stringify({ token: [{ mint: 'https://mint.example', proofs: [{ id: '00ad', amount: 21, secret: 'a', C: '02aa' }] }], unit: 'sat' })).replace(/=+$/, '')
      const drinks = `For whoever climbs up here. cashu:${token}`
      const money = find(letter(drinks, at(1, 0, 6)), at(1, 0, 6), { type: 'message', text: drinks })
      window.__token = token
      inv.getState().holdForged(keyAt(lock, p), lock, { lookupId: 'l', bagId: 'b', at: { x: `${p.x}`, y: `${p.y}`, z: `${p.z}` }, plane, height: 4 })
      sh.getState().addDiscovered([chest, other, door, key, money])
      window.__home = p
      // Your chain's head beside them, or in the next h12, the view left where it is.
      window.__stand = (here) => cs.setState({ position: here ? p : { ...p, x: p.x + 4096n }, headPlane: plane })
      return { chest: chest.eventId, other: other.eventId, door: door.eventId, key: key.eventId, money: money.eventId }
    })
    await page.waitForTimeout(500)
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
    // VIEW on the things, as a player looking from afar has it.
    await page.evaluate(async () => { const cs = window.__store.getState(); cs.viewAt({ ...window.__home }, cs.headPlane, 'VIEW', 0) })
    await page.waitForTimeout(1500)
    const card = (id) => page.evaluate((id) => { window.__shards.getState().setNearbyOpen(false); window.__shards.getState().selectSecret(id) }, id)
    const boxes = () => page.evaluate(() => [...document.querySelectorAll('.modal button, .modal a, .modal .item__meta, .modal .cashucard__note, .modal .secret__creator')].map((b) => (b.matches('button, a') ? b : { textContent: b.className, getBoundingClientRect: () => b.getBoundingClientRect() })).map((b) => { const r = b.getBoundingClientRect(); return `${b.textContent.trim()}@${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}` }))
    /** The words on screen: not what is laid out unseen. */
    const words = () => page.evaluate(() => [...document.querySelectorAll('.modal')].map((m) => m.innerText).join('\n'))
    const both = async (what, read) => {
      const seen = {}
      for (const here of [true, false]) {
        await page.evaluate((h) => window.__stand(h), here)
        await page.waitForTimeout(700)
        seen[here] = await boxes()
        if (read) read(here, await words(), await page.evaluate(() => document.querySelector('.modal')?.outerHTML.includes(window.__token) ?? false))
        await page.screenshot({ path: `${OUT}/${name}-${what}-${here ? 'here' : 'away'}.png` })
      }
      say(seen[true].length > 0 && JSON.stringify(seen[true]) === JSON.stringify(seen[false]), `[${name}] ${what}: ${seen[true].length} buttons, none moved`)
    }
    const press = async (words) => { const b = page.locator('.modal button', { hasText: words }).first(); const r = await b.boundingBox(); await (opts.hasTouch ? page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2) : page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)); await page.waitForTimeout(600) }
    const state = () => page.evaluate(async (ids) => {
      const o = await import('/src/store/useOpenedChests.ts'); const me = window.__store.getState().identity.pubkey
      const open = (id) => o.openedByHand(me, id, window.__shards.getState().discovered[id].chest.lockPubkey)
      return { chest: open(ids.chest), other: open(ids.other), door: open(ids.door), held: Object.keys(window.__inventory.getState().items).length }
    }, ids)

    const lines = (what, words = 'REQUIRES') => (here, text) => say(text.includes('Too far away') === !here && text.includes(words) === here, `[${name}] ${what} ${here ? `here says ${words}` : 'away says it is too far'}`)
    await card(ids.key); await both('key', lines('key', 'forged by'))
    await card(ids.door); await both('door', lines('door'))
    await card(ids.chest); await both('chest', lines('chest'))
    await card(ids.money); await page.waitForTimeout(1500)
    await page.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find((x) => /^METADATA/.test(x.textContent)); if (b && !document.querySelector('.eventdata')) b.click() })
    await both('token', (here, text, token) => say(token === here && text.includes('For whoever climbs up here.') && text.includes('21 sats'), `[${name}] letter ${here ? 'here: the token is on its card' : 'away: its words and amount, the token nowhere'}`))
    const was = JSON.stringify(await state())
    await card(ids.chest); await page.waitForTimeout(400); await press(/^OPEN$/)
    await card(ids.key); await page.waitForTimeout(400); await press(/^TAKE$/)
    await card(ids.door); await page.waitForTimeout(400); await press(/^OPEN$/)
    say(JSON.stringify(await state()) === was, `[${name}] pressed from the next h12: nothing opened or taken ${was}`)

    await page.evaluate(() => window.__stand(true))
    await card(ids.chest); await page.waitForTimeout(400); await press(/^OPEN$/)
    say((await state()).chest, `[${name}] pressed beside it: the chest opened`)
    await page.waitForTimeout(2500)
    await card(ids.chest); await page.waitForTimeout(800); await both('chest-opened', lines('opened chest', 'OPEN · hidden by'))
    const held = (await state()).held
    await press(/^TAKE ALL$/)
    say((await state()).held === held, `[${name}] TAKE ALL from the next h12: nothing taken`)
    await page.evaluate(() => { window.__shards.getState().selectSecret(null); window.__shards.getState().setNearbyOpen(true) })
    await page.waitForTimeout(800); await both('nearby', lines('nearby key', 'forged by'))
    await page.evaluate(() => { window.__stand(true); window.__shards.getState().setNearbyOpen(false) })
    await card(ids.key); await page.waitForTimeout(500); await press(/^TAKE$/)
    say((await state()).held === held + 1, `[${name}] pressed beside it: the key taken`)
    await ctx.close()
  }
} finally { await browser.close() }
process.exit(bad ? 1 : 0)
