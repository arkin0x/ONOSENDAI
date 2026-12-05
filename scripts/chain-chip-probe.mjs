/**
 * chain-chip-probe.mjs: the top-left chips while one is open, and the CHAIN
 * explorer's scrubber, in a real browser, offline (owner, 2026-12-05: "chain
 * scrubber buttons are broken and chain overlay is a whole row below the
 * button. just hide all chips while one chip is open").
 *
 * At each size, in MAIN and in VIEW: every chip that opens a panel is opened
 * in turn, and the probe checks that every other chip is out of sight and out
 * of reach, that the panel lies directly under its own chip, inside the
 * screen, over nothing outside the stack, and that closing it puts every
 * chip back where it was. With CHAIN open it checks the scrubber's four
 * buttons: each a 44px target nothing covers, at the head and at the spawn,
 * and each moving the explorer (spawn, forward one, head, back one).
 *
 * Never on the wire: LOCAL before anything (the run aborts otherwise), every
 * origin but localhost refused, and every WebSocket answered by an empty
 * in-process relay. A throwaway key, made here and never kept, signs.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> \
 *   node scripts/chain-chip-probe.mjs http://localhost:5241/ <out dir> [shot prefix]
 * Env: PAD=<n> for the chain's length as the chip shows it (31326), SIZES=a,b
 * to run only some of the sizes (by name, as 412x915t). Exits 1 when a check
 * fails.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out, prefix = 'shot'] = process.argv.slice(2)
if (!url || !out) { console.log('usage: chain-chip-probe.mjs <url> <out dir> [shot prefix]'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })
const PAD = Number(process.env.PAD ?? 31326)

const SIZES = [
  { name: '360x800t', viewport: { width: 360, height: 800 }, touch: true },
  { name: '412x915t', viewport: { width: 412, height: 915 }, touch: true, shot: true },
  { name: '840x1000t', viewport: { width: 840, height: 1000 }, touch: true },
  { name: '928x969t', viewport: { width: 928, height: 969 }, touch: true },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, touch: false, shot: true },
  { name: '1920x1080', viewport: { width: 1920, height: 1080 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

/** A page of the app in LOCAL with the network refused, on a chain of its own (a spawn and a step), shown PAD long. */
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
  // A cold dev server takes a while to hand the page its modules: wait for the stores' window handles.
  await page.waitForFunction(() => !!window.__store && !!window.__walk, null, { timeout: 120_000 })
  await page.waitForTimeout(3000)
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); await browser.close(); process.exit(2) }
  // One step makes the spawn and a hop: WALK, a held key, until both have landed.
  await page.evaluate(() => window.__walk.getState().enter())
  await page.waitForTimeout(1500)
  const standing = () => page.evaluate(() => {
    const w = window.__walk.getState(), s = window.__store.getState()
    return { ready: s.events.length >= 2 && w.behind === 0 && w.open === null && w.running === null && !w.falling, events: s.events.length, behind: w.behind, open: w.open !== null, running: w.running !== null }
  })
  let at = await standing()
  for (let tries = 0; tries < 30 && at.events === 0 && at.behind === 0 && !at.open && !at.running; tries++) {
    await page.keyboard.down('w'); await page.waitForTimeout(500); await page.keyboard.up('w'); await page.waitForTimeout(1500)
    at = await standing()
  }
  for (let i = 0; i < 720 && !at.ready; i++) { await page.waitForTimeout(250); at = await standing() }
  if (!at.ready) { console.log(`ABORT: the first step never landed: ${JSON.stringify(at)}`); await browser.close(); process.exit(2) }
  await page.evaluate(() => window.__walk.getState().exit?.())
  await page.waitForTimeout(800)
  // Back to MAIN (the walk store's exit, or Escape), then the chain shown PAD long.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  await page.evaluate((n) => {
    const s = window.__store.getState()
    const real = s.focusChain()
    const chain = Array.from({ length: n }, (_, i) => real[Math.min(i, real.length - 1)])
    window.__store.setState({ focusChain: () => chain, events: [...s.events] })
  }, PAD)
  await page.waitForTimeout(600)
  // A returning player's WHAT CHANGED card (store/whatChanged.ts) over everything: GOT IT.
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

async function press(page, size, box) {
  const x = box.x + box.w / 2, y = box.y + box.h / 2
  if (size.touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await settle(page)
}

/**
 * The chips of the stack that a finger can see and reach: every button and
 * notice in .instruments, outside any open panel, with a box, its own
 * visibility visible and its opacity above 0.05.
 */
const chips = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
  return [...document.querySelectorAll('.instruments button, .instruments .hudnotice, .instruments [role="status"] > button')]
    .filter((el) => !el.closest('.hudpanel'))
    .map((el) => {
      const cs = getComputedStyle(el)
      let op = 1
      for (let n = el; n && n !== document.body; n = n.parentElement) op *= Number(getComputedStyle(n).opacity)
      return { key: (el.getAttribute('aria-label') || el.textContent || el.className).slice(0, 40), box: r(el), seen: cs.visibility === 'visible' && op > 0.05 && r(el).w > 0 && r(el).h > 0 }
    })
})

/** The open panel's box and anything outside the stack it lies over (the compass, the bottom controls). */
const panelInfo = (page, sel) => page.evaluate((s) => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
  const p = document.querySelector(s)
  if (!p) return null
  const pb = r(p)
  const hit = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5
  const others = [...document.querySelectorAll('.compassdock canvas, .compassdock button, button, [role="button"]')]
    .filter((el) => !el.closest('.instruments') && !el.closest('.modal'))
    .filter((el) => { const cs = getComputedStyle(el); const b = r(el); return cs.visibility === 'visible' && cs.display !== 'none' && b.w > 0 && b.h > 0 })
    .filter((el) => hit(pb, r(el)))
    .map((el) => (el.getAttribute('aria-label') || el.className || el.tagName).toString().slice(0, 40))
  return { box: pb, over: others, vw: innerWidth, vh: innerHeight, scrollH: p.scrollHeight, clientH: p.clientHeight }
}, sel)

/** The scrubber's four buttons: boxes, whether each centre and each corner inset 4px hits the button itself, and the mark. */
const scrubber = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
  const body = document.querySelector('.explorer__chiprow ~ .explorer__body')
  if (!body) return null
  const btns = [...body.querySelectorAll('.explorer__scrub .explorer__step, .explorer__row .explorer__btn')]
  const mark = body.querySelector('.explorer__mark')
  const rail = body.querySelector('.explorer__rail')
  const mb = mark ? r(mark) : null
  const hit = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5
  return {
    rail: rail ? r(rail) : null,
    mark: mb,
    btns: btns.map((el) => {
      const b = r(el)
      const pts = [[b.x + b.w / 2, b.y + b.h / 2], [b.x + 4, b.y + 4], [b.x + b.w - 4, b.y + 4], [b.x + 4, b.y + b.h - 4], [b.x + b.w - 4, b.y + b.h - 4]]
      const clear = pts.every(([x, y]) => { const at = document.elementFromPoint(x, y); return !!at && (at === el || el.contains(at)) })
      const icon = el.querySelector('svg')
      return { label: el.getAttribute('aria-label'), box: b, clear, disabled: el.disabled, underMark: mb ? hit(b, mb) : false, iconOpacity: icon ? Number(getComputedStyle(icon).opacity) : null, plateOpacity: Number(getComputedStyle(el).opacity), text: el.textContent, hint: (() => { const k = el.querySelector('.explorer__stepkey'); return k && getComputedStyle(k).display !== 'none' && k.getBoundingClientRect().width > 0 ? k.textContent : null })() }
    }),
  }
})

const idx = (page) => page.evaluate(() => window.__store.getState().exploreIndex)

async function chainChecks(page, size, tag) {
  let s = await scrubber(page)
  check(!!s && s.btns.length === 4, `${tag}: four scrubber buttons (${s?.btns.length})`)
  if (!s) return
  for (const b of s.btns) {
    check(b.box.w >= 44 && b.box.h >= 44, `${tag}: ${b.label} is ${Math.round(b.box.w)}x${Math.round(b.box.h)} (44 at least)`)
    check(b.clear, `${tag}: ${b.label} nothing covers it`)
    check(!b.underMark, `${tag}: ${b.label} clear of the thumb at the head`)
    if (b.disabled) check(b.plateOpacity === 1, `${tag}: ${b.label} disabled keeps its plate (${b.plateOpacity})`)
    if (!size.touch) check(!!b.hint, `${tag}: ${b.label} prints its key (${b.hint})`)
    else check(!b.hint, `${tag}: ${b.label} no key printed for a finger (${b.hint})`)
  }
  check((s.rail?.w ?? 0) >= 60, `${tag}: the rail is ${Math.round(s.rail?.w ?? 0)}px wide`)
  const by = (label) => s.btns.find((b) => b.label === label)
  // Spawn, forward one, head, back one: each a real press.
  await press(page, size, by('Go to spawn').box)
  check((await idx(page)) === 0, `${tag}: spawn goes to the first action (${await idx(page)})`)
  s = await scrubber(page)
  for (const b of s.btns) {
    check(b.clear && !b.underMark, `${tag}: at the spawn ${b.label} clear`)
  }
  await press(page, size, s.btns.find((b) => b.label === 'Forward one action').box)
  check((await idx(page)) === 1, `${tag}: forward one goes to the second (${await idx(page)})`)
  await press(page, size, s.btns.find((b) => b.label === 'Go to head').box)
  check((await idx(page)) === null, `${tag}: head goes back to the latest (${await idx(page)})`)
  s = await scrubber(page)
  await press(page, size, s.btns.find((b) => b.label === 'Back one action').box)
  check((await idx(page)) === PAD - 2, `${tag}: back one goes one under the head (${await idx(page)})`)
  // Back to the head for whatever comes next.
  await page.evaluate(() => window.__store.getState().explore(null))
  await settle(page)
}

const OPENERS = [
  { name: 'chain', chip: '.explorer__toggle--compact', panel: '.explorer__chiprow ~ .explorer__body' },
  { name: 'people', chip: '.statchip--presence', panel: '.presence--drop' },
  { name: 'notices', chip: '.hudnotices__more', panel: '.hudnotices__rest' },
  { name: 'scrub', chip: '.linescrub__chip:not(:disabled)', panel: '.linescrub .explorer__body' },
  { name: 'bits', chip: '.bits__toggle', panel: '.bits__grid' },
]

for (const size of SIZES) {
  const { ctx, page } = await open(size)
  for (const mode of ['main', 'view']) {
    if (mode === 'view') { await page.keyboard.press('v'); await settle(page, 1200); await dismissCard(page) }
    // Who is here as a chip: the search running (its count reads …), as on a phone the moment the page opens.
    await page.evaluate(async () => { try { const m = await import('/src/store/usePresence.ts'); m.usePresence.setState({ loading: true }) } catch {} })
    await settle(page, 300)
    const tag = `${size.name} ${mode.toUpperCase()}`
    const rest = await chips(page)
    console.log(`${tag}: chips at rest: ${rest.filter((c) => c.seen).map((c) => c.key).join(' | ')}`)
    for (const o of OPENERS) {
      const chipBox = await page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return b.width > 0 ? { x: b.left, y: b.top, w: b.width, h: b.height } : null }, o.chip)
      if (!chipBox) { console.log(`--   ${tag}: no ${o.name} chip here`); continue }
      if (size.shot && o.name === 'chain') await page.screenshot({ path: `${out}/${prefix}-${size.name}-${mode}-closed.png` })
      await press(page, size, chipBox)
      const p = await panelInfo(page, o.panel)
      check(!!p, `${tag} ${o.name}: the panel opened`)
      if (!p) continue
      const seen = (await chips(page)).filter((c) => c.seen)
      const nowChip = await page.evaluate((sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }, o.chip)
      const own = seen.filter((c) => Math.abs(c.box.x - nowChip.x) < 1 && Math.abs(c.box.y - nowChip.y) < 1)
      check(seen.length === own.length && own.length === 1, `${tag} ${o.name}: only its own chip shows (${seen.map((c) => c.key).join(' | ')})`)
      check(Math.abs(nowChip.x - chipBox.x) < 1 && Math.abs(nowChip.y - chipBox.y) < 1, `${tag} ${o.name}: its chip did not move`)
      const gap = p.box.y - (nowChip.y + nowChip.h)
      const overlapX = Math.min(p.box.x + p.box.w, nowChip.x + nowChip.w) - Math.max(p.box.x, nowChip.x)
      check(gap >= 0 && gap <= 8 && overlapX > 0, `${tag} ${o.name}: the panel lies under its chip (gap ${Math.round(gap)}px)`)
      check(p.box.x >= 0 && p.box.y >= 0 && p.box.x + p.box.w <= p.vw + 0.5 && p.box.y + p.box.h <= p.vh + 0.5, `${tag} ${o.name}: inside the screen (${Math.round(p.box.x)},${Math.round(p.box.y)} ${Math.round(p.box.w)}x${Math.round(p.box.h)})`)
      check(p.over.length === 0, `${tag} ${o.name}: over nothing outside the stack (${p.over.join(' | ')})`)
      if (o.name === 'chain') {
        if (size.shot) await page.screenshot({ path: `${out}/${prefix}-${size.name}-${mode}-chain.png` })
        // The panel's height at the head and in history (VIEW HERE and RETURN TO LATEST wrap there on a phone), and
        // whether it ends above the first-visit hint ("1 of 3"), where there is one.
        for (const where of ['head', 'history']) {
          await page.evaluate((w) => window.__store.getState().explore(w === 'head' ? null : 12), where)
          await settle(page, 500)
          const m = await page.evaluate((s) => {
            const b = document.querySelector(s).getBoundingClientRect()
            const hint = document.querySelector('.terrain-hint__box')
            const h = hint && hint.getBoundingClientRect().height > 0 ? hint.getBoundingClientRect().top : null
            return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), hint: h === null ? null : Math.round(h) }
          }, o.panel)
          console.log(`MEASURE ${tag} chain ${where}: panel ${m.top}-${m.bottom} (${m.h}px) hint ${m.hint}`)
          if (m.hint !== null) check(m.bottom <= m.hint, `${tag} chain ${where}: the panel ends above the hint (${m.bottom} <= ${m.hint})`)
          if (size.shot || size.name === '360x800t') await page.screenshot({ path: `${out}/${prefix}-${size.name}-${mode}-chain-${where}.png` })
        }
        await page.evaluate(() => window.__store.getState().explore(null))
        await settle(page)
        await chainChecks(page, size, `${tag} chain`)
      }
      // Closed with its own chip: every chip back where it was.
      await press(page, size, nowChip)
      await settle(page, 300)
      const back = (await chips(page)).filter((c) => c.seen)
      const restSeen = rest.filter((c) => c.seen)
      // Every chip that was there before and still is stands where it stood. (Who is here may have finished its
      // search meanwhile and gone, with nobody to show: its own life, not the panel's.)
      const kept = restSeen.filter((c) => o.name !== 'people' || !/SCANNING|IN THIS SECTOR|SEARCH STOPPED/.test(c.key))
      const same = kept.every((c) => back.some((d) => d.key === c.key && Math.abs(c.box.x - d.box.x) < 1 && Math.abs(c.box.y - d.box.y) < 1))
      check(same, `${tag} ${o.name}: closing puts every chip back in its place`)
    }
  }
  await ctx.close()
}

await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok')
process.exit(fails.length ? 1 : 0)
