/**
 * swarm-pod-icon.mjs - draws the Swarm Pod's hotbar picture (src/assets/swarm-pod.png) from the pod's own model, the
 * Hex Hive launcher (src/lib/blueprint/podModel.ts).
 * Run a dev server (npm run dev), then: node scripts/swarm-pod-icon.mjs http://127.0.0.1:5173/ [out.png] [query]
 * The drawing itself is scripts/swarm-pod-icon.entry.tsx, served by the dev server; `query` passes it another view
 * (dir=x,y,z where the eye is, k= how close, size=) to try.
 */
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:5173/').replace(/\/$/, '')
const OUT = process.argv[3] ?? 'src/assets/swarm-pod.png'
const QUERY = process.argv[4] ?? ''
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })).newPage()
  page.on('pageerror', (e) => console.error('pageerror', e.message))
  // A page of its own with only the drawing on it (the app is not loaded).
  await page.route(`${BASE}/__swarm-pod-icon?*`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><script type="module" src="/scripts/swarm-pod-icon.entry.tsx"></script></body></html>' }))
  await page.goto(`${BASE}/__swarm-pod-icon?${QUERY}`)
  await page.waitForFunction(() => typeof window.__icon === 'string' || window.__err, null, { timeout: 120_000 })
  const err = await page.evaluate(() => window.__err)
  if (err) throw new Error(err)
  const url = await page.evaluate(() => window.__icon)
  writeFileSync(OUT, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  console.log(`wrote ${OUT}`)
} finally { await browser.close() }
