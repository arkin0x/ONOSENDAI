/**
 * voidsiren-cost.mjs: what the Voidsiren's drawing costs (scripts/voidsiren-cost.entry.ts), at
 * 390x844 and twice as sharp. A machine with no graphics chip draws it in software: compare its rows with each other,
 * never with a phone.
 *
 * Usage: start the dev server, then node scripts/voidsiren-cost.mjs [http://localhost:5391/] [out dir]; ROUNDS=9.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/$/, ''), OUT = process.argv[3] ?? '/tmp/voidsiren-cost'
mkdirSync(OUT, { recursive: true })
const PREAMBLE = '<script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script>'
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.on('pageerror', (e) => console.error('page error', e.message))
  await page.route(`${BASE}/__cost?*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>${PREAMBLE}<script type="module" src="/scripts/voidsiren-cost.entry.ts"></script></body></html>` }))
  await page.goto(`${BASE}/__cost?rounds=${process.env.ROUNDS ?? 9}`, { waitUntil: 'commit', timeout: 120_000 })
  await page.waitForFunction(() => window.__out, null, { timeout: 900_000, polling: 1000 })
  const out = await page.evaluate(() => window.__out)
  for (const k in out) console.log(`${String(out[k]).padStart(8)}  ${k}`)
  const side = await page.evaluate(() => window.__side)
  if (side) writeFileSync(`${OUT}/voidsiren-cost.png`, Buffer.from(side.slice(side.indexOf(',') + 1), 'base64'))
  if (out.error) process.exitCode = 1
} finally { await browser.close() }
