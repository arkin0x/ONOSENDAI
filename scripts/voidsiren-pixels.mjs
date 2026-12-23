/**
 * voidsiren-pixels.mjs: every pixel of the Voidsiren, in 120 views, is a number in range (voidsiren-pixels.entry.ts),
 * and the count is shown to work by forcing some that are not.
 * Run a dev server (npm run dev), then: node scripts/voidsiren-pixels.mjs http://127.0.0.1:5173/
 */
import { chromium } from 'playwright'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:5173/').replace(/\/$/, '')
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
let ok = true
try {
  for (const force of [0, 1]) {
    const page = await browser.newPage()
    page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 800)) })
    await page.route(`${BASE}/__voidsiren-pixels?*`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><script type="module" src="/scripts/voidsiren-pixels.entry.ts"></script></body></html>' }))
    await page.goto(`${BASE}/__voidsiren-pixels?force=${force}`, { timeout: 150000, waitUntil: 'commit' })
    await page.waitForFunction(() => window.__out, null, { timeout: 240_000 })
    const out = await page.evaluate(() => window.__out)
    const good = force ? out.bad > 0 : out.bad === 0 && out.drawn > 0
    ok &&= good
    console.log(`${good ? 'ok  ' : 'FAIL'} ${force ? 'forced in by hand, they are counted' : 'every pixel is a number in range'} ${JSON.stringify(out)}`)
    await page.close()
  }
} finally { await browser.close() }
process.exit(ok ? 0 : 1)
