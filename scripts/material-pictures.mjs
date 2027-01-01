/**
 * material-pictures.mjs - draws every crafted material's pictures from the piece itself (src/lib/materials/craft/):
 *
 *   node scripts/material-pictures.mjs [--out <folder>] [--write] [--unit 96] [--side 128] [--eye x,y,z] [--fill 0.85] [--look sky,key,ground] [--thin 0.25] [--dist 2.2] [--expose 1] [--ground r,g,b] [--turn 65] [--close 1.15] [--rim 8] [--hairfill 0.92] [--behind x,y,z] [--view 96] [--viewquality 0.62] [--quality 0.8]
 *
 * It needs no dev server: it bundles scripts/material-pictures.entry.ts with esbuild and opens it in headless Chromium.
 *   --out <folder>  also saves each picture there as a PNG (<id>-<name>-iso.png, <id>-<name>-picture.png) to look at.
 *   --write         writes src/lib/materials/pieceIso.gen.ts (the blueprint drawing's pieces) and
 *                   src/lib/materials/piecePictures.gen.ts (the hotbar's, the bag's and the cards') and
 *                   src/lib/materials/piecePrize.gen.ts (the prize's views on a material's blueprint; fetched only when one is drawn),
 *                   always all three together, each stamped with the same look; then MATERIAL_LOOK (materialGifts.ts)
 *                   takes that look and a later date, so the cards players already hold are drawn again.
 * Without --write nothing in src/ changes. The list of materials and every framing come from the code, so a new or
 * reshaped piece needs only this run again. It prints what each file adds to the download.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1] }
const OUT = arg('out'), WRITE = process.argv.includes('--write')
// skiff=full: a headless browser may otherwise be given the simple look, with no sky in the metal (lib/ships/skiff/quality.ts).
const query = new URLSearchParams({ skiff: 'full' })
for (const k of ['unit', 'side', 'eye', 'fill', 'quality', 'look', 'thin', 'dist', 'expose', 'ground', 'turn', 'close', 'hairfill', 'rim', 'behind', 'view', 'viewquality']) if (arg(k)) query.set(k, arg(k))

const dir = mkdtempSync(join(tmpdir(), 'material-pictures-'))
await build({
  entryPoints: [join(ROOT, 'scripts/material-pictures.entry.ts')], bundle: true, format: 'iife', outfile: join(dir, 'page.js'), logLevel: 'error',
  define: { 'import.meta.env': '{}' }, loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl', '.woff2': 'dataurl', '.json': 'json' },
})
writeFileSync(join(dir, 'page.html'), '<!doctype html><meta charset="utf-8"><body><script src="page.js"></script>')

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
let pictures, meta
try {
  const page = await (await browser.newContext({ viewport: { width: 700, height: 700 }, deviceScaleFactor: 1 })).newPage()
  page.on('pageerror', (e) => console.error('pageerror', e.message))
  page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text().slice(0, 300)) })
  await page.goto(`${pathToFileURL(join(dir, 'page.html'))}?${query}`)
  await page.waitForFunction(() => window.__pictures || window.__err, null, { timeout: 420_000 })
  const err = await page.evaluate(() => window.__err)
  if (err) throw new Error(err)
  pictures = await page.evaluate(() => window.__pictures); meta = await page.evaluate(() => window.__meta)
  if (OUT) {
    // PNGs to look at, made in the page from the same pictures.
    mkdirSync(OUT, { recursive: true })
    for (const p of pictures) for (const which of ['iso', 'picture', 'z', 'y', 'x', 'prizeiso']) {
      const png = await page.evaluate(async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png') }, p[which] ?? p.views[which === 'prizeiso' ? 'iso' : which] ?? p.iso)
      writeFileSync(join(OUT, `${p.id}-${p.name.toLowerCase()}-${which}.png`), Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'))
    }
  }
} finally { await browser.close() }

if (!pictures.length) throw new Error('no crafted material was found: is lib/materials/released.ts off?')
// One look for all three files (lib/materials/__tests__/pictureSources.test.ts): the same hash of all three tables in
// each, so a file left behind from an earlier run, or edited by hand, is told at once.
const views = (p) => Object.fromEntries(['iso', 'z', 'y', 'x'].filter((v) => p.views[v]).map((v) => [v, p.views[v]]))
const look = createHash('sha256').update(JSON.stringify([
  Object.fromEntries(pictures.map((p) => [p.id, p.iso])), Object.fromEntries(pictures.map((p) => [p.id, p.picture])), Object.fromEntries(pictures.map((p) => [p.id, views(p)])),
])).digest('hex').slice(0, 16)
const stamp = (name) => `/** The look of all three made-by-script tables (scripts/material-pictures.mjs): the same in each. */\nexport const ${name} = '${look}'\n`
const table = (name, key, lookName) => `// Made by scripts/material-pictures.mjs from the pieces themselves: do not edit by hand.\nexport const ${name}: Readonly<Record<number, string>> = {\n${pictures.map((p) => `  // ${p.name}\n  ${p.id}: '${p[key]}',\n`).join('')}}\n${stamp(lookName)}`
const prize = `// Made by scripts/material-pictures.mjs from the pieces themselves: do not edit by hand.\nexport const PIECE_PRIZE: Readonly<Record<number, Readonly<Record<'iso' | 'x' | 'y' | 'z', string>>>> = {\n${pictures.map((p) => `  // ${p.name}\n  ${p.id}: {\n${['iso', 'z', 'y', 'x'].filter((v) => p.views[v]).map((v) => `    ${v}: '${p.views[v]}',\n`).join('')}  },\n`).join('')}}\n${stamp('PRIZE_LOOK')}`
const files = { 'src/lib/materials/pieceIso.gen.ts': table('PIECE_ISO', 'iso', 'ISO_LOOK'), 'src/lib/materials/piecePictures.gen.ts': table('PIECE_PICTURES', 'picture', 'PICTURES_LOOK'), 'src/lib/materials/piecePrize.gen.ts': prize }
console.log(`look ${look}: set MATERIAL_LOOK in src/lib/materials/materialGifts.ts to it, with a later date, so cards already granted are drawn again`)
console.log(JSON.stringify(meta))
for (const p of pictures) console.log(`${p.id} ${p.name}: ${p.triangles} triangles, iso ${p.iso.length} chars, picture ${p.picture.length} chars, views ${['iso', 'z', 'y', 'x'].map((v) => p.views[v].length).join(' ')} chars`)
console.log(`all three files: ${(Object.values(files).reduce((s, t) => s + t.length, 0) / 1024).toFixed(1)} KB`)
for (const [file, text] of Object.entries(files)) {
  console.log(`${file}: ${(text.length / 1024).toFixed(1)} KB${WRITE ? ' (written)' : ''}`)
  if (WRITE) writeFileSync(join(ROOT, file), text)
}
