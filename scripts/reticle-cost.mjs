/**
 * reticle-cost.mjs: what drawing MAIN's reticle costs a frame (review of #1239: the backdrop-filter threshold, owner 2026-12-11
 * "boost contrast regardless of the underlying color"): no reticle, the old difference blend with a mask, the new
 * backdrop-filter, over a WebGL canvas cleared to a new colour every frame, at 1440x900 2x, read from a Chromium trace.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/reticle-cost.mjs BEFORE.css AFTER.css public/cursor
 */
// Frame cost of the reticle: none, the old difference blend with a mask, the new backdrop-filter threshold.
// A WebGL canvas cleared to a changing colour every frame behind it (so the reticle's backdrop changes each frame),
// 1440x900 at 2x. Reads a Chromium trace: viz's DrawAndSwap durations, and the page's rAF gaps.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const [BEFORE, AFTER, ART_DIR] = process.argv.slice(2)
const page = (css, reticle, cls = '') => `<!doctype html><html class="${cls}"><head><style>` + css + '\nbody{background:#000}</style></head>'
  + '<body><div class="app"><div class="scene-view" style="position:relative;width:100%;height:100%;overflow:hidden">'
  + '<canvas data-scene="main" style="display:block;width:100%;height:100%"></canvas></div>'
  + (reticle ? '<span class="terrain-crosshair" aria-hidden="true"></span><span class="terrain-crosshair-ring" aria-hidden="true"></span>' : '')
  + '<div class="terrainview"></div></div><script>'
  + 'var c=document.querySelector("canvas");c.width=c.clientWidth*devicePixelRatio;c.height=c.clientHeight*devicePixelRatio;var gl=c.getContext("webgl");'
  + 'window.gaps=[];var last=0;function f(t){var k=(t/1000)%1;gl.clearColor(k,0.5,1-k,1);gl.clear(gl.COLOR_BUFFER_BIT);if(last)gaps.push(t-last);last=t;requestAnimationFrame(f)};requestAnimationFrame(f)'
  + '</script></body></html>'
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const out = {}
for (const [name, css, reticle] of [['none', readFileSync(AFTER, 'utf8'), false], ['before-blend', readFileSync(BEFORE, 'utf8'), true], ['after-backdrop', readFileSync(AFTER, 'utf8'), true], ['none-again', readFileSync(AFTER, 'utf8'), false]]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const tab = await ctx.newPage()
  const html = page(css, reticle, name === 'after-backdrop' ? 'reticle-threshold' : '')
  await tab.route('**/*', (r) => { const u = r.request().url(); const m = /\/cursor\/(triangle-\d+\.png)$/.exec(u); if (m) return r.fulfill({ contentType: 'image/png', body: readFileSync(`${ART_DIR}/${m[1]}`) }); return u === 'http://cost.test/' ? r.fulfill({ contentType: 'text/html', body: html }) : r.abort() })
  await tab.goto('http://cost.test/')
  await tab.waitForTimeout(1500)
  await browser.startTracing(tab, { categories: ['viz', 'cc', 'gpu', 'benchmark', 'disabled-by-default-devtools.timeline.frame'] })
  await tab.evaluate(() => { window.gaps = [] })
  await tab.waitForTimeout(4000)
  const gaps = await tab.evaluate(() => window.gaps)
  const trace = JSON.parse((await browser.stopTracing()).toString())
  const ev = trace.traceEvents ?? trace
  const draws = ev.filter((e) => e.name === 'Display::DrawAndSwap' && e.ph === 'X').map((e) => e.dur / 1000)
  const drawRP = ev.filter((e) => (e.name === 'DirectRenderer::DrawFrame' || e.name === 'SkiaRenderer::DrawRenderPass' || e.name === 'DirectRenderer::DrawRenderPass') && e.ph === 'X').map((e) => e.dur / 1000)
  const st = (xs) => { const s = [...xs].sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN; return { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / (s.length || 1)).toFixed(3), median: +(q(0.5) ?? 0).toFixed(3), p90: +(q(0.9) ?? 0).toFixed(3) } }
  out[name] = { rafGapMs: st(gaps), drawAndSwapMs: st(draws), drawRenderPassMs: st(drawRP) }
  await ctx.close()
}
await browser.close()
console.log(JSON.stringify(out, null, 1))
