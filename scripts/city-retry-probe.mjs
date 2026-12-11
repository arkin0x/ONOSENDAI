/**
 * city-retry-probe.mjs: does the Cyber City at block 500,000 show whole on every first visit to
 * its /C/ link, even when the relay answers late (owner item #46, 2026-12-10)?
 *
 * The city is one bag on relay.onosendai.tech alone: 107 pieces inline and 390 kind 33331 hidden
 * objects by reference, 497 pieces in all. This loads /C/<city>?mode=view RUNS times, each in a
 * fresh browser with a throwaway identity in LOCAL mode, and counts the city's pieces the app has
 * found (useShards discovered) until all 497 are there or WAIT_S runs out.
 *
 * Never publishes: LOCAL mode, and every EVENT the page tries to send over any socket is answered
 * here with OK false and never reaches a relay. REQ, AUTH and CLOSE pass. Visits are PACE_S apart
 * (the relay takes 30 new connections a minute from one IP).
 *
 * A late relay, made here (the probe is the test seam, nothing in the app is changed for it):
 * - DELAY_MS=10000 holds every frame relay.onosendai.tech sends for the run's first REQ that asks
 *   for the city's bag (its EVENT and its EOSE) for that long, past the app's 8 s limit, as the
 *   relay's answer came 10 s late in the tutorial-card evidence.
 * - DELAY_REFS=1 holds the answers to the run's first REQs for the city's hidden objects (kind
 *   33331 by its author) the same way.
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright RUNS=6 DELAY_MS=10000 DELAY_REFS=1 \
 *   node scripts/city-retry-probe.mjs http://localhost:53xx/ <out dir> <label>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const BASE = process.argv[2] ?? 'http://localhost:5361/'
const OUT = process.argv[3] ?? 'city-retry'
const LABEL = process.argv[4] ?? 'run'
const RUNS = Number(process.env.RUNS ?? 4)
const DELAY_MS = Number(process.env.DELAY_MS ?? 0)
const DELAY_REFS = process.env.DELAY_REFS === '1'
const PACE_S = Number(process.env.PACE_S ?? 30)
const WAIT_S = Number(process.env.WAIT_S ?? 120)
const W = Number(process.env.W ?? 1440)
const H = Number(process.env.H ?? 900)
const SHOTS = process.env.SHOTS === '1'

const CITY_COORD = '31951c69428a95a46b517ffb0de12fec1bd0b2392aec07b64573e03ded31621f'
const CITY_D = 'ab3f82f1a331f71501e78c2385140e0eb9d8ba96724eabc3fcd63746b428e2f5'
const XOR = 'd4e4c079ad8e2f84af0da56f95c161431226934398e78c7a3c244e2547f6f3d4'
const PIECES = 497
const OURS = 'relay.onosendai.tech'

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--disable-sync'],
})

async function visit(n) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, serviceWorkers: 'block', isMobile: W < 600, hasTouch: W < 600 })
  const t0 = Date.now()
  const at = () => Math.round((Date.now() - t0) / 100) / 10
  const log = { dropped: 0, cityReqs: [], refReqs: [], held: [], sockets: [] }
  let cityHeld = false
  let refsHeld = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer()
    const ours = ws.url().includes(OURS)
    log.sockets.push(`${at()}s ${ws.url().slice(6, 30)}`)
    /** Subscriptions on this socket whose answers are held back, and until when. */
    const holding = new Map()
    /** Frames held back per subscription, in the order they came. */
    const queued = new Map()
    ws.onMessage((msg) => {
      try {
        const m = JSON.parse(String(msg))
        if (Array.isArray(m) && m[0] === 'EVENT') { log.dropped++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe session, nothing is published'])); return }
        if (Array.isArray(m) && m[0] === 'REQ') {
          const text = JSON.stringify(m)
          if (text.includes(CITY_D)) {
            log.cityReqs.push(`${at()}s ${ws.url().slice(6, 30)} ${m[1]}`)
            if (ours && DELAY_MS > 0 && !cityHeld) { cityHeld = true; holding.set(m[1], Date.now() + DELAY_MS); log.held.push(`${at()}s city ${m[1]}`) }
          }
          if (text.includes('33331') && text.includes(XOR)) {
            log.refReqs.push(`${at()}s ${ws.url().slice(6, 30)} ${m[1]}`)
            if (ours && DELAY_MS > 0 && DELAY_REFS && refsHeld < 4) { refsHeld++; holding.set(m[1], Date.now() + DELAY_MS); log.held.push(`${at()}s refs ${m[1]}`) }
          }
        }
      } catch { /* not JSON: pass */ }
      server.send(msg)
    })
    server.onMessage((msg) => {
      try {
        const m = JSON.parse(String(msg))
        const until = Array.isArray(m) ? holding.get(m[1]) : undefined
        if (until !== undefined) {
          const wait = until - Date.now()
          if (m[0] === 'EOSE' || m[0] === 'CLOSED') log.held.push(`${at()}s ${m[0]} for ${m[1]} let through in ${Math.max(0, Math.round(wait / 100) / 10)}s`)
          // Held frames go out in the order they came, all at once when the hold ends (timers with
          // different waits may fire out of order: an EOSE before its EVENT would read as "no bag").
          if (wait > 0) {
            const q = queued.get(m[1]) ?? queued.set(m[1], []).get(m[1])
            q.push(msg)
            if (q.length === 1) setTimeout(() => { for (const f of q.splice(0)) { try { ws.send(f) } catch { /* page gone */ } } queued.delete(m[1]) }, wait)
            return
          }
        }
      } catch { /* pass */ }
      ws.send(msg)
    })
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  if (process.env.DEBUG) page.on('console', (m) => { if ((m.type() === 'error' || /discovery/.test(m.text())) && !/same key|damus/.test(m.text())) console.error(`page ${at()}s:`, m.text().slice(0, 300)) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(`${BASE.replace(/\/$/, '')}/C/${CITY_COORD}?mode=view`, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  // -1: the page could not be read this second (still loading, or reloaded under it).
  const count = () => page.evaluate(async (d) => {
    try {
      const s = (await import('/src/store/useShards.ts')).useShards.getState()
      return Object.values(s.discovered).filter((x) => x.lookupId === d).length
    } catch (e) { console.error('probe count: ' + String(e).slice(0, 200) + ' at ' + location.href); return -1 }
  }, CITY_D).catch((e) => { if (process.env.DEBUG) console.error(String(e).slice(0, 300)); return -1 })
  // DEBUG: every change of the scan anchor, as the page sees it.
  if (process.env.DEBUG) await page.waitForFunction(async () => { try { const m = await import('/src/store/useCyberspace.ts'); if (!window.__probeAnchors) { window.__probeAnchors = []; const t0 = performance.now(); m.useCyberspace.subscribe((s, p) => { if (s.anchor !== p.anchor) window.__probeAnchors.push([Math.round(performance.now() - t0), [s.anchor.x, s.anchor.y, s.anchor.z].map((v) => String(v).slice(-5)).join(',')]) }) } return true } catch { return false } }, null, { timeout: 60_000, polling: 100 }).catch(() => {})
  const curve = []
  let found = 0
  let wholeAt = null
  while (at() < WAIT_S) {
    await page.waitForTimeout(1_000)
    found = await count()
    if (curve.length === 0 || curve[curve.length - 1][1] !== found) curve.push([at(), found])
    if (process.env.DEBUG && Math.round(at()) % 5 === 0) console.error(`${at()}s`, found, await page.evaluate(async () => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const s = (await import('/src/store/useShards.ts')).useShards.getState(); return JSON.stringify({ a: [cs.anchor.x, cs.anchor.y, cs.anchor.z].map((v) => String(v).slice(-6)), scanning: s.scanning, total: Object.keys(s.discovered).length }) }).catch((e) => String(e).slice(0, 80)))
    if (found >= PIECES) { wholeAt = at(); break }
  }
  if (process.env.DEBUG) console.error('anchors', JSON.stringify(await page.evaluate(() => window.__probeAnchors).catch(() => null)))
  if (SHOTS) await page.screenshot({ path: `${OUT}/${LABEL}-${n}.png`, timeout: 60_000 })
  await ctx.close()
  return { run: n, found, whole: found >= PIECES, wholeAt, curve, cityReqs: log.cityReqs, refReqs: log.refReqs.length, refReqList: log.refReqs, sockets: log.sockets, held: log.held, dropped: log.dropped, errors: errors.slice(0, 3) }
}

const results = []
for (let n = 1; n <= RUNS; n++) {
  const began = Date.now()
  const r = await visit(n)
  results.push(r)
  console.error(`${LABEL} ${n}/${RUNS}: ${r.found}/${PIECES}${r.whole ? ` whole at ${r.wholeAt}s` : ' NOT WHOLE'}; city REQs ${r.cityReqs.length}, object REQs ${r.refReqs}, events blocked ${r.dropped}`)
  const rest = PACE_S * 1000 - (Date.now() - began)
  if (n < RUNS && rest > 0) await new Promise((res) => setTimeout(res, rest))
}
await browser.close()
const summary = { label: LABEL, base: BASE, delayMs: DELAY_MS, delayRefs: DELAY_REFS, runs: RUNS, whole: results.filter((r) => r.whole).length, results }
writeFileSync(`${OUT}/${LABEL}.json`, JSON.stringify(summary, null, 1))
console.log(JSON.stringify({ label: LABEL, whole: `${summary.whole}/${RUNS}`, wholeAt: results.map((r) => r.wholeAt) }))
