/**
 * tutorial-walk-shots.mjs: the whole first-arrival tutorial, played as a new player plays it (owner, 2026-12-22: "the
 * tutorial has controls/ui that isnt in the app anymore"). A brand-new identity the app makes itself arrives, and every
 * step is done with what the step names: real fingers on a phone, a real mouse and keys on a desktop. Each step is shot
 * as it comes up, and again once it is answered where that shows something.
 *
 * It checks as it goes: each control the step points at is on screen and pressable where a player sees it; a tap on HOP
 * HERE is answered with a kind word; Space held hops after NEXT was clicked; a reload mid-way comes back to the same
 * step; and the pad reads and stands the same just before and just after the tutorial ends.
 *
 * JUMP=1 only takes a picture of each step, going to it by its id: it needs nothing of the new steps, so the same
 * pictures can be taken of the app as it was.
 *
 * Nothing reaches a relay: every request but the dev server's is refused, every socket is answered here (EOSE, and a
 * refusal for anything sent), and LOCAL is set before the page loads.
 *
 * The Hammer falls out of the third block mined (owner, 2026-12-26): shot as it tumbles out, lands, and once it is yours.
 *
 *   node scripts/tutorial-walk-shots.mjs [url] [out dir] [prefix]     SIZE=phone|tall|side|desktop (tall: 412x915)  JUMP=1  FROM=<step id>  UNTIL=<step id> (shot, and no further)  AWAY=1 (TV and the tour from the items step, and back)  TOUR=1 (only the tour's cards on a phone on its side)  MENU=1 (only the open menu under every step's card, on upright phones, or on their side with SIZE=side, and a phone turned with it open; ONLY=<step,step> just those steps, and the turns; AT=915x320,... just those sizes)
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

// COMPILER=0: the Compiler a dev server grants every identity turned off (lib/blueprint/devGrant.ts), as a new player has none.
const BASE = (process.argv[2] ?? 'http://127.0.0.1:5461/') + (process.env.COMPILER === '0' ? '?compiler=0' : '')
const OUT = process.argv[3] ?? '/tmp/tutorial-walk'
const PREFIX = process.argv[4] ?? 'after'
const JUMP = process.env.JUMP === '1'
mkdirSync(OUT, { recursive: true })

const SIZES = {
  phone: { viewport: { width: 390, height: 844 }, touch: true },
  tall: { viewport: { width: 412, height: 915 }, touch: true },
  side: { viewport: { width: 844, height: 390 }, touch: true },
  desktop: { viewport: { width: 1440, height: 900 }, touch: false },
}
const ORDER = ['welcome', 'box', 'open', 'take', 'city-first', 'inventory', 'to-chunk', 'open-terrain', 'survey', 'mine', 'place-blocks', 'back-to-course', 'to-course', 'walk', 'gravity', 'run', 'finish', 'workshop', 'choice']
const ROUTES = ['straylight', 'straylight-identity', 'straylight-open', 'earth', 'earth-pick', 'earth-board', 'earth-ride', 'agents', 'friend', 'build-place', 'done']

let failed = 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

/** The dev server's first page finds its packages and loads again; done here once, so no walk is cut short by it. */
async function warmUp() {
  const ctx = await browser.newContext({ serviceWorkers: 'block' })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) ws.connectToServer() })
  const page = await ctx.newPage()
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForSelector('.tutorial-modal', { timeout: 120_000 }).catch(() => {})
  await sleep(15_000)
  await ctx.close()
}

/** TV's anonymous count of who is watching goes out on LOCAL too, by a key made for the tab (src/lib/tv/watching.ts). Answered here like the rest. */
const WATCHING_KIND = 23334

async function open(name) {
  const size = SIZES[name]
  const ctx = await browser.newContext({ viewport: size.viewport, hasTouch: size.touch, isMobile: size.touch, deviceScaleFactor: size.touch ? 2 : 1, serviceWorkers: 'block' })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  let sent = 0, page = null
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m
      try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      if (m[0] === 'EVENT') { if (m[1]?.kind !== WATCHING_KIND) sent++; console.log(`${name}: SENT kind ${m[1]?.kind} to ${new URL(ws.url()).host}, tags ${JSON.stringify((m[1]?.tags ?? []).map((t) => (t[0] === 'd' || t[0] === 'A' ? t.slice(0, 2) : t[0])))}, made ${Math.round(Date.now() / 1000) - m[1]?.created_at} s ago`); page?.evaluate(() => localStorage.getItem('onosendai:live')).then((v) => console.log(`${name}: live switch then: ${v}`)).catch(() => {}); ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) }
    })
  })
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('shots:init')) { sessionStorage.setItem('shots:init', '1'); localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:menu-open', 'closed') } } catch {} })
  page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (e) => console.log(`${name}: page error: ${e.message}`))
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  // What a newcomer sees before the first card is up.
  for (let i = 1, t0 = Date.now(); Date.now() - t0 < 120_000 && !(await page.locator('.tutorial-modal').isVisible().catch(() => false)); i++) {
    if (!JUMP && i <= 12) await page.screenshot({ path: `${OUT}/${PREFIX}-${name}-00-arriving-${String(i).padStart(2, '0')}.png` }).catch(() => {})
    await sleep(300)
  }
  await page.waitForSelector('.tutorial-modal', { timeout: 120_000 })
  await sleep(4000)
  const cdp = size.touch ? await ctx.newCDPSession(page) : null
  return { name, size, ctx, page, cdp, sent: () => sent }
}

/** Runs in the page, `m` its module loader. */
const run = (page, body, arg) => page.evaluate(async ([body, arg]) => { const m = (p) => import(p); return await (0, eval)(`(async (m, arg) => { ${body} })`)(m, arg) }, [body, arg])
const tut = (page) => run(page, `
  const t = (await m('/src/store/useTutorial.ts')).useTutorial.getState()
  const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState()
  return { active: t.active, step: t.active ? t.script.steps[t.index].id : null, done: t.done, note: t.stepNote ?? null, glow: t.stepHighlight ?? t.script.steps[t.index]?.scene?.highlight ?? null,
    mode: (await m('/src/store/padMode.ts')).currentPadMode(), pos: ['x', 'y', 'z'].map((a) => String(cs.position[a])), proof: cs.proof.status }`)

function harness(s) {
  const { page, size, name, cdp } = s
  const check = (ok, what) => { if (!ok) failed++; console.log(`${name}: ${ok ? 'ok  ' : 'FAIL'} ${what}`); return ok }
  const shot = (label) => page.screenshot({ path: `${OUT}/${PREFIX}-${name}-${label}.png` })
  const step = async () => (await tut(page)).step
  /** The middle of what a player sees at `sel`: on screen, not hidden, and the thing on top there. */
  const seen = (sel) => page.evaluate((sel) => {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect(), c = getComputedStyle(el)
      if (!r.width || !r.height || c.visibility !== 'visible' || el.classList.contains('touchops__away')) continue
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
      const top = document.elementFromPoint(x, y)
      return { x, y, clear: c.pointerEvents === 'none' || !!top && (top === el || el.contains(top) || top.contains(el)), over: top?.className?.toString?.().slice(0, 60) ?? '', words: el.textContent.replace(/\s+/g, ' ').trim() }
    }
    return null
  }, sel)
  const waitSeen = async (sel, ms = 20_000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(200)) { const at = await seen(sel); if (at) return at } return null }
  const down = async (at) => { if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] }); else { await page.mouse.move(at.x, at.y); await page.mouse.down() } }
  const move = async (at) => { if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y, id: 1 }] }); else await page.mouse.move(at.x, at.y) }
  const up = async () => { if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else await page.mouse.up() }
  /** A finger's quick tap goes down and up together: at a few frames a second, one sent after the other reads as a hold. */
  const tapAt = async (at, ms = 0) => { if (cdp && !ms) await Promise.all([down(at), up()]); else { await down(at); await sleep(ms || 60); await up() } }
  const tap = async (sel, ms) => {
    const at = await waitSeen(sel)
    if (!check(!!at && at.clear, `${sel} is on screen and clear to press${at ? (at.clear ? ` ("${at.words}")` : `, under ${at.over}`) : ''}`)) return false
    await tapAt(at, ms)
    return true
  }
  const button = (words) => page.locator('button:visible', { hasText: words }).first()
  const until = async (test, ms, every = 250) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(every)) if (await test()) return true; return false }
  /** The next step, on by itself; NEXT where the step is done and waits for it. */
  const onward = async (from, ms = 60_000) => {
    const ok = await until(async () => { const t = await tut(page); return t.step !== from || t.done }, ms)
    if (await step() === from) { await sleep(3500); if (await step() === from && ok) await tap('.tutorial__next') }
    const now = await until(async () => await step() !== from, 8000)
    check(ok && now, `${from} is done by what it says`)
    return ok && now
  }
  /** Where a place in the world is on the screen now. */
  const onScreen = (at) => run(page, `
    const sp = await m('/src/lib/space.ts')
    const store = await m('/src/store/useCyberspace.ts'), cs = store.useCyberspace.getState()
    const o = store.alignedOrigin(cs.anchor, cs.scaleExp), ax = cs.axes(), cam = window.__camera
    const p = { x: BigInt(arg[0]), y: BigInt(arg[1]), z: BigInt(arg[2]) }
    const v = cam.position.clone().set(...['right', 'up', 'out'].map((k) => sp.cellOffset(p[ax[k].axis], o[ax[k].axis], cs.scaleExp, ax[k].dir)))
    const behind = v.clone().applyMatrix4(cam.matrixWorldInverse).z > 0
    v.project(cam)
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, behind }`, at)
  const place = (which) => run(page, `
    const d = await m('/src/tutorial/director.ts'), l = await m('/src/tutorial/layout.ts'), c = await m('/src/tutorial/course.ts')
    const lay = d.useTutorialStage.getState().layout
    const cell = arg === 'chest' ? l.chestCell(lay) : null
    const at = cell ? l.toWorld(lay.frame, cell.f, cell.r, cell.u) : arg === 'finish' ? c.courseToWorld(lay.frame, c.FINISH_CHEST) : c.targetAt(lay.frame)
    return ['x', 'y', 'z'].map((k) => String(at[k]))`, which)
  return { ...s, check, shot, step, seen, waitSeen, down, move, up, tapAt, tap, button, until, onward, onScreen, place }
}

async function jump(name) {
  const h = harness(await open(name))
  for (const id of [...ORDER, ...ROUTES]) {
    await run(h.page, `const u = (await m('/src/store/useTutorial.ts')).useTutorial; u.getState().goTo(arg)`, id)
    await sleep(3500)
    await h.shot(`${String([...ORDER, ...ROUTES].indexOf(id) + 1).padStart(2, '0')}-${id}`)
    console.log(`${name}: ${id}: ${JSON.stringify(await tut(h.page))}`)
  }
  await h.ctx.close()
}

/** MENU=1: every step where the menu can be opened, at 390, 320 and 412 wide, or 667, 844 and 915 on its side: the card and the menu never meet, all that can be tapped in the menu is reached, and the card is as it was once the menu is shut. */
async function menuOpen(name) {
  const h = harness(await open(name)), { page, check, shot, seen, tapAt } = h
  const setMenu = (open) => run(page, `(await m('/src/hooks/useMenuOpen.ts')).setMenuOpen(arg)`, open)
  const look = () => page.evaluate(() => {
    const r = (e) => { const b = e?.getBoundingClientRect(); return b && b.width ? { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) } : null }
    const card = document.querySelector('.demo.tutorial'), hud = document.querySelector('.hud--menu')
    return { card: r(card), menu: r(hud), folded: !!card?.classList.contains('demo--min'), foot: !!card?.classList.contains('demo--bottom'), title: card?.querySelector('.demo__title, .demo__bartitle')?.textContent }
  })
  /** Everything in the menu that can be tapped, each scrolled to: how many, and those the card or the screen's edge has. */
  const taps = () => page.evaluate(() => {
    const hud = document.querySelector('.hud--menu'), was = hud.scrollTop, bad = []
    let n = 0
    for (const e of hud.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="switch"], [tabindex="0"]')) {
      if (!e.getClientRects().length || getComputedStyle(e).visibility !== 'visible') continue
      e.scrollIntoView({ block: 'center' })
      const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, top = document.elementFromPoint(x, y)
      n++
      if (top?.closest('.demo') || y < 0 || y > innerHeight) bad.push(`${e.className || e.tagName} "${e.textContent.trim().slice(0, 20)}"`)
    }
    hud.scrollTop = was
    return { n, bad }
  })
  const only = process.env.ONLY?.split(',')
  const clear = (s) => !!s.menu && !!s.card && (s.card.b <= s.menu.t || s.card.t >= s.menu.b)
  for (const [w, t] of name === 'side' ? [[667, 375], [844, 390], [915, 412], [915, 320]] : [[390, 844], [320, 568], [412, 915]]) {
    if (process.env.AT && !process.env.AT.split(',').includes(`${w}x${t}`)) continue
    await page.setViewportSize({ width: w, height: t })
    let opened = 0
    for (const id of [...ORDER, ...ROUTES].filter((s) => !only || only.includes(s))) {
      await setMenu(false)
      await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo(arg)`, id)
      await sleep(3000)
      if (await page.locator('.tutorial-modal').isVisible().catch(() => false)) continue
      // The step's own menu (Your items, the AI, a friend) is up already; any other is opened as a player opens it.
      const self = !!(await look()).menu, before = self ? null : await look()
      if (!self) { const at = await seen('.hamburger-menu'); if (!at) { console.log(`${name}: ${w} ${id}: no menu button yet`); continue } await tapAt(at); await sleep(1500) }
      const up = await look()
      if (!up.menu || !up.card) { console.log(`${name}: ${w} ${id}: menu ${!!up.menu}, card ${!!up.card}`); continue }
      opened++
      const got = await taps()
      check(clear(up) && up.menu.b - up.menu.t > t / 3 && got.n > 0 && !got.bad.length, `${w} ${id}: the card (${up.folded ? 'folded' : 'open'}${up.foot ? ', at the foot' : ''}) and the menu never meet, ${got.n} things in it reached ${JSON.stringify([up, got.bad.slice(0, 5)])}`)
      await shot(`menu-${w}x${t}-${id}`)
      await setMenu(false); await sleep(1000)
      const after = await look()
      check(!!after.card && !after.folded && !after.menu && (!before || JSON.stringify(after) === JSON.stringify(before)), `${w} ${id}: the menu shut, the card is open${before ? ' and where it was' : ''} ${JSON.stringify(after)}`)
    }
    check(opened >= (only ? 1 : 10), `${w}: the menu was opened at ${opened} steps`)
    // The phone turned with the menu open, and turned back: clear of the card each way, what the step points at in view, and the next card's words after it.
    for (const id of ['agents', 'friend', 'city']) {
      await setMenu(false)
      await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo(arg)`, id); await sleep(3000)
      await setMenu(true); await sleep(1500)
      for (const [a, b] of [[t, w], [w, t]]) {
        await page.setViewportSize({ width: a, height: b }); await sleep(2500)
        const s = await look()
        const points = await page.evaluate(() => { const m = document.querySelector('.hud--menu')?.getBoundingClientRect(), e = document.querySelector('.hud--menu .demo-pulse')?.getBoundingClientRect(); return !e || !m ? null : e.top >= m.top && e.bottom <= m.bottom })
        check(clear(s) && points === (id === 'city' ? null : true), `${w} ${id}: turned to ${a}x${b} with the menu open, the card and the menu never meet${id === 'city' ? '' : ' and what the step points at is in view'} ${JSON.stringify([s, points])}`)
        await shot(`turned-${w}x${t}-${id}-${a}`)
      }
      if (id !== 'agents') continue
      for (const p of ['SKIP', 'JOIN THE COMMUNITY']) { await page.evaluate((label) => [...document.querySelectorAll('.demo button, .tutorial-modal button, .tutorial-card button')].find((e) => e.textContent.includes(label))?.click(), p); await sleep(2500) }
      const now = await look()
      check(now.title === 'Straylight Cafe' && !now.menu && !now.folded, `${w} ${id}: turned and turned back, the next card's words show ${JSON.stringify(now)}`)
    }
    if (only) continue
    // The city: folded by the player, it stays folded; its folded bar over the menu shuts the menu and shows the words.
    await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo('city')`); await sleep(3000)
    const press = async (sel) => { const at = await seen(sel); if (check(!!at?.clear, `${w} city: ${sel} is clear to press`)) { await tapAt(at); await sleep(1500) } }
    await press('.demo.tutorial .demo__icon'); await press('.hamburger-menu'); await setMenu(false); await sleep(1000)
    check((await look()).folded, `${w} city: a card the player folded stays folded`)
    await press('.hamburger-menu'); await press('.demo.tutorial .demo__bar')
    { const now = await look(); check(!now.folded && !now.menu, `${w} city: the folded bar pressed over the menu shows the words and shuts the menu`) }
    await press('.hamburger-menu'); await press('.ask-tv'); await sleep(3000)
    check(!!await seen('.tv__off'), `${w} city: TV opens from the menu`)
    await page.evaluate(() => document.querySelector('.tv__off')?.click()); await sleep(4000)
    { const now = await look(); check(now.title === 'The Cyber City', `${w} city: and the card is back after it ${JSON.stringify(now)}`) }
    // From one step to the next as a player goes, the menu never shut in between: the next card's words show.
    const words = async (label) => { const ok = await page.evaluate((label) => { const b = [...document.querySelectorAll('.demo button, .tutorial-modal button, .tutorial-card button')].find((e) => e.textContent.includes(label) || e.getAttribute('aria-label') === label); b?.click(); return !!b }, label); check(ok, `${w}: ${label} is there to press`); await sleep(2500) }
    for (const [from, ...presses] of [['agents', 'SKIP', 'JOIN THE COMMUNITY'], ['agents', 'SKIP', 'BUILD SOMETHING'], ['friend', 'SKIP', 'JOIN THE COMMUNITY'], ['inventory', 'BACK'], ['earth-board', 'BACK']]) {
      await setMenu(false)
      await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo(arg)`, from); await sleep(3000)
      if (!(await look()).menu) { const at = await seen('.hamburger-menu'); if (at) await tapAt(at); await sleep(1500) }
      const was = await look()
      for (const p of presses) await words(p)
      const now = await look()
      check(!!was.menu && !!now.card && now.title !== was.title && !now.menu && !now.folded, `${w} ${from} > ${presses.join(' > ')}: the next card's words show, the menu shut ${JSON.stringify([was.title, now])}`)
      await shot(`onward-${w}x${t}-${from}-${presses.at(-1).split(' ')[0].toLowerCase()}`)
    }
  }
  check(h.sent() === 0, 'nothing was sent to a relay (but the count of TV viewers)')
  await h.ctx.close()
}

/** TOUR=1: every card of the /demo tour on a phone on its side, NUDGE's pad shut and open: one place, one width (but in MAIN, whose tools stand on the right), clear of the pad. */
async function tour(name) {
  const h = harness(await open(name)), { page, check, shot, waitSeen, tap } = h
  await page.goto(new URL('demo', BASE).toString(), { waitUntil: 'domcontentloaded', timeout: 120_000 })
  check(!!await waitSeen('.demo.tour', 60_000), 'the tour is up')
  await sleep(4000)
  const ids = await run(page, `return (await m('/src/store/useDemo.ts')).useDemo.getState().script.steps.map((s) => s.id)`)
  const look = () => page.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b && b.width ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null }
    const b = document.querySelector('.demo.tour .demo__body')
    return { box: r('.demo.tour'), pad: r('.touchpad--nudge.is-open'), keys: r('.touchpad--scale'), compass: r('.compassdock'), title: r('.demo.tour .demo__title'), hidden: b.scrollHeight - b.clientHeight, sees: b.clientHeight, mode: document.querySelector('.terraindock--view') ? 'view' : document.querySelector('.terrainview') ? 'main' : 'look' }
  })
  for (const [w, t] of [[844, 390], [740, 360], [667, 331], [640, 310], [568, 320]]) {
    await page.setViewportSize({ width: w, height: t })
    const places = new Set()
    for (const id of w === 844 ? ids : [ids[0], 'spawn', 'gibson', 'district']) {
      await run(page, `const d = (await m('/src/store/useDemo.ts')).useDemo.getState(); d.goTo(d.script.steps.findIndex((s) => s.id === arg))`, id)
      // The chat a step opens lies over NUDGE and stays open: shut for the cards after it.
      if (id !== 'chat') await run(page, `(await m('/src/store/useChat.ts')).useChat.getState().setOpen(false)`)
      await sleep(2500)
      for (const open of [false, true]) {
        const now = await look()
        if (now.mode !== 'view' || id === 'chat') {
          if (now.mode !== 'main') places.add(`${now.box[0]},${now.box[1]},${now.box[2]}`)
          const clear = now.mode !== 'look' || !now.keys || (now.box[3] <= now.keys[1] && (!now.compass || now.compass[3] <= now.keys[1]))
          check(now.box[3] <= t / 2 && clear, `${w}x${t} ${id}, ${now.mode}: ${JSON.stringify(now)}`)
          await shot(`tour-${w}x${t}-${id}-${now.mode}`)
          break
        }
        if (!!now.pad !== open) { if (!await tap('.nudgebtn')) break; await sleep(900) }
        const at = await look()
        places.add(`${at.box[0]},${at.box[1]},${at.box[2]}`)
        const ok = !!at.pad === open && (!at.pad || at.box[0] >= at.pad[2]) && at.box[3] <= t / 2 && (id !== ids[0] || at.hidden <= 0)
        if (!ok || id === ids[0] || id === 'gibson') { check(ok, `${w}x${t} ${id}, NUDGE ${open ? 'open' : 'shut'}: ${JSON.stringify(at)}`); await shot(`tour-${w}x${t}-${id}-nudge-${open ? 'open' : 'shut'}`) }
      }
    }
    check(places.size === 1, `${w}x${t}: every card in one place, NUDGE open or shut (${[...places].join(' | ')})`)
  }
  await h.ctx.close()
}

async function walk(name) {
  const h = harness(await open(name))
  const { page, size, check, shot, step, seen, waitSeen, down, move, up, tapAt, tap, button, until, onward, onScreen, place } = h
  const finger = size.touch
  /** Where the player and the cursor stand from the plot by the course, in gibsons, and the planes. */
  const stands = async (when) => console.log(`${name}: ${when}: ${await run(page, `
    const lay = (await m('/src/tutorial/director.ts')).useTutorialStage.getState().layout, l = await m('/src/tutorial/layout.ts'), P = (await m('/src/tutorial/course.ts')).PLOT_STAND
    const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState(), from = (p) => { const f = l.toFrame(lay.frame, p); return [f.f - P.f, f.r - P.r, f.u - P.u].map(Number).join(',') }
    return lay ? 'player ' + from(cs.position) + ' cursor ' + from(cs.cursor) + ' planes head ' + cs.headPlane + ' view ' + cs.plane + ' tutorial ' + lay.plane + ' cover 2^' + lay.cover.height + ' inside ' + l.inRegion(cs.position, lay.cover.base, lay.cover.height) + ' proof ' + cs.proof.status : 'no layout'`).catch((e) => String(e.message).split('\n')[0])}`)
  const arrive = async (id, label = '') => {
    await until(async () => await step() === id, 15_000)
    const t = await tut(page)
    // Stuck is a failure; the steps after it are still walked.
    if (!check(t.step === id, `on ${id} (${Math.round(performance.now() / 1000)} s)${t.step === id ? '' : `, but it is ${t.step}`}`)) {
      await shot(`stuck-before-${id}`)
      await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo(arg)`, id)
      await sleep(3000)
    }
    await sleep(2500)
    const now = await tut(page)
    const box = await page.evaluate(() => { const b = document.querySelector('.demo.tutorial'); if (!b) return null; const r = b.getBoundingClientRect(); return { h: Math.round(r.height), share: Math.round(100 * r.height / innerHeight), scrolls: [...b.querySelectorAll('*'), b].some((e) => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)), says: b.querySelector('.demo__body')?.innerText.replace(/\s+/g, ' ') } })
    console.log(`${name}: ${id}: ${now.mode}; ${JSON.stringify(box)}`)
    // With a mouse MAIN has no SURVEY button, and its cross shows once the mouse is caught.
    if (now.glow && !now.done && (size.touch || !/terrain-/.test(now.glow))) { const at = await waitSeen(now.glow, 6000); check(!!at, `${id}: what it points at is on screen (${now.glow.slice(0, 70)})`) }
    await shot(`${String([...ORDER, ...ROUTES].indexOf(id) + 1).padStart(2, '0')}-${id}${label}`)
    check(!await seen('.bp-unlock__plate'), `${id}: no NEW BLUEPRINT card over it`)
    await stands(id)
  }
  /** HOP HERE held until its bar is full: a finger on it, or Space. */
  /** Held until the bar is full by the page's own clock, which runs late here. */
  const full = () => until(() => run(page, `return (await m('/src/store/hopHold.ts')).useHopHold.getState().phase !== 'holding'`), 20_000)
  const hop = async (id, tapFirst = false) => {
    if (tapFirst) {
      if (finger) await tap('.viewhop', 350); else { await page.keyboard.down('Space'); await sleep(350); await page.keyboard.up('Space') }
      await sleep(400)
      const t = await tut(page)
      check(t.step === id && /Keep holding/.test(t.note ?? ''), `${id}: a tap on HOP HERE is answered kindly ("${t.note}")`)
      await shot(`02-${id}-tapped`)
    }
    if (finger) { const at = await waitSeen('.viewhop'); if (check(!!at?.clear, 'HOP HERE is on screen and clear')) { await down(at); await sleep(1200); await shot(`hold-${id}`); await full(); await up(); await stands(`${id} hop held`) } }
    else { await page.keyboard.down('Space'); await sleep(600); await full(); await page.keyboard.up('Space') }
    return onward(id, 60_000)
  }
  /** Tap the chest until its card says `words`, then press that. */
  const chest = async (which, words) => {
    const want = button(words)
    for (let i = 0; i < 8 && !(await want.isVisible().catch(() => false)); i++) {
      // The finish chest is looked at first, so it is at the cross.
      const at = which === 'finish' ? { x: size.viewport.width / 2, y: size.viewport.height / 2, behind: false } : await onScreen(await place(which))
      if (which === 'finish') { await faceCourse(h, 'FINISH_CHEST'); await sleep(900) }
      const inside = !at.behind && at.x > 0 && at.y > 0 && at.x < size.viewport.width && at.y < size.viewport.height
      if (i === 0) check(inside, `the chest is on screen (${Math.round(at.x)}, ${Math.round(at.y)})`)
      // Up its front, as a player's next tries go.
      // A mouse MAIN holds turns the head as it moves, so it is left still: the look goes to the chest, and the cross clicks it.
      if (await page.evaluate(() => !!document.pointerLockElement)) { await page.mouse.down(); await sleep(60); await page.mouse.up() }
      else if (inside) await tapAt({ x: at.x, y: at.y - (which === 'finish' ? [0, 14, 28, 42] : [28, 14, 42, 0])[i % 4] })
      await sleep(1500)
      const chip = page.locator('.statchip--offer:visible, [class*="offer"] button:visible').first()
      if (i > 2 && await chip.isVisible().catch(() => false)) console.log(`${name}: a chip offers it: ${await chip.textContent()}`)
    }
    if (!check(await want.isVisible().catch(() => false), `a tap on the chest shows ${words}`)) { await shot(`stuck-${which}-${String(words).replace(/\W/g, '')}`); return }
    await shot(`chest-${which}-${String(words).replace(/\W/g, '')}`)
    await pace(`the ${which} chest's card`)
    await press(want)
  }
  const held = () => page.evaluate(() => !!document.pointerLockElement)
  /** Esc, as the browser frees the mouse (a scripted Esc does not reach the browser's own). */
  const freeMouse = async () => { await page.keyboard.press('Escape'); await sleep(800); if (await held()) await page.evaluate(() => document.exitPointerLock()); await sleep(500) }
  /** Press a card's button; with the mouse held, as the drawn triangle over a card presses it (hooks/virtualCursor.ts): a made-up click. */
  const press = async (b) => { if (await held()) await b.evaluate((e) => e.click()); else await b.click() }
  /** Close the chest's window: its ✕, or a tap beside it where TAKE ALL left it scrolled down and the ✕ is off the top (a sideways phone). */
  const closeChest = async () => {
    await sleep(1200)
    if (process.env.UNTIL) { await sleep(2000); await shot('after-take-all') }
    if (!(await page.locator('.modal--top').first().isVisible().catch(() => false))) return
    const x = await seen('.modal--top .modal-close')
    if (x?.clear && await held()) await press(page.locator('.modal--top .modal-close').first()); else if (x?.clear) await tapAt(x); else await tapAt({ x: 24, y: size.viewport.height / 2 })
    await sleep(800)
    check(!(await page.locator('.modal--top').first().isVisible().catch(() => false)), `the chest's window closes (${x?.clear ? 'its X' : 'a tap beside it'})`)
  }
  /** Where the finish chest is on the screen (src/store/finishChestBox.ts), and the blueprint cards waiting. */
  const finishBox = () => run(page, `return { box: (await m('/src/store/finishChestBox.ts')).finishChestBox(), waiting: (await m('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.getState().queue.length }`)
  /** The NEW BLUEPRINT card's box and the chest's, and whether one lies on the other. */
  const cardOnChest = async () => {
    const { box } = await finishBox(), card = await page.evaluate(() => { const r = document.querySelector('.bp-unlock__plate')?.getBoundingClientRect(); return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null })
    return { box, card, on: !!box && !!card && card.left < box.right && card.right > box.left && card.top < box.bottom && card.bottom > box.top }
  }
  /**
   * The finish chest, not opened, with the tutorial's box folded and a blueprint waiting: no card comes up, and a tap in the
   * chest's middle and at each of its corners opens the chest's window. A held mouse looks at each place and clicks the cross.
   */
  const chestTakesTaps = async () => {
    const fold = page.locator('.demo.tutorial .demo__icon').first()
    if (await held()) await fold.evaluate((e) => e.click()); else await tap('.demo.tutorial .demo__icon')
    await sleep(2500)
    const { box, waiting } = await finishBox()
    console.log(`${name}: the finish chest is at ${JSON.stringify(box)}; ${waiting} blueprints wait`)
    check(waiting > 0 && !await seen('.bp-unlock__plate'), 'a blueprint waits while the finish chest is not opened, the tutorial folded')
    await shot('16-finish-folded')
    if (!check(!!box, 'the finish chest is on the screen')) return
    const w = box.right - box.left, t = box.bottom - box.top
    for (const [what, a, b] of [['middle', 0.5, 0.5], ['top left', 0.22, 0.25], ['top right', 0.78, 0.25], ['bottom left', 0.22, 0.75], ['bottom right', 0.78, 0.75]]) {
      const at = { x: box.left + w * a, y: box.top + t * b }
      const over = await page.evaluate((p) => { const e = document.elementFromPoint(p.x, p.y); return e?.closest('button, .demo, .bp-unlock, .instruments, .terrain-act, .chamfered') ? e.className.toString().slice(0, 60) || e.tagName : null }, at)
      check(!over, `nothing lies over the chest's ${what}${over ? `, but ${over}` : ''}`)
      let opened = false
      for (let i = 0; i < 2 && !opened; i++) {
        await faceCourse(h, 'FINISH_CHEST', await held() ? { side: (a - 0.5) * 0.9, up: (0.5 - b) * 0.9 } : undefined)
        await sleep(1200)
        if (await held()) { await page.mouse.down(); await sleep(60); await page.mouse.up() } else await tapAt(at)
        opened = await button(/^OPEN$/).isVisible().catch(() => false) || await until(() => button(/^OPEN$/).isVisible().catch(() => false), 5000)
      }
      check(opened, `a tap on the chest's ${what} reaches it`)
      if (opened) await closeChest()
    }
    check(!await seen('.bp-unlock__plate'), 'its window looked at and closed, the chest still not opened: the blueprint still waits')
    const bar = page.locator('.demo.tutorial .demo__bar').first()
    if (await held()) await bar.evaluate((e) => e.click()); else await tap('.demo.tutorial .demo__bar')
    await sleep(1000)
  }
  const blocks = () => run(page, `const t = (await m('/src/store/useTerrain.ts')).useTerrain.getState().tally; return { mined: t.mined, placed: t.placed }`)

  /** A card taller than the screen: dragged up with the finger, as a player finds its last button. */
  const toFoot = async () => {
    for (let i = 0; finger && i < 6 && !(await seen('.tutorial-card__go'))?.clear; i++) {
      const x = size.viewport.width / 2, y = size.viewport.height
      const t = (type, at) => h.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === null ? [] : [{ x, y: at, id: 1 }] })
      await t('touchStart', y * 0.8)
      for (let k = 1; k <= 8; k++) { await t('touchMove', y * (0.8 - k * 0.075)); await sleep(40) }
      await t('touchEnd', null)
      await sleep(700)
    }
  }
  /**
   * A chest close up at 1440x900 takes the runner's software graphics ten seconds a frame and more, card or no card
   * (PACE=1 measures it), so on a desktop the window is made small (`is` wide) while one is open that near.
   */
  const near = async (is) => { if (finger || process.env.PACE) return; size.viewport = is ? { width: is, height: is > 1100 ? 400 : 500 } : { ...FULL }; await page.setViewportSize(size.viewport); await sleep(1500) }
  const FULL = { ...size.viewport }
  /** PACE=1: how the page keeps up, as frames drawn in five seconds and the longest wait between two. Says when it cannot answer at all. */
  const pace = async (what) => {
    if (!process.env.PACE) return
    const t0 = Date.now()
    const got = await Promise.race([sleep(55_000).then(() => null), page.evaluate(() => new Promise((done) => {
      const t = performance.now(); let n = 0, last = t, worst = 0
      const f = () => { const now = performance.now(); n++; worst = Math.max(worst, now - last); last = now; if (now - t > 5000) done({ frames: n, worst: Math.round(worst), nodes: document.querySelectorAll('*').length, canvases: document.querySelectorAll('canvas').length, held: !!document.pointerLockElement }); else requestAnimationFrame(f) }
      requestAnimationFrame(f)
    })).catch((e) => e.message)])
    console.log(`${name}: pace, ${what}: ${JSON.stringify(got)} (${Date.now() - t0} ms)`)
  }

  /** Back to first person as the card says: RECALL, which brings the camera behind you, then VIEW. */
  const ownEyes = async (tag) => {
    if (await seen('.touchops__recall')) { await tap('.touchops__recall'); await sleep(1200); await shot(`${tag}-behind`); check(/tap VIEW|press V/.test((await tut(page)).note ?? ''), 'behind you, the card says VIEW') }
    // RECALL gave the mouse to the walk: no pointer to click with, so the key the card names.
    if (finger) await tap('.terraindock__btn--viewing'); else await page.keyboard.press('KeyV')
  }

  const from = Math.max(0, ORDER.indexOf(process.env.FROM ?? 'welcome'))
  const until_ = process.env.UNTIL ? ORDER.indexOf(process.env.UNTIL) : ORDER.length
  const part = async (id, play) => {
    const at = ORDER.indexOf(id)
    if (at === until_) { await arrive(id); await sleep(3000); await shot(`until-${id}`); throw Object.assign(new Error('UNTIL'), { until: true }) }
    else if (at >= from && at < until_) await play()
  }
  try {
    if (from) await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo(arg)`, ORDER[from])
    await part('welcome', async () => {
      await arrive('welcome')
      await tap('.tutorial-card__go')
    })
    await part('box', async () => {
      await arrive('box')
      await hop('box', true)
    })
    await part('open', async () => {
      await arrive('open')
      await chest('chest', /^OPEN$/)
      await onward('open')
    })
    await part('take', async () => {
      await arrive('take')
      await pace('VIEW, no card')
      if (process.env.UNTIL) await chest('chest', /^TAKE ALL$/)
      else if (!(await button(/^TAKE ALL$/).isVisible().catch(() => false))) {
        // As a tap beside the chest leaves it: the cursor, and the view, off at the course. Then back the way the card says.
        await run(page, `const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; const c = cs.getState().cursor; cs.setState({ cursor: { ...c, x: c.x + 30n } })`)
        await sleep(2500)
        await shot('04-take-wandered')
        check(/RECALL/.test((await tut(page)).note ?? ''), 'the view gone from the chest, the card says RECALL')
        await tap('.touchops__recall')
        await sleep(1500)
        await shot('04-take-behind')
        check(/tap VIEW|press V/i.test((await tut(page)).note ?? ''), 'behind you, the card says VIEW')
        if (finger) await tap('.terraindock__btn--viewing'); else await page.keyboard.press('KeyV')
        await sleep(2500)
        await shot('04-take-facing')
        await near(800)
        await pace('facing the chest, no card')
        for (let i = 0; i < 6 && !(await button(/^TAKE ALL$/).isVisible().catch(() => false)); i++) {
          const at = { x: size.viewport.width / 2, y: size.viewport.height / 2 }
          if (finger) await tapAt({ x: at.x, y: at.y - 12 * (i % 3) }); else { if (!await page.evaluate(() => !!document.pointerLockElement)) await page.mouse.move(at.x, at.y); await page.mouse.down(); await sleep(60); await page.mouse.up() }
          await sleep(1500)
        }
        await pace('the open chest from your own eyes')
        if (process.env.PACE) {
          // What it costs: the page's own work (a profile), then with one part of the picture taken away at a time.
          const prof = await page.context().newCDPSession(page)
          await prof.send('Profiler.enable'); await prof.send('Profiler.start')
          await sleep(20_000)
          const { profile } = await prof.send('Profiler.stop')
          const self = new Map(), span = (profile.endTime - profile.startTime) / 1000, byId = new Map(profile.nodes.map((n) => [n.id, n.callFrame]))
          profile.samples.forEach((id, i) => { const c = byId.get(id), k = `${c.functionName || '(anonymous)'} ${c.url.split('/').slice(-2).join('/').split('?')[0]}:${c.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i] / 1000) })
          console.log(`${name}: profile over ${Math.round(span)} ms:\n${[...self].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, ms]) => `  ${Math.round(ms)} ms ${k}`).join('\n')}`)
          const css = (text) => page.addStyleTag({ content: text })
          await css('* { backdrop-filter: none !important; -webkit-backdrop-filter: none !important }'); await pace('no blur behind cards')
          await css('.modal canvas { display: none !important }'); await pace('and no picture on the card')
          await css('.modal { background: none !important } .modal__card { box-shadow: none !important }'); await pace('and no dimming or shadow')
          await css('.modal { display: none !important }'); await pace('and the card not drawn at all')
        }
        if (check(await button(/^TAKE ALL$/).isVisible().catch(() => false), 'facing the chest, a tap on it shows TAKE ALL')) await press(button(/^TAKE ALL$/))
        else await chest('chest', /^TAKE ALL$/)
      }
      else await press(button(/^TAKE ALL$/))
      await closeChest()
      await near(false)
      await onward('take')
    })
    await part('city-first', async () => {
      await arrive('city-first')
      await tap('.tutorial__next')
    })
    await part('inventory', async () => {
      await arrive('inventory')
      if (process.env.PACE) throw new Error('PACE=1 stops here')
      if (await held()) { check(/Esc/.test(await page.locator('.demo__wait').innerText()), 'the mouse is held, and the card says Esc'); await freeMouse() }
      // TV and the tour, from the menu this step opens, and out again: the card is back here, the same parts on screen.
      if (process.env.AWAY) {
        const parts = () => page.evaluate(() => document.querySelector('[data-veil]')?.dataset.veil ?? '')
        const veil = await parts()
        for (const [what, open, inside, close] of [['TV', '.ask-tv', '.tv__off', '.tv__off'], ['the tour', '.ask__emoji', '.demo:not(.tutorial)', '.demo:not(.tutorial) [aria-label="Exit the tour"]']]) {
          await run(page, `(await m('/src/hooks/useMenuOpen.ts')).setMenuOpen(true)`)
          await sleep(800)
          await tap(open)
          check(!!await waitSeen(inside, 20_000) && !(await tut(page)).active, `${what} is up, and the tutorial's card is away`)
          await sleep(2500)
          await shot(`05-away-${what.replace('the ', '')}`)
          if (what === 'the tour') {
            // Every word of its first card in sight; on its side, on the smaller phones too.
            for (const [w, h] of [null, ...(name === 'side' ? [[568, 320], [640, 310], [667, 331], [740, 310], [740, 360]] : [])].map((v) => v ?? [FULL.width, FULL.height])) {
              if (w !== FULL.width) { await page.setViewportSize({ width: w, height: h }); await sleep(2500) }
              const card = await page.evaluate(() => { const b = document.querySelector('.demo.tour .demo__body'), c = document.querySelector('.demo.tour .demo__caption').getBoundingClientRect(), r = b.getBoundingClientRect(), all = document.querySelector('.demo.tour').getBoundingClientRect(); return { hidden: b.scrollHeight - b.clientHeight, cut: Math.round(c.bottom - r.bottom), box: [all.left, all.top, all.right, all.bottom].map(Math.round) } })
              check(card.hidden <= 0 && card.cut <= 0, `every word of the tour's first card is in sight at ${w}x${h} (${JSON.stringify(card)})`)
              if (w !== FULL.width) await shot(`05-tour-${w}x${h}`)
            }
            if (name === 'side') { await page.setViewportSize({ ...FULL }); await sleep(1500) }
          }
          await page.evaluate((sel) => document.querySelector(sel)?.click(), close)
          check(await until(async () => await step() === 'inventory', 15_000), `leaving ${what} brings the card back on its step`)
          await sleep(2000)
          check(await parts() === veil, `after ${what} the same parts show`)
          await shot(`05-back-from-${what.replace('the ', '')}`)
        }
      }
      await tap('.tutorial__next')
    })
    // NEXT was clicked: it must not hear the Space that hops (a focused button takes Space as a press).
    await part('to-chunk', async () => {
      await arrive('to-chunk')
      await hop('to-chunk')
    })
    await part('open-terrain', async () => {
      await arrive('open-terrain')
      await ownEyes('open-terrain')
      await onward('open-terrain')
    })
    await part('survey', async () => {
      await arrive('survey')
      if (finger) { const at = await waitSeen('.terrain-act--survey'); if (check(!!at?.clear, 'SURVEY is on screen and clear')) { await down(at); await sleep(2500); await shot('hold-survey'); await sleep(3500); await up() } }
      else { await page.keyboard.down('KeyG'); await sleep(2500); await shot('hold-survey'); await sleep(3500); await page.keyboard.up('KeyG') }
      await onward('survey')
    })
    let hammerShot = false
    await part('mine', async () => {
      await arrive('mine')
      // The moment the Hammer falls out, held as it happens (before a frame is drawn past it): 120 ms in.
      const armHammer = () => run(page, `const d = (await m('/src/store/hammerFind.ts')).useHammerDrop
        window.__hammerSeen = null
        const off = d.subscribe((s) => { if (s.drop && !window.__hammerSeen) { window.__hammerSeen = s.drop.t; window.__hammerAt = s.drop.t + 120; off() } })`)
      if (finger) {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await until(async () => (await tut(page).catch(() => ({}))).active, 90_000, 1000)
        await sleep(6000)
        // In MAIN already, or asked for it first (MAIN opens by itself on a load).
        if (await step() === 'open-terrain') await ownEyes('open-terrain-reloaded')
        check(await until(async () => await step() === 'mine', 20_000), 'a reload in the middle comes back to the step it was on')
        await sleep(3000)
        await shot('09-mine-reloaded')
      }
      await armHammer()
      for (let i = 0; i < 20 && await step() === 'mine' && !(await tut(page)).done; i++) {
        await faceBlock(h, i % 6)
        await sleep(900)
        if (i === 0) { await shot('09-mine-facing'); if (finger) check(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.tagName === 'CANVAS'), 'a tap on the block at the cross lands on the scene') }
        if (finger) await tapAt({ x: size.viewport.width / 2, y: size.viewport.height / 2 })
        else if (i % 2) await page.keyboard.press('KeyQ')
        else { await page.mouse.move(size.viewport.width / 2, size.viewport.height / 2); await page.mouse.down(); await sleep(60); await page.mouse.up() }
        await sleep(900)
      }
      // The Hammer out of the third block: tumbling, landed, then yours (scene/HammerPickup.tsx). The page's clock is held
      // at each moment as it falls out (window.__hammerAt, a dev build's), since a frame here takes far longer than it.
      if (await until(() => run(page, `return !!window.__hammerSeen`), 10_000)) {
        hammerShot = true
        const far = []
        // Turned to where it fell out (a tap after the third may have turned the view to another block).
        await run(page, `const t = await m('/src/store/useTerrain.ts'), w = await m('/src/lib/walkLook.ts'), d = (await m('/src/store/hammerFind.ts')).useHammerDrop.getState().drop
          const [x, y, z] = t.offsetOf(t.terrainSession, t.headNow())
          if (d) w.faceWalkToward({ x: d.at[0] - x - 0.5, y: d.at[1] - y - 0.5, z: d.at[2] - z - 0.5 })`)
        await sleep(2500); await shot('09-hammer-out'); far.push(await page.evaluate(() => window.__hammerFar ?? null))
        await run(page, `window.__hammerAt = window.__hammerSeen + 250`); await sleep(2500); await shot('09-hammer-falling'); far.push(await page.evaluate(() => window.__hammerFar ?? null))
        await run(page, `window.__hammerAt = window.__hammerSeen + 420`); await sleep(2500); await shot('09-hammer-tumble'); far.push(await page.evaluate(() => window.__hammerFar ?? null))
        await run(page, `window.__hammerAt = window.__hammerSeen + 1300`); await sleep(2500); await shot('09-hammer-landed'); far.push(await page.evaluate(() => window.__hammerFar ?? null))
        console.log(`${name}: the Hammer's distance from the eye at 120, 250, 420 and 1300 ms, in cells: ${far.map((d) => d == null ? '?' : d.toFixed(3)).join(', ')}`)
        check(far.every((d) => d != null) && far[1] > far[0] - 0.01 && far[2] > far[0] - 0.01, 'the Hammer falls away from the eye, never toward it')
        await run(page, `window.__hammerAt = null`)
        check(await until(() => run(page, `return (await m('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hammer === 'found'`), 20_000), 'the Hammer flies to you and is yours')
        await sleep(1200); await shot('09-hammer-yours')
        console.log(`${name}: the Hammer fell out after ${JSON.stringify(await blocks())}, the step ${await step()}`)
      }
      await run(page, `window.__hammerAt = null`)
      check(hammerShot, 'the Hammer fell out of a block on the mine step')
      console.log(`${name}: ${JSON.stringify(await blocks())}`)
      await onward('mine')
    })
    await part('place-blocks', async () => {
      await arrive('place-blocks')
      let placeAt = null
      // When the next step came up, by the page's own clock, and every move of the cursor.
      await run(page, `
        const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace, t = (await m('/src/store/useTutorial.ts')).useTutorial
        window.__cursors = []
        t.subscribe((now, was) => { if (now.index !== was.index) window.__stepAt = Date.now() })
        cs.subscribe((now, was) => { if (now.cursor !== was.cursor) window.__cursors.push(['x', 'y', 'z'].map((k) => String(now.cursor[k])).join() + ' ' + Date.now()) })`)
      for (let i = 0; i < 30 && await step() === 'place-blocks' && !(await tut(page)).done; i++) {
        // Out of the kind in hand: the card says to pick another, and lights its slot.
        { const t = await tut(page); if (/Pick a block/.test(t.note ?? '')) { console.log(`${name}: "${t.note}"`); if (finger) await tap(t.glow); else await page.keyboard.press(`Digit${/nth-child\((\d)/.exec(t.glow)[1]}`) } }
        // Two or more away: a block set against the one beside you would stand where you do. Walled in, mine a way out first.
        // Nor will a tight spot take one from every side: other faces are tried, and every sixth time a block is mined for room.
        if (i % 6 === 5 || !await faceBlock(h, i % 13, 1.9)) {
          await faceBlock(h); await sleep(900)
          if (finger) await tapAt({ x: size.viewport.width / 2, y: size.viewport.height / 2 }); else await page.keyboard.press('KeyQ')
          await sleep(900); continue
        }
        await sleep(900)
        if (await step() !== 'place-blocks') break
        if (finger) { placeAt = await seen('.terrain-act--place') ?? placeAt; await tap('.terrain-act--place') }
        else if (i % 2) await page.keyboard.press('KeyE')
        else { await page.mouse.down({ button: 'right' }); await sleep(60); await page.mouse.up({ button: 'right' }) }
        await until(async () => await step() !== 'place-blocks', 900, 50)
      }
      console.log(`${name}: ${JSON.stringify(await blocks())}`)
      if (finger) {
        // One tap on PLACE too many, just as the view changes under it: the hop stays lined up.
        const cursorNow = () => run(page, `const c = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor; return ['x', 'y', 'z'].map((k) => String(c[k])).join()`)
        const lined = await until(async () => { const t = await tut(page); return t.step === 'back-to-course' && t.mode === 'view' && await cursorNow() !== t.pos.join() }, 10_000, 50)
        const before = await cursorNow()
        const { t0, late } = await page.evaluate(() => { window.__cursors = []; return { t0: window.__stepAt, late: Date.now() - window.__stepAt } })
        check(!!placeAt && !!lined, 'the hop back is lined up as the blocks step ends')
        // Past the time a tap can be meant for PLACE (mainView.ts STRAY_TAP_MS) the cursor is the player's: nothing to try.
        if (late > 2500) console.log(`${name}: ${late} ms since the step came up: too late for the tap on PLACE too many`)
        else if (placeAt && lined) {
          await tapAt(placeAt); await sleep(1500)
          const moves = (await page.evaluate(() => window.__cursors)).map((c) => c.split(' ')), away = moves.find(([c]) => c !== before)
          console.log(`${name}: one tap on PLACE too many ${away ? `moved the cursor, ${away[1] - t0} ms after the step came up; back ${moves.at(-1)[0] === before ? `${moves.at(-1)[1] - away[1]} ms later` : 'never'}` : 'moved nothing'}`)
          check(await cursorNow() === before, 'after a tap on PLACE too many the cursor is on the course')
        }
      }
      await onward('place-blocks')
    })
    await part('back-to-course', async () => {
      await arrive('back-to-course')
      await hop('back-to-course')
    })
    await part('to-course', async () => {
      await arrive('to-course')
      await tap('.nudgebtn')
      await sleep(600)
      await shot('12-to-course-nudge')
      const target = await place('target')
      for (let i = 0; i < 80; i++) {
        const press = await run(page, `
          const mv = await m('/src/lib/moves.ts'), cs = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState()
          const axes = cs.screenAxes ?? cs.axes(), want = { x: BigInt(arg[0]), y: BigInt(arg[1]), z: BigInt(arg[2]) }
          for (const name of ['up', 'right', 'left', 'away', 'toward', 'down']) { const d = mv.moveDirection(axes, name); const off = want[d.axis] - cs.cursor[d.axis]; if (off !== 0n && (off > 0n) === (d.dir > 0)) return name }
          return null`, target)
        if (!press) break
        const at = await seen(`.touchpad--nudge .touchpad__key--${press}`)
        if (!at?.clear) { check(false, `the ${press} arrow is on screen and clear${at ? `, under ${at.over}` : ''}`); break }
        await tapAt(at)
        await sleep(120)
      }
      check(/viewhop/.test((await tut(page)).glow ?? ''), 'on the target, HOP HERE glows')
      await shot('12-to-course-on-target')
      await hop('to-course')
    })
    await part('walk', async () => {
      await arrive('walk')
      await ownEyes('walk')
      await onward('walk')
    })
    await part('gravity', async () => {
      await arrive('gravity')
      if (finger) { 
        // Sent together: a page at a few frames a second must still hear them as one quick double tap.
        const at = await waitSeen('.touchpad__key--down'), t = (type) => h.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x: at.x, y: at.y, id: 1 }] : [] })
        for (let i = 0; i < 6 && await step() === 'gravity' && !(await tut(page)).done; i++) { await Promise.all([t('touchStart'), t('touchEnd'), t('touchStart'), t('touchEnd')]); await sleep(1500) }
      } else await page.keyboard.press('KeyZ')
      await onward('gravity')
    })
    await part('run', async () => {
      await arrive('run')
      let ran = false
      for (let attempt = 0; attempt < 1 && !ran; attempt++) ran = await runCourse(h, attempt)
      if (!ran) {
        console.log(`${name}: the course was not run at this frame rate; standing the player on the finish deck instead`)
        await run(page, `const d = await m('/src/tutorial/director.ts'), c = await m('/src/tutorial/course.ts'); const at = c.courseToWorld(d.useTutorialStage.getState().layout.frame, [0, 10, 29]); (await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ position: at, cursor: { ...at }, anchor: { ...at } })`)
      }
      await onward('run', 60_000)
    })
    await part('finish', async () => {
      await arrive('finish')
      await faceCourse(h, 'FINISH_CHEST')
      await sleep(800)
      await shot('16-finish-facing')
      // Wide enough for the desktop's layout: narrower, the menu's panels lie over the chest.
      await near(1120)
      await chestTakesTaps()
      await chest('finish', /^OPEN$/)
      await sleep(1500)
      if (await button(/^TAKE ALL$/).isVisible().catch(() => false)) await press(button(/^TAKE ALL$/)); else await chest('finish', /^TAKE ALL$/)
      await closeChest()
      await near(false)
      await onward('finish')
    })
    await part('workshop', async () => {
      await arrive('workshop')
      if (!finger && await page.evaluate(() => !!document.pointerLockElement)) { check(/Esc/.test(await page.locator('.demo__wait').innerText()), 'the mouse is held, and the card says Esc'); await page.keyboard.press('Escape'); await sleep(800); if (await page.evaluate(() => !!document.pointerLockElement)) await page.evaluate(() => document.exitPointerLock()); await sleep(500) }
      await tap('.tutorial__action')
      await sleep(3000)
      await shot('17-workshop-open')
      await run(page, `(await m('/src/store/useWorkshop.ts')).useWorkshop.getState().closeWorkshop()`)
      await onward('workshop')
    })
    await arrive('choice')
    await button(/BUILD SOMETHING/).click()
    await arrive('build-place')
    // MAIN with no card over it, as it is again once the tutorial has ended.
    const pad = () => page.evaluate(() => [...document.querySelectorAll('.terraindock__btn, .terrain-act, .terrain-hotbar, .touchpad__key--jump, .touchpad__key--down, .terrain-gravity')].filter((e) => getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().width).map((e) => { const r = e.getBoundingClientRect(); return `${e.className.toString().split(' ').slice(0, 2).join('.')} ${/hotbar/.test(e.className) ? '' : e.textContent.trim()} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}` }).sort())
    const before = await pad()
    await run(page, `(await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo('choice')`)
    await arrive('choice', '-again')
    await toFoot()
    await shot('19-choice-foot')
    await tap('.tutorial-card__go')
    await arrive('done')
    await tap('.tutorial-card__go')
    await sleep(3000)
    const after = await pad()
    check(!!await waitSeen('.bp-unlock__plate', 5000), 'the NEW BLUEPRINT card comes up once the tutorial has ended')
    { const c = await cardOnChest(); check(!c.on, `and it stands clear of the finish chest (card ${JSON.stringify(c.card)}, chest ${JSON.stringify(c.box)})`) }
    if (finger) {
      // A look round that brings the chest to where the card stands: it goes elsewhere.
      await run(page, `const d = await m('/src/tutorial/director.ts'), c = await m('/src/tutorial/course.ts'), w = await m('/src/lib/walkLook.ts'), at = c.courseToWorld(d.useTutorialStage.getState().layout.frame, c.FINISH_CHEST), p = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState().position, v = { x: Number(at.x - p.x), z: Number(at.z - p.z) }, far = Math.hypot(v.x, v.z); w.faceWalkToward({ x: v.x + v.z * 0.3, y: Number(at.y - p.y) - far * 0.3, z: v.z - v.x * 0.3 })`)
      await sleep(2500)
      const c = await cardOnChest()
      check(!c.on, `nor does a look round put the chest under it (card ${JSON.stringify(c.card)}, chest ${JSON.stringify(c.box)})`)
      await shot('41-look-round')
      await faceCourse(h, 'FINISH_CHEST'); await sleep(2000)
    }
    check(JSON.stringify(before) === JSON.stringify(after), `MAIN's buttons read and stand the same as the tutorial ends (${after.length} of them)${JSON.stringify(before) === JSON.stringify(after) ? '' : `\n  before ${before.filter((b) => !after.includes(b)).join(' | ')}\n  after ${after.filter((b) => !before.includes(b)).join(' | ')}`}`)
    await shot('40-after-the-tutorial')
  } catch (e) {
    if (e.until) { check(h.sent() === 0, 'nothing was sent to a relay'); await h.ctx.close(); return }
    failed++
    console.log(`${name}: FAIL ${e.message}; ${JSON.stringify(await tut(page).catch(() => null))}`)
    console.log(`${name}: ${JSON.stringify(await run(page, `
      const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState(), sh = (await m('/src/store/useShards.ts')).useShards.getState(), d = (await m('/src/tutorial/director.ts')).useTutorialStage.getState(), g = await m('/src/tutorial/guideBags.ts')
      const at = (p) => p && ['x', 'y', 'z'].map((k) => String(p[k] - d.layout.cover.base[k])).join(',')
      return { chest: !!sh.discovered[d.stage?.ids.chest], scanning: sh.scanning, given: g.guideBagsFor([d.stage?.ids.boxLookup]).length, position: at(cs.position), cursor: at(cs.cursor), anchor: at(cs.anchor), focus: at(cs.focus?.position), at: { plane: cs.plane, head: cs.headPlane, scale: cs.scaleExp } }`).catch((x) => x.message))}`)
    await shot('stopped').catch(() => {})
  }
  check(h.sent() === 0, 'nothing was sent to a relay (but the count of TV viewers)')
  await h.ctx.close()
}

/** Turn to the nearest block with nothing before it (or the `nth`), as a player looks round for one: straight ahead, up or down before a slant, where a look can fall in a seam. */
const faceBlock = ({ page }, nth = 0, least = 1) => run(page, `
  const [nth, least] = arg
  const t = await m('/src/store/useTerrain.ts'), w = await m('/src/lib/walkLook.ts'), s = t.terrainSession
  if (!s) return null
  const [x, y, z] = t.offsetOf(s, t.headNow()), found = []
  const solid = (a, b, c) => s.world.blockCs(x + a, y + b, z + c) !== 0
  for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (let c = -4; c <= 4; c++) {
    const far = Math.hypot(a, b, c)
    if (far < least || far > 4.5 || !solid(a, b, c)) continue
    let open = true
    for (let k = 1; k < far * 4 - 2 && open; k++) { const f = k / (far * 4), p = [a, b, c].map((v) => Math.round(v * f)); if (!(p[0] === a && p[1] === b && p[2] === c) && (p[0] || p[1] || p[2]) && solid(...p)) open = false }
    if (open) found.push([far + 10 * [a, b, c].filter(Boolean).length, a, b, c])
  }
  found.sort((p, q) => p[0] - q[0])
  const at = found[Math.min(nth, found.length - 1)]
  if (at) w.faceWalkToward({ x: at[1], y: at[2], z: at[3] })
  return at ?? null`, [nth, least])

/** Turn to a place of the course; `off`, so far to its side and over it, in gibsons. */
const faceCourse = ({ page }, which, off = { side: 0, up: 0 }) => run(page, `
  const [which, off] = arg
  const d = await m('/src/tutorial/director.ts'), c = await m('/src/tutorial/course.ts'), w = await m('/src/lib/walkLook.ts')
  const at = c.courseToWorld(d.useTutorialStage.getState().layout.frame, c[which]), p = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState().position
  const v = { x: Number(at.x - p.x), z: Number(at.z - p.z) }, far = Math.hypot(v.x, v.z) || 1
  // The chest's body stands above its cell's middle.
  w.faceWalkToward({ x: v.x - (v.z / far) * off.side, y: Number(at.y - p.y) + 0.6 + off.up, z: v.z + (v.x / far) * off.side })`, [which, off])

/** Run the course with the keys a player has (W, Space, Shift; a phone's page hears them too): the look down its line, a jump at each edge. */
async function runCourse(h, attempt) {
  const { page, until, step, name } = h
  const where = () => run(page, `
    const d = await m('/src/tutorial/director.ts'), l = await m('/src/tutorial/layout.ts'), c = await m('/src/tutorial/course.ts')
    const lay = d.useTutorialStage.getState().layout, p = (await m('/src/store/useCyberspace.ts')).useCyberspace.getState().position
    const f = l.toFrame(lay.frame, p); return { z: f.f - c.COURSE_F, x: f.r - c.COURSE_R, y: f.u }`)
  await run(page, `
    const d = await m('/src/tutorial/director.ts'), c = await m('/src/tutorial/course.ts'), w = await m('/src/lib/walkLook.ts'), f = d.useTutorialStage.getState().layout.frame
    const a = c.courseToWorld(f, [0, 1, 0]), b = c.courseToWorld(f, [0, 1, 20]); w.faceWalkToward({ x: Number(b.x - a.x), y: Number(b.y - a.y), z: Number(b.z - a.z) })`)
  await sleep(1000)
  await page.keyboard.down('KeyW')
  const edges = [5, 11, 18]
  let last = null
  for (const t0 = Date.now(); Date.now() - t0 < 60_000 && await step() === 'run' && !(await tut(page)).done;) {
    const p = await where()
    if (JSON.stringify(p) !== last) { last = JSON.stringify(p) }
    if (p.y < -1) break
    if (edges.length && p.z >= edges[0]) { edges.shift(); await page.keyboard.press('Space'); await sleep(150); await page.keyboard.press('Space') }
    if (p.y >= 10 && p.z >= 31) { await page.keyboard.up('KeyW'); await until(async () => (await tut(page)).done, 8000) ; break }
    await sleep(30)
  }
  await page.keyboard.up('KeyW')
  const t = await tut(page)
  const ok = t.step !== 'run' || t.done
  console.log(`${name}: course run ${attempt + 1}: ${ok ? 'finished' : `ended at ${last}`}`)
  if (!ok) { await run(page, `const d = await m('/src/tutorial/director.ts'), c = await m('/src/tutorial/course.ts'); const at = c.courseToWorld(d.useTutorialStage.getState().layout.frame, c.START_STAND); (await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ position: at, cursor: { ...at }, anchor: { ...at } })`); await sleep(1500) }
  return ok
}

try {
  await warmUp()
  for (const name of (process.env.SIZE ?? 'phone,side,desktop').split(',')) await (JUMP ? jump : process.env.TOUR ? tour : process.env.MENU ? menuOpen : walk)(name)
} finally {
  await browser.close()
}
console.log(failed ? `${failed} checks failed` : 'all checks passed')
process.exit(failed && !JUMP ? 1 : 0)
