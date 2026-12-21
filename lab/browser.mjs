// Where one layout measurement's time goes, with the app's own stylesheet.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const CSS = readFileSync('src/styles.css', 'utf8'), CH = readFileSync('src/hud/ui/chamfer.css', 'utf8')
const body = '<div class="app"><div class="terraindock terraindock--view">' + Array.from({ length: 40 }, (_, i) => `<button class="terrain-slot chip">B${i}<span class="terrain-key">${i}</span></button>`).join('') + '</div></div>'
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CH}\n${CSS}</style></head><body>${body}</body></html>`
const read = () => [...document.querySelectorAll('*')].map((e) => e.getBoundingClientRect().left).length
const N = 25, T = {}
const t = async (k, f) => { const a = performance.now(); const r = await f(); (T[k] ??= []).push(performance.now() - a); return r }
for (let i = 0; i < 5; i++) { const b = await t('launch', () => chromium.launch()); await t('browser close', () => b.close()) }
const b = await chromium.launch()
for (let i = 0; i < N; i++) {
  const c = await t('newContext', () => b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }))
  const p = await t('newPage', () => c.newPage())
  await t('route', () => p.route('**/*', (r) => r.abort()))
  await t('setContent', () => p.setContent(html))
  await t('read', () => p.evaluate(read))
  await t('close', () => c.close())
}
{ const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const p = await c.newPage(); await p.route('**/*', (r) => r.abort())
  for (let i = 0; i < N; i++) { await t('kept page: viewport', () => p.setViewportSize({ width: 390 + i, height: 844 })); await t('kept page: setContent', () => p.setContent(html)); await t('kept page: read', () => p.evaluate(read)) }
  for (let i = 0; i < N; i++) { await t('kept sheet: viewport', () => p.setViewportSize({ width: 390 + i, height: 844 })); await t('kept sheet: body', () => p.evaluate((h) => { document.body.innerHTML = h }, body)); await t('kept sheet: read', () => p.evaluate(read)) }
  await c.close() }
await b.close()
for (const [k, v] of Object.entries(T)) { v.sort((x, y) => x - y); console.log(k.padEnd(24), 'median', v[v.length >> 1].toFixed(1), 'max', v.at(-1).toFixed(1)) }
