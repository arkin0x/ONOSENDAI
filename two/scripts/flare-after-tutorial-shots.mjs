/**
 * flare-after-tutorial-shots.mjs: a brand-new identity's first-arrival
 * tutorial hides everyone's beacon flares; once the tutorial ends, however it
 * ends, they show at once (owner, 2026-12-12: "make sure that ending the
 * tutorial early doesn't bug out and keep them hidden"). Headless, against a
 * relay answered here: nothing reaches a real relay (every other host is
 * refused, every socket is answered in this script).
 *
 * Another local identity (a throwaway key made here) lights a flare 40
 * gibsons from the new identity's spawn while the tutorial runs: the relay
 * here hands it to the page's open flare subscription, signed, at 8 bits of
 * work (the page is told to accept 8 for the shots only). The tutorial is then
 * closed with its welcome card's ✕ (EXIT=close, the default), or ended
 * another way (EXIT=skip | finish | pause), and the chip, the marker and the
 * plume are looked for.
 *
 * Usage: start the dev server (npx vite --port 5431), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/flare-after-tutorial-shots.mjs http://localhost:5431 <out dir> [label]
 */
import { chromium } from 'playwright'
import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, matchFilter } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5431'
const OUT = process.argv[3] ?? 'flare-after-tutorial-shots'
const LABEL = process.argv[4] ?? 'close'
const EXIT = process.env.EXIT ?? 'close'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const BITS = 8
const lz = (hex) => { let n = 0; for (const c of hex) { const v = parseInt(c, 16); if (v === 0) { n += 4; continue } n += Math.clz32(v) - 28; break } return n }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
// The relay: whatever it holds that a REQ matches, then EOSE; and each flare subscription kept, so a flare lit later reaches it.
const held = []
const flareSubs = []
await ctx.routeWebSocket(/.*/, (ws) => {
  if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') {
      const [, id, ...filters] = m
      for (const f of filters) {
        for (const ev of held.filter((e) => matchFilter(f, e))) ws.send(JSON.stringify(['EVENT', id, ev]))
        if (f.kinds?.includes(13334)) flareSubs.push({ ws, id, f })
      }
      ws.send(JSON.stringify(['EOSE', id]))
    } else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
})
const page = await ctx.newPage()
page.setDefaultNavigationTimeout(300_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
// The page's own instance of an app module (the dev server may serve the app a module under a ?t= stamp).
await page.addInitScript(() => {
  window.__mod = (p) => {
    const seen = performance.getEntriesByType('resource').map((e) => e.name).find((n) => { try { return new URL(n).pathname === p } catch { return false } })
    return import(seen ?? p)
  }
})
// A busy machine can keep Playwright's screenshot waiting on a frame: the browser's own capture is the fallback.
const shot = async (path) => {
  try { await page.screenshot({ path, timeout: 90_000 }); return } catch (e) { console.log(`screenshot slow (${e.message.split('\n')[0]}), capturing directly`) }
  try {
    const cdp = await ctx.newCDPSession(page)
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path, Buffer.from(data, 'base64'))
  } catch (e) { console.log(`no shot ${path}: ${e.message.split('\n')[0]}`) }
}

// A fresh private tab: nothing stored, so the app makes a new key on this load (a first arrival).
await page.goto(`${BASE}/`)
await page.waitForSelector('canvas', { timeout: 300_000 })
let litAt = null
const state = async () => ({ flareAgeS: litAt === null ? null : Math.floor(Date.now() / 1000) - litAt, ...(await page.evaluate(async () => {
  const cs = (await window.__mod('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const fl = await window.__mod('/src/store/useFlares.ts')
  const sc = await window.__mod('/src/scene/Flares.tsx')
  const tut = (await window.__mod('/src/store/useTutorial.ts')).useTutorial.getState()
  const mu = (await window.__mod('/src/store/useMutes.ts')).useMutes.getState()
  const live = fl.useFlares.getState().live
  return {
    tutorial: tut.active,
    me: cs.identity.pubkey.slice(0, 8),
    flaresLive: live.length,
    mutedLighter: live.some((f) => mu.muted.pubkeys.has(f.pubkey)),
    plumes: tut.active ? 0 : sc.plumesFrom(fl.shownNow(), cs.anchor, cs.anchorPlane).length,
    chip: !!document.querySelector('.statchip--flare'),
    marker: !!document.querySelector('.target--flare'),
    walking: cs.walking,
  }
})) })
for (let i = 0; i < 120 && !(await state()).tutorial; i++) await page.waitForTimeout(500)
await page.evaluate(async (bits) => { (await window.__mod('/src/store/useFlares.ts')).setFlareBitsForTest(bits) }, BITS)

// Another identity lights a flare 40 gibsons from here, while the tutorial runs.
const sk = generateSecretKey()
const t = await page.evaluate(async () => {
  const cs = (await window.__mod('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const fe = await window.__mod('/src/lib/flare/flareEvent.ts')
  const a = cs.anchor
  return fe.flareTemplate({ at: { x: a.x, y: a.y, z: a.z + 40n }, plane: cs.anchorPlane, block: 42, chainId: 'c'.repeat(64), createdAt: Math.floor(Date.now() / 1000) - 5 })
})
let flare
for (let n = 0; ; n++) {
  const e = { ...t, pubkey: getPublicKey(sk), tags: [...t.tags, ['nonce', String(n), String(BITS)]] }
  if (lz(getEventHash(e)) >= BITS) { flare = finalizeEvent({ kind: e.kind, created_at: e.created_at, content: e.content, tags: e.tags }, sk); break }
}
held.push(flare)
litAt = flare.created_at
for (const s of flareSubs) if (matchFilter(s.f, flare)) s.ws.send(JSON.stringify(['EVENT', s.id, flare]))
console.log(`flare lit to ${flareSubs.length} open subscription(s)`)
await page.waitForTimeout(3000)
console.log('tutorial running, flare lit:', JSON.stringify(await state()))
await shot(`${OUT}/${LABEL}-1-tutorial-running.png`)

// The tutorial ends.
if (EXIT === 'close') {
  const x = page.getByRole('button', { name: 'Close the tutorial' }).first()
  const clicked = await x.click({ timeout: 120_000, force: true }).then(() => true, () => false)
  if (!clicked) await page.evaluate(() => { void window.__mod('/src/tutorial/decline.ts').then((m) => m.closeTutorialCard()) })
  console.log(`closed with ${clicked ? 'the card\'s ✕' : 'closeTutorialCard'}`)
} else {
  await page.evaluate((how) => {
    void window.__mod('/src/store/useTutorial.ts').then((m) => {
      const t = m.useTutorial.getState()
      if (how === 'pause') t.pause(); else t.end(how === 'finish' ? 'finished' : 'skipped')
    })
  }, EXIT)
}
for (const ms of [1000, 4000]) {
  await page.waitForTimeout(ms)
  console.log(`+${ms} ms after it ended:`, JSON.stringify(await state()))
}
await shot(`${OUT}/${LABEL}-2-after-end.png`)
await browser.close()
