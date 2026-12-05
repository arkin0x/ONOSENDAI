/**
 * shard-offer-probe.mjs: a tap on a shard offers its card on the OPEN chip at
 * the foot of the top-left stack, in a real browser, offline (owner,
 * 2026-12-05; hud/shardOffer.ts).
 *
 * At each size, in MAIN and in VIEW: a shard is put where the camera looks
 * and tapped (a finger or the mouse, as the size has it). With the chip
 * (MODE=after, the default) the tap opens no card and shows OPEN and its name;
 * the chip's tap opens the card and the chip goes; a tap on open scene and
 * Escape clear it. In VIEW with a finger the tap puts the cursor on the cell it
 * hit on the shard's surface, not on the shard's origin. Before the chip
 * (MODE=before, on a build without it) the tap opens the card at once, for the
 * before shots.
 *
 * Layout, with a long name as well as a short one: the chip is the stack's last
 * line (under every other chip and the fold arrow), at the row's left edge and
 * height, keeps one line (a long name ends in an ellipsis), is at most 320px
 * wide, overlaps no other chip and stops short of the compass, and its coming
 * moves no other chip. With a panel open from the row (who is here) it is out
 * of sight with the rest and keeps its box; folded, it stays, under the arrow;
 * closing or unfolding puts everything back.
 *
 * Never on the wire: LOCAL before anything (the run aborts otherwise), every
 * origin but localhost refused, and every WebSocket answered by an empty
 * in-process relay. A throwaway key, made here and never kept, signs.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> \
 *   node scripts/shard-offer-probe.mjs http://localhost:5263/ <out dir> [shot prefix]
 * Env: MODE=before|after, SIZES=a,b to run only some sizes (by name, as 412x915t).
 * Exits 1 when a check fails.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out, prefix = 'shot'] = process.argv.slice(2)
if (!url || !out) { console.log('usage: shard-offer-probe.mjs <url> <out dir> [shot prefix]'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })
const MODE = process.env.MODE ?? 'after'

const SIZES = [
  { name: '412x915t', viewport: { width: 412, height: 915 }, touch: true },
  { name: '360x800t', viewport: { width: 360, height: 800 }, touch: true },
  { name: '844x390t', viewport: { width: 844, height: 390 }, touch: true },
  { name: '740x360t', viewport: { width: 740, height: 360 }, touch: true },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

const SHORT = 'Probe Tower'
const LONG = 'The Exceedingly Long Name Of A Very Grand Cathedral Of Glass And Light'

const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

async function open(size) {
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch, hasTouch: size.touch })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/localhost|127\.0\.0\.1/.test(ws.url())) { ws.connectToServer(); return }
    // An empty relay that takes nothing: EVENTs are refused, never kept or passed on.
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey()
  await page.addInitScript(([pk, ns]) => {
    try {
      localStorage.setItem('onosendai:live', '0')
      localStorage.setItem('onosendai:tutorial', 'off')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [getPublicKey(sk), nip19.nsecEncode(sk)])
  page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) console.log(`PAGEERROR: ${e.message}`) })
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__store && !!window.__shards, null, { timeout: 120_000 })
  await page.waitForTimeout(3000)
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); await browser.close(); process.exit(2) }
  await dismissCard(page)
  return { ctx, page }
}

/** GOT IT on the WHAT CHANGED card, while it shows. */
async function dismissCard(page) {
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b })
    if (!got) return
    await page.waitForTimeout(500)
  }
}

const settle = (page, ms = 400) => page.waitForTimeout(ms).then(() => page.evaluate(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(r))
  await frame(); await frame()
}))

async function tapAt(page, size, x, y) {
  if (size.touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await settle(page, 500)
}

/**
 * A cube of a shard, `name`, three render cells across, where the camera looks: at the cursor in VIEW, and `ahead`
 * cells in front of the eye in MAIN (first person: the eye is the cursor, and a shard round the eye takes no taps).
 */
/** Who left the probe's shard: a throwaway key's pubkey, made here, so its card has an author to draw. */
const LEFT_BY = getPublicKey(generateSecretKey())

async function placeShard(page, name, ahead = 0) {
  await page.evaluate(([n, ahead, by]) => {
    const s = window.__store.getState()
    const out = s.axes().out
    const at = { ...s.cursor }
    at[out.axis] = at[out.axis] - BigInt(out.dir) * BigInt(ahead) * (1n << BigInt(s.scaleExp))
    const vertices = []
    const faces = []
    for (const x of [-3, 3]) for (const y of [-3, 3]) for (const z of [-3, 3]) vertices.push({ p: [x, y, z], c: [0.2, 0.8, 1] })
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
    const unit = s.scaleExp - 1
    const shard = { id: 'probe-shard', name: n, unit, extent: 8, mode: 'solid', vertices, faces, up: false, spin: 0, updatedAt: Date.now() }
    const item = { key: 'probe-shard', type: 'shard', at, plane: s.anchorPlane ?? s.plane, height: unit + 4, mine: false, author: by, shard }
    window.__shards.setState((st) => ({ worldItems: () => [item], drawnItems: () => [item], secretByEvent: (k) => (k === item.key ? item : null), discovered: { ...st.discovered } }))
  }, [name, ahead, LEFT_BY])
  await settle(page, 1200)
}

/** Escape closes the card (its place on the Escape stack); the store's selection must be empty after. */
async function closeCard(page) {
  await page.keyboard.press('Escape')
  await settle(page, 500)
  const left = await page.evaluate(() => window.__shards.getState().selectedSecret)
  check(left === null, `Escape closed the card (${left})`)
  if (left !== null) { await page.evaluate(() => window.__shards.getState().selectSecret(null)); await settle(page, 300) }
}

const state = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
  const chip = document.querySelector('.statchip--offer')
  const words = chip?.querySelector('.statchip__words')
  return {
    secret: window.__shards.getState().selectedSecret,
    card: !!document.querySelector('.modal'),
    offer: window.__shardOffer ? window.__shardOffer.getState().offer : undefined,
    chip: chip ? { box: r(chip), text: chip.textContent, seen: getComputedStyle(chip).visibility === 'visible', inRow: !!chip.closest('.instruments > .shardoffer-line'), wordsTrunc: words ? words.scrollWidth > words.clientWidth + 0.5 : false, wordsH: words ? r(words).h : 0, transform: getComputedStyle(chip).textTransform } : null,
  }
})

/** The stack's chips a finger can see, other than the OPEN chip, and the compass's box. */
const scene = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
  const chips = [...document.querySelectorAll('.instruments button, .instruments .hudnotice')]
    .filter((el) => !el.closest('.hudpanel') && !el.classList.contains('statchip--offer'))
    .filter((el) => { const b = r(el); return getComputedStyle(el).visibility === 'visible' && b.w > 0 && b.h > 0 })
    .map((el) => ({ key: (el.getAttribute('aria-label') || el.textContent || el.className).slice(0, 40), box: r(el) }))
  const compass = document.querySelector('.compassdock .compass-3d')
  const chain = document.querySelector('.explorer__toggle--compact, .statchip--live')
  const reticle = document.querySelector('.terrain-crosshair')
  // Everything else a finger presses, outside the stack: the bottom row, the pad, the walk stick, the plane chip, RECENTRE.
  const controls = [...document.querySelectorAll('button, [role="button"], .walkstick, .walkside, .touchpad')]
    .filter((el) => !el.closest('.instruments') && !el.closest('.modal'))
    .filter((el) => { const cs = getComputedStyle(el); const b = r(el); return cs.visibility === 'visible' && cs.display !== 'none' && b.w > 0 && b.h > 0 })
    .map((el) => ({ key: (el.getAttribute('aria-label') || el.className || el.tagName).toString().slice(0, 40), box: r(el) }))
  return { chips, controls, compass: compass && r(compass).w > 0 ? r(compass) : null, chain: chain ? r(chain) : null, reticle: reticle && r(reticle).w > 0 ? r(reticle) : null, vw: innerWidth, vh: innerHeight }
})

const hit = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5
const same = (a, b) => a.length === b.length && a.every((c) => b.some((d) => d.key === c.key && Math.abs(c.box.x - d.box.x) < 1 && Math.abs(c.box.y - d.box.y) < 1))

async function layout(page, tag, name) {
  const before = await scene(page)
  await page.evaluate((n) => window.__shardOffer.setState({ offer: { key: 'probe-shard', name: n } }), name)
  await settle(page, 300)
  const s = await state(page)
  const now = await scene(page)
  check(!!s.chip && s.chip.seen, `${tag}: the chip shows`)
  if (!s.chip) return
  const c = s.chip.box
  check(s.chip.inRow, `${tag}: it is in the top-left stack, on its own line`)
  check(s.chip.transform === 'uppercase', `${tag}: drawn in the HUD's capitals (${s.chip.transform})`)
  if (now.chain) {
    // At the row's left edge, or the arrow's where the arrow steps right of the walk stick's ring (a phone on its side).
    const arrow = now.chips.find((o) => o.key === 'Hide status chips' || o.key === 'Show status chips')
    const left = Math.abs(c.x - now.chain.x) < 1 || (!!arrow && Math.abs(c.x - arrow.box.x) < 1)
    check(left && Math.abs(c.h - now.chain.h) < 1, `${tag}: the row's (or the arrow's) left edge, the row's height (x ${Math.round(c.x)}, h ${Math.round(c.h)} vs CHAIN ${Math.round(now.chain.x)}, arrow ${arrow ? Math.round(arrow.box.x) : '-'})`)
  }
  const lowest = Math.max(...now.chips.map((o) => o.box.y + o.box.h))
  check(c.y >= lowest, `${tag}: the stack's last line, under every other chip (top ${Math.round(c.y)}, lowest ${Math.round(lowest)})`)
  check(c.w <= 320.5, `${tag}: small (${Math.round(c.w)}px wide, 320 at most)`)
  check(c.h <= 45 && s.chip.wordsH <= 14, `${tag}: one line (chip ${Math.round(c.h)}px, words ${Math.round(s.chip.wordsH)}px)`)
  if (name === LONG) check(s.chip.wordsTrunc, `${tag}: the long name ends in an ellipsis`)
  const over = now.chips.filter((o) => hit(o.box, c)).map((o) => o.key)
  check(over.length === 0, `${tag}: over no other chip (${over.join(' | ')})`)
  if (now.compass) check(c.x + c.w <= now.compass.x - 4 && !hit(c, now.compass), `${tag}: short of the compass (right ${Math.round(c.x + c.w)}, compass ${Math.round(now.compass.x)})`)
  check(c.x >= 0 && c.x + c.w <= now.vw, `${tag}: inside the screen`)
  // The crosshair: never under the chip, and on a screen where the chip comes down level with it (a phone on its side),
  // the chip ends 8px or more short of it.
  if (now.reticle) {
    const t = now.reticle
    const level = c.y < t.y + t.h + 24 && t.y < c.y + c.h + 24
    check(!hit(c, t) && (!level || c.x + c.w <= t.x - 8), `${tag}: short of the crosshair (chip right ${Math.round(c.x + c.w)}, crosshair ${Math.round(t.x)}-${Math.round(t.x + t.w)} at y ${Math.round(t.y)}, level ${level})`)
  } else if (tag.includes('MAIN')) check(false, `${tag}: found the crosshair to measure against`)
  const under = now.controls.filter((o) => hit(o.box, c)).map((o) => o.key)
  check(under.length === 0, `${tag}: over none of the other controls (${under.join(' | ')})`)
  check(same(before.chips, now.chips), `${tag}: no other chip moved as it came`)
  return { chip: c, chips: now.chips }
}

async function panelCase(page, size, tag) {
  // Who is here as a chip (its search running), the row's panel opener nearest the chip.
  const opener = await page.evaluate(() => { const el = document.querySelector('.statchip--presence'); if (!el) return null; const b = el.getBoundingClientRect(); return b.width > 0 ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null })
  if (!opener) { console.log(`--   ${tag}: no presence chip to open`); return }
  const rest = await state(page)
  const restChips = await scene(page)
  await tapAt(page, size, opener.x, opener.y)
  const open = await state(page)
  const panel = await page.evaluate(() => !!document.querySelector('.presence--drop'))
  check(panel, `${tag}: who is here opened`)
  check(!!open.chip && !open.chip.seen, `${tag}: with a panel open the chip is out of sight`)
  if (open.chip && rest.chip) check(Math.abs(open.chip.box.x - rest.chip.box.x) < 1 && Math.abs(open.chip.box.y - rest.chip.box.y) < 1 && Math.abs(open.chip.box.w - rest.chip.box.w) < 1, `${tag}: and keeps its box`)
  if (size.shot) await page.screenshot({ path: `${out}/${prefix}-${size.name}-panel-open.png` })
  await page.keyboard.press('Escape')
  await settle(page, 400)
  // Who is here may have finished its search meanwhile (its own life, not the panel's): back to searching, as at rest.
  await page.evaluate(async () => { try { const m = await import('/src/store/usePresence.ts'); m.usePresence.setState({ loading: true }) } catch {} })
  await settle(page, 300)
  const back = await state(page)
  const backChips = await scene(page)
  if (!back.chip || Math.abs(back.chip.box.x - rest.chip.box.x) >= 1 || !same(restChips.chips, backChips.chips)) console.log(`     rest ${JSON.stringify(rest.chip?.box)} ${restChips.chips.map((c) => c.key).join(' | ')}\n     back ${JSON.stringify(back.chip?.box)} seen ${back.chip?.seen} offer ${JSON.stringify(back.offer)} ${backChips.chips.map((c) => c.key).join(' | ')}`)
  check(!!back.chip && back.chip.seen && Math.abs(back.chip.box.x - rest.chip.box.x) < 1, `${tag}: closed, the chip is back where it was`)
  check(same(restChips.chips, backChips.chips), `${tag}: closed, every chip back in its place`)
}

/** The chip's and the arrow's boxes, sampled through a fold's glide (every frame for `ms`). */
async function glide(page, ms) {
  return page.evaluate(async (ms) => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
    const out = []
    const end = performance.now() + ms
    while (performance.now() < end) {
      out.push({ chip: r(document.querySelector('.statchip--offer')), arrow: r(document.querySelector('.chipfold')) })
      await new Promise((res) => requestAnimationFrame(res))
    }
    return out
  }, ms)
}

/** The chips folded away with the arrow: the OPEN chip stays, under the arrow, in its column; unfolded, all back. */
async function foldCase(page, size, tag) {
  const arrow = () => page.evaluate(() => { const el = document.querySelector('.chipfold'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })
  const a = await arrow()
  if (!a) { console.log(`--   ${tag}: no fold arrow`); return }
  await page.evaluate(async () => { try { const m = await import('/src/store/usePresence.ts'); m.usePresence.setState({ loading: true }) } catch {} })
  await settle(page, 300)
  const rest = await scene(page)
  const restChip = (await state(page)).chip
  if (restChip) check(Math.abs(restChip.box.x - a.x) < 1, `${tag} unfolded: the chip's left edge is the arrow's (chip ${Math.round(restChip.box.x)}, arrow ${Math.round(a.x)})`)
  // Fold, sampling the glide: the chip keeps the arrow's left edge and its place under it all the way.
  const press = size.touch ? page.touchscreen.tap(a.x + a.w / 2, a.y + a.h / 2) : page.mouse.click(a.x + a.w / 2, a.y + a.h / 2)
  const [, goingUp] = await Promise.all([press, glide(page, 900)])
  await settle(page, 600)
  const folded = await state(page)
  const a2 = await arrow()
  check(!!folded.chip && folded.chip.seen, `${tag} folded: the chip stays`)
  if (folded.chip && a2) {
    check(folded.chip.box.y >= a2.y + a2.h, `${tag} folded: under the arrow (chip ${Math.round(folded.chip.box.y)}, arrow bottom ${Math.round(a2.y + a2.h)})`)
    check(Math.abs(folded.chip.box.x - a2.x) < 1, `${tag} folded: the chip's left edge is the arrow's (chip ${Math.round(folded.chip.box.x)}, arrow ${Math.round(a2.x)})`)
  }
  const offLine = (frames) => frames.filter((f) => f.chip && f.arrow && (Math.abs(f.chip.x - f.arrow.x) >= 1 || f.chip.y < f.arrow.y + f.arrow.h))
  const badUp = offLine(goingUp)
  check(badUp.length === 0, `${tag} folding: the chip follows the arrow through the glide, its left edge on the arrow's, under it (${goingUp.length} frames, ${badUp.length} off: ${JSON.stringify(badUp[0] ?? null)})`)
  await page.screenshot({ path: `${out}/${prefix}-${size.name}-folded.png` })
  if (a2) {
    const press2 = size.touch ? page.touchscreen.tap(a2.x + a2.w / 2, a2.y + a2.h / 2) : page.mouse.click(a2.x + a2.w / 2, a2.y + a2.h / 2)
    const [, goingDown] = await Promise.all([press2, glide(page, 900)])
    const badDown = offLine(goingDown)
    check(badDown.length === 0, `${tag} unfolding: the chip follows the arrow back down (${goingDown.length} frames, ${badDown.length} off: ${JSON.stringify(badDown[0] ?? null)})`)
  }
  await settle(page, 600)
  await page.evaluate(async () => { try { const m = await import('/src/store/usePresence.ts'); m.usePresence.setState({ loading: true }) } catch {} })
  await settle(page, 300)
  const back = (await scene(page)).chips
  if (!same(rest.chips, back)) console.log(`     rest ${JSON.stringify(rest.chips)}\n     back ${JSON.stringify(back)}`)
  check(same(rest.chips, back), `${tag} unfolded: every chip back in its place`)
  const a3 = await arrow()
  const backChip = (await state(page)).chip
  if (backChip && a3) check(Math.abs(backChip.box.x - a3.x) < 1, `${tag} unfolded again: the chip's left edge is the arrow's (chip ${Math.round(backChip.box.x)}, arrow ${Math.round(a3.x)})`)
}

/** The first visit's step box (terrain/hintRoom.ts): in the same spot before the chip, while it shows, and after. */
async function stepBoxCase(page, size, tag) {
  await page.evaluate(async () => { const m = await import('/src/store/useTerrain.ts'); m.useTerrain.setState({ hint: 0 }) })
  await page.evaluate(() => window.__shardOffer.setState({ offer: null }))
  await settle(page, 800)
  const box = () => page.evaluate(() => { const el = document.querySelector('.terrain-hint__box'); if (!el) return null; const b = el.getBoundingClientRect(); return b.width > 0 ? { x: b.left, y: b.top, w: b.width, h: b.height, room: el.closest('.terrain-hint')?.dataset.room ?? null } : null })
  const before = await box()
  if (!before) { check(false, `${tag}: the step box shows (1 of 3)`); return }
  await page.evaluate((n) => window.__shardOffer.setState({ offer: { key: 'probe-shard', name: n } }), LONG)
  await settle(page, 800)
  const during = await box()
  if (size.shot) await page.screenshot({ path: `${out}/${prefix}-${size.name}-stepbox.png` })
  const chip = (await state(page)).chip
  await page.evaluate(() => window.__shardOffer.setState({ offer: null }))
  await settle(page, 800)
  const after = await box()
  const at = (b) => b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)} ${b.room}` : 'none'
  const still = (a, b) => !!a && !!b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1
  check(still(before, during) && still(before, after), `${tag}: the step box stays put before, during and after the chip (${at(before)} / ${at(during)} / ${at(after)})`)
  if (chip && during) check(!hit(chip.box, during), `${tag}: the chip is not under the step box`)
  await page.evaluate(async () => { const m = await import('/src/store/useTerrain.ts'); m.useTerrain.setState({ hint: m.HINT_DONE }) })
  await settle(page, 300)
}

/**
 * No HUD on: a shard's chip brings the HUD back, with no card, and the HUD goes again once the chip is gone. No HUD only
 * applies at a desktop with the menu closed here: with a finger in MAIN (TERRAIN) or VIEW it steps aside anyway (away
 * with a finger, hud/noHud.ts), so a finger's shard tap there is the same as with No HUD off.
 */
async function noHudCase(page, size, tag, canvas) {
  const nohud = () => page.evaluate(() => !!document.querySelector('.app--nohud'))
  const press = async (label) => { const b = await page.evaluate((l) => { const el = document.querySelector(`button[aria-label="${l}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }, label); if (b) await tapAt(page, size, b.x, b.y); return !!b }
  await page.evaluate(async () => { const m = await import('/src/store/hudSwitches.ts'); m.noHud.set(true) })
  await settle(page, 500)
  if (size.touch) {
    check(!(await nohud()), `${tag} No HUD: with a finger away from your head it steps aside (as before), so the chip shows as with it off`)
    await page.evaluate(async () => { const m = await import('/src/store/hudSwitches.ts'); m.noHud.set(false) })
    await settle(page, 300)
    return
  }
  const closed = await press('Hide panels')
  await settle(page, 400)
  const on = await nohud()
  if (!on) console.log('     ' + JSON.stringify(await page.evaluate(async () => {
    const h = await import('/src/store/hudSwitches.ts')
    const n = await import('/src/hud/NoticeLine.tsx').catch(() => null)
    return { switch: h.noHud.on(), notices: n ? Object.entries(n.useNotices.getState().items).map(([k, v]) => `${k}:${v.tone}`) : '?', menu: !!document.querySelector('.panels, .menu--open, .app-menu'), focus: window.__store.getState().focus, cls: document.querySelector('.app')?.className }
  })))
  check(on, `${tag} No HUD: on, the HUD hidden`)
  if (on) {
    await tapAt(page, size, canvas.x, canvas.y)
    const s = await state(page)
    check(s.offer?.key === 'probe-shard' && s.secret === null && !s.card, `${tag} No HUD: a shard's tap offers it and opens no card (${JSON.stringify(s.offer)}, ${s.secret})`)
    check(!(await nohud()) && !!s.chip && s.chip.seen, `${tag} No HUD: the HUD is back with the chip on it`)
    if (size.shot) await page.screenshot({ path: `${out}/${prefix}-${size.name}-nohud-chip.png` })
    if (s.chip) {
      await tapAt(page, size, s.chip.box.x + s.chip.box.w / 2, s.chip.box.y + s.chip.box.h / 2)
      const t = await state(page)
      check(t.secret === 'probe-shard' && t.card, `${tag} No HUD: the chip's tap opens the card (${t.secret})`)
      await closeCard(page)
    }
    await page.evaluate(() => window.__shardOffer.setState({ offer: { key: 'probe-shard', name: 'Probe Tower' } }))
    await settle(page, 300)
    await page.evaluate(() => window.__shardOffer.setState({ offer: null }))
    await settle(page, 500)
    check(await nohud(), `${tag} No HUD: hidden again once the chip is gone`)
  }
  await page.evaluate(async () => { const m = await import('/src/store/hudSwitches.ts'); m.noHud.set(false) })
  await settle(page, 400)
  if (closed) { await press('Show panels'); await settle(page, 400) }
}

for (const size of SIZES) {
  const { ctx, page } = await open(size)
  for (const mode of ['main', 'view']) {
    if (mode === 'view') { await page.keyboard.press('v'); await settle(page, 1500); await dismissCard(page) }
    const tag = `${size.name} ${mode.toUpperCase()}`
    await page.evaluate(async () => { try { const m = await import('/src/store/usePresence.ts'); m.usePresence.setState({ loading: true }) } catch {} })
    await placeShard(page, SHORT, mode === 'main' ? 8 : 0)
    const vw = size.viewport.width, vh = size.viewport.height
    const cursorBefore = await page.evaluate(() => { const c = window.__store.getState().cursor; return [String(c.x), String(c.y), String(c.z)] })
    const canvas = await page.evaluate(() => { const c = document.querySelector('canvas[data-scene="main"]'); const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
    // The tap: where the camera looks, which is the cursor, where the shard stands.
    await tapAt(page, size, canvas.x, canvas.y)
    // VIEW with a finger: the first tap may only put the cursor on the shard's cell; before the chip, a second opens it.
    let s = await state(page)
    // MAIN with a mouse: the mouse lock owns every click on the scene (hooks/useMouseLock.ts, terrain/TerrainView.tsx
    // terrainPointer: free, a click takes the mouse again and nothing else; captured, it mines at the cross), so no click
    // reaches a shard there, before the chip or after. Headless never gets the lock, so each click only asks for it.
    const mouseMain = !size.touch && mode === 'main'
    if (mouseMain) console.log(`--   ${tag}: the mouse lock takes MAIN's clicks (no shard click path): tap checks skipped, layout checked`)
    if (MODE === 'before' && !s.secret && mode === 'view' && size.touch) { await tapAt(page, size, canvas.x, canvas.y); s = await state(page) }
    await page.screenshot({ path: `${out}/${prefix}-${size.name}-${mode}-tap.png` })
    if (MODE === 'before') {
      if (mouseMain) continue
      check(s.secret === 'probe-shard' && s.card, `${tag} before: the tap opened the shard's card (${s.secret}, on screen ${s.card})`)
      if (s.secret) await closeCard(page)
      continue
    }
    check(s.secret === null && !s.card, `${tag}: the tap opened no card (${s.secret})`)
    if (mode === 'view' && size.touch) {
      // The shard stands at the cursor (its origin), three cells across: the tap hits its near face, a cell or two toward
      // the eye, and the cursor goes there, not to the origin (owner, 2026-12-05).
      const after = await page.evaluate(() => { const c = window.__store.getState().cursor; return [String(c.x), String(c.y), String(c.z)] })
      const off = after.map((v, i) => Number(BigInt(v) - BigInt(cursorBefore[i])))
      const scale = await page.evaluate(() => window.__store.getState().scaleExp)
      const cells = off.map((v) => v / 2 ** scale)
      const far = Math.max(...cells.map(Math.abs))
      check(far >= 1 && far <= 2.01, `${tag}: the tap put the cursor on the cell it hit, not the shard's origin (moved ${cells.join(', ')} cells)`)
    }
    if (!mouseMain) check(s.offer?.key === 'probe-shard', `${tag}: the tap offered the shard (${JSON.stringify(s.offer)})`)
    if (!mouseMain) check(!!s.chip && /OPEN PROBE TOWER/i.test(s.chip.text ?? ''), `${tag}: the chip says OPEN ${SHORT.toUpperCase()} (${s.chip?.text})`)
    // The chip's tap: the card, and the chip gone.
    if (s.chip) {
      await tapAt(page, size, s.chip.box.x + s.chip.box.w / 2, s.chip.box.y + s.chip.box.h / 2)
      const t = await state(page)
      check(t.secret === 'probe-shard', `${tag}: the chip's tap opened the shard's card (${t.secret})`)
      check(!t.chip && t.offer === null, `${tag}: and the chip went`)
      check(t.card, `${tag}: the card is on screen`)
      await page.screenshot({ path: `${out}/${prefix}-${size.name}-${mode}-card.png` })
      await closeCard(page)
    }
    // A tap on open scene clears an offer: a corner of the scene, well away from the shard and the HUD.
    await page.evaluate(() => window.__shardOffer.setState({ offer: { key: 'probe-shard', name: 'Probe Tower' } }))
    await settle(page, 200)
    // Open scene: the first point, away from the middle where the shard stands, that lands on the scene's own canvas.
    const open = await page.evaluate(() => {
      const w = innerWidth, h = innerHeight
      for (const [fx, fy] of [[0.5, 0.12], [0.5, 0.88], [0.15, 0.5], [0.85, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7], [0.08, 0.35], [0.92, 0.65]]) {
        const x = Math.round(w * fx), y = Math.round(h * fy)
        const el = document.elementFromPoint(x, y)
        if (el && el.tagName === 'CANVAS' && el.dataset.scene === 'main') return { x, y }
      }
      return null
    })
    check(!!open, `${tag}: found open scene to tap (${JSON.stringify(open)})`)
    if (open) await tapAt(page, size, open.x, open.y)
    const cleared = await state(page)
    check(cleared.offer === null, `${tag}: a tap on open scene clears it (${JSON.stringify(cleared.offer)})`)
    // Escape clears it.
    await page.evaluate(() => window.__shardOffer.setState({ offer: { key: 'probe-shard', name: 'Probe Tower' } }))
    await settle(page, 200)
    // MAIN with a mouse: the click above asked for the mouse, and an Escape within 400ms of losing it only frees it
    // (hooks/useMouseLock.ts escFreedMouse), as the browser does: give it that long first.
    if (mouseMain) await settle(page, 900)
    if (await page.evaluate(() => !!document.pointerLockElement)) { await page.keyboard.press('Escape'); await settle(page, 600) }
    // One Escape closes one thing, a modal, then the menu, then the newest chip (hooks/useEscape.ts): on a desktop the menu
    // is open beside the scene, so it goes first.
    let esc = null
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Escape')
      await settle(page, 300)
      esc = await state(page)
      if (esc.offer === null) break
    }
    if (esc.offer !== null) console.log(`     after Escape: lock ${await page.evaluate(() => String(document.pointerLockElement?.tagName))} offer ${JSON.stringify(esc.offer)} chip ${JSON.stringify(esc.chip)}`)
    check(esc.offer === null, `${tag}: Escape clears it`)

    if (mode === 'main') await stepBoxCase(page, { ...size, shot: true }, tag)
    if (mode === 'view') await noHudCase(page, { ...size, shot: true }, tag, canvas)
    for (const [label, name] of [['short', SHORT], ['long', LONG]]) {
      await page.evaluate(() => window.__shardOffer.setState({ offer: null }))
      await settle(page, 200)
      await layout(page, `${tag} ${label}`, name)
      await page.screenshot({ path: `${out}/${prefix}-${size.name}-${mode}-${label}.png` })
      if (label === 'long') await panelCase(page, { ...size, shot: mode === 'main' }, `${tag} ${label}`)
      if (label === 'long' && mode === 'main') await foldCase(page, size, `${tag} ${label}`)
    }
    await page.evaluate(() => window.__shardOffer.setState({ offer: null }))
    await settle(page, 200)
  }
  await ctx.close()
}

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok')
process.exit(fails.length ? 1 : 0)
