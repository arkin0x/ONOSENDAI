/**
 * reticle-contrast-shots.mjs: MAIN's reticle over the colours of the world's blocks, before and after a change to how it
 * is drawn (owner, 2026-12-11: "many colors of blocks, for instance driftsilt, that turns the reticle a gray color that
 * is hard to distinguish from the driftsilt. I wouldn't mind applying a light algo to boost contrast regardless of the
 * underlying color").
 *
 * A page laid out as the app is (the scene's WebGL canvas, the reticle beside MAIN's box, as
 * src/terrain/__tests__/reticleTriangle.test.ts lays it), with the app's style sheet as it was (BEFORE) and as it is
 * (AFTER), the canvas cleared to each colour in turn (the blocks' own colours, src/lib/terrain/blocks.ts, their face and
 * their lit edge, and plain greys), at 1440x900, 1x and 2x. Each crop is 48 px round the middle, drawn 6 times its CSS
 * size pixel for pixel, laid in a grid: a row per colour, the columns BEFORE 1x, AFTER 1x, BEFORE 2x, AFTER 2x.
 * BROWSER=webkit runs it in WebKit (Safari's engine) instead.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/reticle-contrast-shots.mjs BEFORE.css AFTER.css OUT_DIR
 */
import { chromium, webkit } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [BEFORE, AFTER, OUT] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const ENGINE = process.env.BROWSER === 'webkit' ? webkit : chromium
const ART = (name) => readFileSync(new URL(`../public/cursor/${name}`, import.meta.url))

const COLOURS = [
  ['dark space', '#000000'],
  ['night blue', '#0b1020'],
  ['Driftsilt', '#946100'],
  ['Driftsilt lit', '#cc8f00'],
  ['Driftsilt shaded', '#6e5a3a'],
  ['mid grey', '#808080'],
  ['Gridstone', '#555e60'],
  ['Gridstone lit', '#80898c'],
  ['Frostshale', '#c8f5ff'],
  ['Genesis shard', '#fff4d6'],
  ['white', '#ffffff'],
  ['Mossveil', '#00ba67'],
  ['Prismite', '#a24bff'],
  ['Tidewater', '#1d5fd6'],
  ['Magmaflow', '#ff5a00'],
  ['Rustband', '#943300'],
]
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

const page = (css, cls = '') => `<!doctype html><html class="${cls}"><head>` + '<meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${css}\nbody{background:#000}</style></head>`
  + '<body><div class="app"><div class="scene-view" style="position:relative;width:100%;height:100%;overflow:hidden">'
  + '<canvas data-scene="main" style="display:block;width:100%;height:100%"></canvas></div>'
  + '<span class="terrain-crosshair" aria-hidden="true"></span><span class="terrain-crosshair-ring" aria-hidden="true"></span>'
  + '<div class="terrainview"></div></div><script>'
  + 'window.paint=function(r,g,b){var c=document.querySelector("canvas");c.width=c.clientWidth*devicePixelRatio;c.height=c.clientHeight*devicePixelRatio;'
  + 'var gl=c.getContext("webgl",{preserveDrawingBuffer:true});gl.clearColor(r,g,b,1);gl.clear(gl.COLOR_BUFFER_BIT)};paint(0,0,0)'
  + '</script></body></html>'

const HALF = 24
const ZOOM = 6
const browser = await ENGINE.launch(ENGINE === chromium ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {})
const crops = {}
for (const [side, file] of [['before', BEFORE], ['after', AFTER]]) {
  // AFTER as Blink draws it (lib/reticleEngine.ts sets the class there); WebKit keeps the blend, as BEFORE.
  const html = page(readFileSync(file, 'utf8'), side === 'after' ? 'reticle-threshold' : '')
  for (const scale of [1, 2]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale })
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => {
      const url = r.request().url()
      const name = /\/cursor\/(triangle-\d+\.png)$/.exec(url)?.[1]
      if (name) return r.fulfill({ contentType: 'image/png', body: ART(name) })
      return url === 'http://reticle.test/' ? r.fulfill({ contentType: 'text/html', body: html }) : r.abort()
    })
    await tab.goto('http://reticle.test/', { waitUntil: 'load' })
    await tab.waitForTimeout(300)
    for (const [name, hex] of COLOURS) {
      await tab.evaluate(([r, g, b]) => window.paint(r, g, b), rgb(hex))
      await tab.waitForTimeout(80)
      const shot = await tab.screenshot({ clip: { x: 720 - HALF, y: 450 - HALF, width: 2 * HALF, height: 2 * HALF } })
      crops[`${side}|${scale}|${name}`] = shot.toString('base64')
      if (name === 'Driftsilt' && scale === 2) writeFileSync(`${OUT}/full-1440x900@2x-driftsilt-${side}.png`, await tab.screenshot())
    }
    await ctx.close()
  }
}

// The grid, drawn in a page of its own.
const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } })
const tab = await ctx.newPage()
const grid = await tab.evaluate(async ({ crops, colours, half, zoom }) => {
  const cell = 2 * half * zoom
  const label = 170
  const head = 28
  const cols = [['before', 1], ['after', 1], ['before', 2], ['after', 2]]
  const c = document.createElement('canvas')
  c.width = label + cols.length * (cell + 6)
  c.height = head + colours.length * (cell + 6)
  const g = c.getContext('2d')
  g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingEnabled = false
  g.fillStyle = '#ddd'; g.font = '16px monospace'
  cols.forEach(([side, scale], i) => g.fillText(`${side.toUpperCase()} ${scale}x`, label + i * (cell + 6) + 8, 20))
  for (let r = 0; r < colours.length; r++) {
    const [name, hex] = colours[r]
    const y = head + r * (cell + 6)
    g.fillStyle = '#ddd'; g.fillText(name, 8, y + cell / 2); g.fillText(hex, 8, y + cell / 2 + 20)
    for (let i = 0; i < cols.length; i++) {
      const [side, scale] = cols[i]
      const img = new Image(); img.src = `data:image/png;base64,${crops[`${side}|${scale}|${name}`]}`; await img.decode()
      g.drawImage(img, label + i * (cell + 6), y, cell, cell)
    }
  }
  return c.toDataURL('image/png').split(',')[1]
}, { crops, colours: COLOURS, half: HALF, zoom: ZOOM })
writeFileSync(`${OUT}/grid-before-after-1440x900-1x-2x${ENGINE === webkit ? '-webkit' : ''}.png`, Buffer.from(grid, 'base64'))
await browser.close()
console.log(`written to ${OUT}`)
