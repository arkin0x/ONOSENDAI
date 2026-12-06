/**
 * hop-plane-probe.mjs: HOP HERE across planes in a real browser (owner, 2026-12-06: "how would we ever switch planes if
 * we cant hop between them?"). For a phone (412x915, touch) and a desktop (1280x800, mouse): VIEW, the view turned to
 * the other plane, HOP HERE held, the bar filling, and the commit a full bar sends, which is MOCKED here: it records
 * the plane the hop would land in and moves nothing. Two cases each: the cursor one step off the avatar, and the
 * cursor on the avatar (a plane switch).
 *
 * Nothing leaves the machine: every request not on localhost is aborted, every socket is answered here with EOSE
 * and never connected anywhere, and an EVENT a page tries to send fails the probe.
 *
 * Usage: a dev server (`npx vite --port 5297`), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/hop-plane-probe.mjs http://127.0.0.1:5297 <out dir>
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [base, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
let eventsTried = 0

async function run(form) {
  const phone = form === 'phone'
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1):5297/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') { eventsTried++; ws.send(JSON.stringify(['OK', m[1]?.id, false, 'probe: no events'])) }
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  await page.addInitScript(([pk, ns]) => {
    try {
      localStorage.setItem('onosendai:live', '0')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [pk, nip19.nsecEncode(sk)])
  await page.goto(base)
  await page.waitForFunction(() => !!window.__store, null, { timeout: 90_000 })
  await sleep(4000)
  // The commit, mocked: what a full bar sends is recorded, nothing is proved, signed or published.
  await page.evaluate(async () => {
    const cs = await import('/src/store/useCyberspace.ts')
    const offer = await import('/src/store/useOffer.ts')
    window.__commits = []
    window.__store.setState({
      commit: async () => {
        const s = window.__store.getState()
        window.__commits.push({ hopPlane: cs.hopPlane(s), anchorPlane: s.anchorPlane, headPlane: s.headPlane, cursorKey: offer.nextAction()?.cursorKey ?? null, onAvatar: cs.samePosition(s.cursor, s.position) })
      },
    })
  })

  for (const variant of ['moved', 'on-avatar']) {
    const tag = `${form}-${variant}`
    // MAIN, then VIEW: the bottom row's VIEW by touch, V with a keyboard.
    await page.evaluate(() => { const s = window.__store.getState(); s.clearFocus(); window.__store.setState({ cursor: { ...s.position }, plane: s.headPlane, anchorPlane: s.headPlane }) })
    await sleep(300)
    if (phone) await page.locator('.terraindock__btn--view').first().tap()
    else await page.keyboard.press('v')
    await page.waitForFunction(() => window.__store.getState().viewing(), null, { timeout: 10_000 })
    if (variant === 'moved') await page.evaluate(() => { const s = window.__store.getState(); window.__store.setState({ cursor: { ...s.position, x: s.position.x + 1n } }) })
    await sleep(300)
    // The view turned to the other plane: P with a keyboard, the store's own switch by touch (the compass menu's).
    const head = await page.evaluate(() => window.__store.getState().headPlane)
    if (phone) await page.evaluate(() => window.__store.getState().togglePlane())
    else await page.keyboard.press('p')
    await sleep(500)
    const turned = await page.evaluate(() => window.__store.getState().anchorPlane)
    const hop = page.locator('.touchops__hop').first()
    await hop.waitFor({ timeout: 10_000 })
    const before = await hop.evaluate((b) => ({ dim: b.classList.contains('is-dim'), armed: b.classList.contains('is-armed'), title: b.getAttribute('title') }))
    const box = await hop.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    if (phone) await hop.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y, bubbles: true })
    else { await page.mouse.move(x, y); await page.mouse.down() }
    await sleep(900)
    const mid = await page.evaluate(() => {
      const p = document.querySelector('.hophold')
      return { panel: !!p, refused: !!document.querySelector('.hophold--refused'), fill: !!document.querySelector('.hophold__fill'), text: p?.textContent ?? '' }
    })
    await page.screenshot({ path: path.join(out, `${tag}-holding.png`) })
    await sleep(1500)
    const after = await page.evaluate(() => ({ commits: window.__commits.splice(0), panel: document.querySelector('.hophold')?.textContent ?? '' }))
    if (phone) await hop.dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true })
    else await page.mouse.up()
    await page.screenshot({ path: path.join(out, `${tag}-after.png`) })
    const ok = turned !== head && !before.dim && before.armed && mid.panel && !mid.refused && mid.fill
      && after.commits.length === 1 && after.commits[0].hopPlane === turned && after.commits[0].cursorKey?.endsWith(`:${turned}`)
    results.push({ tag, ok, head, turned, before, mid, after })
  }
  // The paid bar (HOSAKA's) for a cross-plane hop: INTO <plane> on the title's row, the same height held and done.
  {
    const tag = `${form}-paid-panel`
    await page.evaluate(async () => {
      const s = window.__store.getState(); s.clearFocus()
      window.__store.setState({ cursor: { ...s.position }, plane: s.headPlane, anchorPlane: s.headPlane })
    })
    if (phone) await page.locator('.terraindock__btn--view').first().tap()
    else await page.keyboard.press('v')
    await page.waitForFunction(() => window.__store.getState().viewing(), null, { timeout: 10_000 })
    await page.evaluate(async () => {
      const s = window.__store.getState()
      window.__store.setState({ cursor: { ...s.position, x: s.position.x + 1n } })
      window.__store.getState().togglePlane()
      const hold = await import('/src/store/hopHold.ts')
      hold.useHopHold.setState({ phase: 'holding', route: 'paid', refusal: null, startedAt: Date.now(), cursorKey: 'probe', message: null, via: 'pointer' })
    })
    await sleep(400)
    // Less SHIFT+ENTER's line, which a keyboard's hold shows until the bar is full (as before this change).
    const held = await page.evaluate(() => { const p = document.querySelector('.hophold'); const e = document.querySelector('.hophold__enter'); return { h: (p?.getBoundingClientRect().height ?? 0) - (e ? e.getBoundingClientRect().height + 6 : 0), into: document.querySelector('.hophold__into')?.textContent ?? '', title: document.querySelector('.hophold__title')?.getBoundingClientRect().height ?? 0 } })
    await page.screenshot({ path: path.join(out, `${tag}-holding.png`) })
    await page.evaluate(async () => { const hold = await import('/src/store/hopHold.ts'); hold.useHopHold.setState({ phase: 'done' }) })
    await sleep(300)
    const done = await page.evaluate(() => { const p = document.querySelector('.hophold'); return { h: p?.getBoundingClientRect().height ?? 0, into: document.querySelector('.hophold__into')?.textContent ?? '' } })
    await page.evaluate(async () => { const hold = await import('/src/store/hopHold.ts'); hold.resetHopHold() })
    results.push({ tag, ok: /^INTO (DATASPACE|IDEASPACE)$/.test(held.into) && held.into === done.into && Math.abs(held.h - done.h) < 0.5 && held.title < 20, held, done })
  }
  results.push({ tag: `${form}-errors`, ok: errors.length === 0, errors: errors.slice(0, 5) })
  await browser.close()
}

await run('phone')
await run('desktop')
results.push({ tag: 'no-events', ok: eventsTried === 0, eventsTried })
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
for (const r of results) console.log(r.ok ? 'PASS' : 'FAIL', r.tag, JSON.stringify({ ...r, tag: undefined, ok: undefined }).slice(0, 600))
process.exit(results.every((r) => r.ok) ? 0 : 1)
