/**
 * voidsiren-lock-shots.mjs: the Voidsiren raised at a chest and at a door that open to a melody: at rest, mid tune, the
 * place's answer, all its colours held as it opens, and open; at 390x844, 844x390 and 1440x900. FILM=1 also writes every
 * frame of it, 25 a second, for a film (the page's clock is stepped by hand, so a slow machine films it at its own pace).
 *
 * On a fixed throwaway key in LOCAL mode. Every other host is refused and every socket answered here: nothing is sent.
 *
 * Usage: start the dev server, then node scripts/voidsiren-lock-shots.mjs [http://localhost:5391/] [out dir]
 * ONLY=<width>x<height> for one screen, WHAT=chest or door for one of them, STILL=1 with "reduce motion", HEAR=1 HEAR IT as well.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsiren-lock-shots'
mkdirSync(OUT, { recursive: true })
const FILM = !!process.env.FILM, STEP = FILM ? 40 : 80
const SK = Uint8Array.from(Buffer.from('7f3c1d0b9a8e6f5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b3a29180f7e6d5', 'hex'))
const PK = getPublicKey(SK), NS = nip19.nsecEncode(SK)
const TUNE = [72, 79, 77, 81, 84, 91], GAPS = [430, 215, 215, 430, 645]
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '844x390', w: 844, h: 390, touch: true }, { name: '1440x900', w: 1440, h: 900 }].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
let failed = 0
const check = (size, what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${size} ${what}${more ? ` (${more})` : ''}`) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

async function run(size, what) {
  const tag = `${size.name}-${what}`
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, reducedMotion: process.env.STILL ? 'reduce' : 'no-preference', ...(size.touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: FILM ? 1.5 : 2 } : {}) })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  const sent = [], errors = []
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) } }) })
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000)
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${tag} page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /held|WebGL|shader|R3F|three|voidsiren|melody/i.test(m.text())) { errors.push(m.text()); console.log(`${tag} console: ${m.text().slice(0, 600)}`) } })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [PK, NS])
  // The page's clock: the real one until __hold, then only as far as __step takes it: its timers, frames and CSS with it.
  await page.addInitScript(() => {
    const now = performance.now.bind(performance), raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window), st = setTimeout.bind(window), ct = clearTimeout.bind(window)
    let T = null, id = 1e9
    const frames = new Map(), timers = new Map(), seen = new WeakSet()
    performance.now = () => T ?? now()
    window.requestAnimationFrame = (f) => { if (T === null) return raf(() => f(performance.now())); frames.set(++id, f); return id }
    window.cancelAnimationFrame = (i) => { if (!frames.delete(i)) caf(i) }
    window.setTimeout = (f, ms = 0, ...a) => { if (T === null || typeof f !== 'function') return st(f, ms, ...a); timers.set(++id, { f, a, at: T + (ms || 0) }); return id }
    window.clearTimeout = (i) => { if (!timers.delete(i)) ct(i) }
    window.__hold = () => { T = now() }
    window.__step = (dt) => {
      const end = T + dt
      for (;;) { let next = null; for (const [i, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [i, t]; if (!next) break; timers.delete(next[0]); T = Math.max(T, next[1].at); try { next[1].f(...next[1].a) } catch (e) { console.error(e) } }
      T = end
      const all = [...frames.values()]; frames.clear()
      for (const f of all) { try { f(T) } catch (e) { console.error(e) } }
      for (const a of document.getAnimations()) { const t = a.effect?.getComputedTiming(), e = t?.endTime; if (!seen.has(a)) { seen.add(a); a.pause() } const c = Number(a.currentTime ?? 0) + dt; if (Number.isFinite(e) && c >= e) { try { a.finish() } catch { a.cancel() } } else a.currentTime = c }
    }
  })
  await page.goto(`${BASE}?voidsiren=1`, { timeout: 120_000 })
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const id = await page.evaluate(async ([what, notes, gaps, ahead]) => {
    const s = (await import('/src/store/useShards.ts')).useShards, c = (await import('/src/store/useCyberspace.ts')).useCyberspace, was = c.getState().cursor
    // Ahead of you, as you would come up to it.
    c.setState({ cursor: { ...was, z: was.z + BigInt(ahead) } })
    // A slow machine's storage may not answer in time: asked again.
    const how = [], pad = await import('/src/store/padMode.ts'), t = (await import('/src/store/useTerrain.ts')).useTerrain
    // Nothing is put down in GO, which the page may be in already.
    if (t.getState().active) { pad.leaveTerrain(); how.push('left GO'); await new Promise((r) => setTimeout(r, 1500)) }
    for (let i = 0; i < 4 && !s.getState().mine.some((m) => m.chest?.melody); i++) {
      if (what === 'door') s.getState().startPlaceDoor(); else s.getState().startPlaceChest()
      s.getState().setDeployHeight(4); s.getState().placeChest()
      how.push(`${s.getState().pending ? 'placed' : 'nothing placed'} ${!!s.getState().pending?.spot}`)
      await s.getState().sealPlacedChest({ name: what === 'door' ? 'Lantern Gate' : 'Humming Box', lock: { pubkey: '', label: 'a melody', kind: 'melody', melody: { notes, gaps } }, requires: 'a melody', contents: what === 'door' ? [] : [{ kind: 'message', text: 'Well played.' }] })
      how.push(`${s.getState().deployError} ${s.getState().mine.length}`)
      await new Promise((r) => setTimeout(r, 1500))
    }
    c.setState({ cursor: was })
    const g = s.getState()
    return g.mine.find((m) => m.chest?.melody)?.eventId ?? `not sealed: ${JSON.stringify(how)}`
  }, [what, TUNE, GAPS, Number(process.env.AHEAD ?? 3)])
  await page.evaluate(async () => { await (await import('/src/store/padMode.ts')).enterTerrainMode(); const t = (await import('/src/store/useTerrain.ts')).useTerrain; if (!t.getState().active) await t.getState().enter(); t.getState().selectSlot(Math.max(0, t.getState().inventory.hotbar.indexOf(1010))) })
  await page.waitForTimeout(6000)
  if (!size.touch && await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500, force: true }).catch(() => {})
  await page.evaluate(async (id) => { (await import('/src/store/useShards.ts')).useShards.getState().selectSecret(id) }, id)
  const open = page.locator('.modal .chest__below button', { hasText: /^OPEN$/ })
  if (!await open.waitFor({ timeout: 60_000 }).then(() => true, () => false)) { check(tag, 'its card came up', false, String(id)); await page.screenshot({ path: `${OUT}/${tag}-nocard.png` }); await ctx.close(); return }
  await page.waitForTimeout(2500)
  if (process.env.PEEK) { await page.evaluate(async () => (await import('/src/store/useShards.ts')).useShards.getState().selectSecret(null)); await page.waitForTimeout(3000); await page.screenshot({ path: `${OUT}/${tag}-peek-${process.env.AHEAD}.png` }); await ctx.close(); return }
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` })
  // With the mouse caught in GO a card has the app's own pointer (hooks/virtualCursor.ts), steered by how far the mouse goes: a click lands where that is.
  const steer = async (x, y) => {
    for (let i = 0; i < 6; i++) {
      const at = await page.evaluate(async () => { const m = await import('/src/hooks/virtualCursor.ts'); return document.pointerLockElement && m.virtualCursorOn() ? m.virtualCursorAt() : null })
      if (!at) return false
      if (Math.hypot(at.x - x, at.y - y) < 3) { await page.mouse.down(); await page.mouse.up(); return true }
      // A headless browser says 0 for how far a caught mouse went: said here. The press itself is the browser's own.
      await page.evaluate(([dx, dy]) => { const c = document.pointerLockElement; for (const [E, t] of [[PointerEvent, 'pointermove'], [MouseEvent, 'mousemove']]) c.dispatchEvent(new E(t, { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, movementX: dx, movementY: dy })) }, [x - at.x, y - at.y]); await page.waitForTimeout(300)
    }
    throw new Error(`the pointer did not get there: ${await page.evaluate(async () => JSON.stringify((await import("/src/hooks/virtualCursor.ts")).virtualCursorAt()))} for ${x},${y}`)
  }
  const press = async (loc) => { const r = await loc.boundingBox(); if (!r) throw new Error(`nothing to press: ${loc}`); if (!size.touch && await steer(r.x + r.width / 2, r.y + r.height / 2)) return; await (size.touch ? page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2) : page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)) }
  if (FILM) mkdirSync(`${OUT}/film-${tag}`, { recursive: true })
  // Its first showing is fetched and drawn before the clock is held, then put away.
  if (process.env.CARD) { const b = await open.boundingBox(); await shot('0-card'); check(tag, 'OPEN stays where it is', JSON.stringify(b) === JSON.stringify(await open.boundingBox()), JSON.stringify([b, await open.boundingBox(), await open.count()])) }
  if (process.env.CARD) await page.evaluate(async () => {
    window.__did = []
    const why = () => (new Error().stack ?? '').split('\n').slice(3, 9).map((l) => l.trim().replace(/https?:\/\/[^/]*/, '').replace(/\?[^:)]*/, '')).join(' < ')
    for (const t of ['pointerdown', 'pointerup', 'mousedown', 'click']) window.addEventListener(t, (e) => window.__did.push(`${t} ${e.target.tagName}.${String(e.target.className).slice(0, 40)} ${e.clientX},${e.clientY} lock=${!!document.pointerLockElement}`), true)
    const { useShards } = await import('/src/store/useShards.ts'), { useMelody } = await import('/src/store/useMelody.ts')
    useShards.subscribe((n, w) => { if (n.selectedSecret !== w.selectedSecret) window.__did.push(`card ${n.selectedSecret} ${why()}`) })
    useMelody.subscribe((n) => window.__did.push(`melody ${!!n.at} ${why()}`))
  })
  await press(open)
  if (!await page.locator('.voidsiren__pads .mpad:visible').first().waitFor({ timeout: 60_000 }).then(() => true, () => false)) { await shot('0-no-pads'); check(tag, 'OPEN brought up the pads', false, await page.evaluate(() => [...(window.__did ?? []), document.querySelector('.modal')?.innerText.slice(0, 200), document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.className].join('\n     '))); await ctx.close(); return }
  await page.waitForTimeout(9000)
  await press(page.locator('.voidsiren__close')); await page.waitForTimeout(2500)
  check(tag, 'put away unplayed, its card is back', await open.isVisible())
  let n = 0, clock = 0
  await page.evaluate(() => window.__hold())
  const go = async (ms, until) => { for (let t = 0; t < ms; t += STEP) { await page.evaluate((d) => window.__step(d), STEP); clock += STEP; if (FILM) await page.screenshot({ path: `${OUT}/film-${tag}/${String(n++).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 88 }); if (until && await until()) return true } return !until }
  const phase = () => page.evaluate(() => (document.querySelector('.terrain-held--voidsiren.is-over') ? 'over' : document.querySelector('.voidsiren__play.is-won') ? 'won' : document.querySelector('.voidsiren__play') ? 'play' : 'gone'))
  const at = () => page.evaluate(() => JSON.stringify([...document.querySelectorAll('.voidsiren__play .mpad, .voidsiren__play .mline, .voidsiren__play .mmarks, .voidsiren__close, .voidsiren__nearer')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) })))
  await go(400)
  await press(open); await go(1800)
  await shot('1-rest')
  const laid = await page.evaluate(() => { const r = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && { x: b.left, y: b.top, r: b.right, b: b.bottom } }, over = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b; const line = r('.voidsiren__play .mline'), room = r('.voidsiren__mark--room'), pads = r('.voidsiren__pads'), x = r('.voidsiren__close'), z = r('.voidsiren__nearer'); return { line, room, over: [over(line, room), over(line, pads), over(line, x), over(line, z)] } })
  check(tag, 'the line lies over nothing: not the instrument, the pads or the two buttons', laid.over.every((o) => !o), JSON.stringify(laid))
  const was = await at()
  const pad = async (midi) => { const all = page.locator(`.voidsiren__pads .mpad[data-pad="${midi - 72}"]:visible`); await press(all.first()) }
  if (process.env.HEAR) { await press(page.locator('.mbar__hear')); await go(2400); await shot('0-hear'); await go(2600) }
  // A wrong one first, and it goes out.
  if (!FILM) { for (const m of [72, 74, 76, 77, 79, 81]) { await pad(m); await go(240) } await go(2600); check(tag, 'a wrong tune: the row is empty again', (await page.locator('.mmarks').first().getAttribute('aria-label')) === `0 of ${TUNE.length} notes`); await go(3000) }
  for (let i = 0; i < TUNE.length; i++) { await pad(TUNE[i]); await go(i === TUNE.length - 1 ? 80 : 280); if (i === 3) await shot('2-mid-tune') }
  check(tag, 'nothing moved while it was played', (await at()) === was)
  let won = false
  for (let i = 0; i < 200 && !won; i++) { won = (await phase()) === 'won'; if (!won) { await page.waitForTimeout(50); await go(STEP) } }
  check(tag, 'the right tune: it answers', won)
  const began = clock
  await go(420 + 430 + 215 + 215 + 200); await shot('3-answer')
  const openedAt = async () => page.evaluate(async (id) => { const o = await import('/src/store/useOpenedChests.ts'), s = (await import('/src/store/useShards.ts')).useShards; return o.openedByHand(s.getState().mine.find((m) => m.eventId === id).inner.pubkey, id, s.getState().mine.find((m) => m.eventId === id).chest.lockPubkey) }, id)
  check(tag, 'still shut in the middle of it', !await openedAt())
  await go(4000, openedAt)
  check(tag, 'open on the last note, in the time it was made in', Math.abs(clock - began - (420 + GAPS.reduce((a, b) => a + b, 0))) < 260, `${clock - began} ms`)
  await go(1100); await shot('4-hold')
  const held = clock
  await go(3000, async () => (await phase()) === 'over')
  check(tag, 'it holds about two seconds', clock - held > 700 && clock - held < 1500, `${clock - held + 1100} ms`)
  await go(2000, async () => (await phase()) === 'gone')
  await go(240); await shot('5-sinks'); await go(1800); await shot('6-open'); await go(600)
  const back = await page.evaluate(() => ({ play: !!document.querySelector('.voidsiren__play'), bar: [...document.querySelectorAll('.terrain-hotbar')].some((e) => getComputedStyle(e).visibility === 'visible') }))
  check(tag, 'the instrument is away and the controls are back', !back.play && back.bar, JSON.stringify(back))
  check(tag, 'nothing was sent', sent.length === 0, String(sent.length))
  check(tag, 'no errors', errors.length === 0)
  await ctx.close()
}
try { for (const s of SIZES) for (const w of ['chest', 'door']) if (!process.env.WHAT || process.env.WHAT === w) await run(s, w).catch((e) => check(`${s.name}-${w}`, 'ran', false, e.message.slice(0, 300))) } finally { await browser.close() }
console.log(failed ? `${failed} FAILED` : 'all ok')
process.exit(failed ? 1 : 0)
