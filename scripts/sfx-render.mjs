/**
 * sfx-render.mjs - renders the synthesised Mossweave and gravity well sounds (src/lib/sfxMoss.ts, src/lib/sfxWell.ts) to
 * WAV files to listen to:
 *
 *   node scripts/sfx-render.mjs <out folder> [--gain 6]
 *
 * It needs no dev server: it bundles scripts/sfx-render.entry.ts with esbuild and opens it in headless Chromium, as
 * scripts/material-pictures.mjs does. Each sound has a little chance in it, so two runs are not sample for sample
 * alike. The game plays them quietly; the files are made `gain` times louder (default 6), and the peak each has in
 * the game is printed.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Run by the pictures' workflow (bin/onosendai-shots), it is handed the dev server's address first: the folder is next.
const ARGS = process.argv.slice(2).filter((a) => !/^https?:\/\//.test(a))
const OUT = resolve(ARGS[0] ?? 'sfx-render')
const g = ARGS.indexOf('--gain'), GAIN = g < 0 ? 6 : Number(ARGS[g + 1])
mkdirSync(OUT, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'sfx-render-'))
await build({ entryPoints: [join(ROOT, 'scripts/sfx-render.entry.ts')], bundle: true, format: 'iife', outfile: join(dir, 'page.js'), logLevel: 'error' })
writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><script src="page.js"></script>')
const browser = await chromium.launch()
const page = await browser.newPage()
page.on('pageerror', (e) => { console.error(`page error: ${e.message}`); process.exitCode = 1 })
await page.goto(pathToFileURL(join(dir, 'index.html')).href)
for (const name of await page.evaluate(() => window.sfxRender.names)) {
  const r = JSON.parse(await page.evaluate(([n, gain]) => window.sfxRender.render(n, gain), [name, GAIN]))
  const file = join(OUT, `${name}.wav`)
  writeFileSync(file, Buffer.from(r.wav, 'base64'))
  console.log(`${file}  peak in the game ${r.peak.toFixed(3)}`)
}
await browser.close()
