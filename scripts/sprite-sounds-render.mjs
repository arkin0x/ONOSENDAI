/**
 * sprite-sounds-render.mjs - renders each sprite kind's sound (src/lib/sprites/spriteVoices.ts) to a WAV file to
 * listen to:
 *
 *   node scripts/sprite-sounds-render.mjs <out folder> [--gain 8] [--seconds 5] [--measure]
 *
 * One file per kind, as the game plays it touching the sprite, and `walk-past-<kind>.wav`: going past one, to hear
 * it come in over its hearing radius and go again. `--only a,b` renders only those kinds (by id); `--walk
 * kind:rho:speed` the walk-past (default: the first kind, holding still, you walking past it at 1.4 gibsons a
 * second; a fast one passes 2 gibsons off). It needs no dev server: it bundles
 * scripts/sprite-sounds-render.entry.ts with esbuild and opens it in headless Chromium, as scripts/sfx-render.mjs
 * does. The game plays them quietly; the files are made `gain` times louder (default 8), and each one's peak and RMS
 * in the game are printed. `--measure` renders each at level 1 for 40 s and prints the SOUND_LEVEL that brings every
 * one to the same RMS, none peaking past SPRITE_PEAK. Otherwise it fails if any peaks past SPRITE_PEAK; `--salt x` renders
 * other sprites of each kind, `--seconds 40` long enough for the slowest swells.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(process.argv[2] ?? 'sprite-sounds')
const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : Number(process.argv[i + 1]) }
const MEASURE = process.argv.includes('--measure')
// Measured over 40 s: the slowest swells (the Seraph's, 12.5 s) peak late, and a short render misses them.
const GAIN = arg('--gain', 8), SECONDS = arg('--seconds', MEASURE ? 40 : 5)
// --salt: other sprites of each kind, for a check that none peaks past PEAK whichever it is.
const si = process.argv.indexOf('--salt'), SALT = si < 0 ? '' : process.argv[si + 1]
const oi = process.argv.indexOf('--only'), ONLY = oi < 0 ? null : new Set(process.argv[oi + 1].split(','))
const wi = process.argv.indexOf('--walk'), WALK = wi < 0 ? null : process.argv[wi + 1].split(':')
/** What --measure brings each sound to: its RMS in the game touching it, and the most its peak may be (SPRITE_PEAK). */
const TARGET_RMS = 0.006, PEAK = 0.03
mkdirSync(OUT, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'sprite-sounds-'))
await build({ entryPoints: [join(ROOT, 'scripts/sprite-sounds-render.entry.ts')], bundle: true, format: 'iife', outfile: join(dir, 'page.js'), logLevel: 'error' })
writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><script src="page.js"></script>')
const browser = await chromium.launch()
const page = await browser.newPage()
page.on('pageerror', (e) => { console.error(`page error: ${e.message}`); process.exitCode = 1 })
await page.goto(pathToFileURL(join(dir, 'index.html')).href)
const all = await page.evaluate(() => window.spriteSounds.kinds)
const kinds = all.filter((k) => !ONLY || ONLY.has(k.id))
const levels = {}
for (const k of kinds) {
  const r = JSON.parse(await page.evaluate(([id, s, g, u, salt]) => window.spriteSounds.render(id, s, g, u, null, salt), [k.id, SECONDS, GAIN, MEASURE, SALT]))
  if (MEASURE) {
    levels[r.sound] = Number(Math.min(TARGET_RMS / r.rms, PEAK / r.peak).toPrecision(3))
    console.log(`${r.sound.padEnd(10)} rms ${r.rms.toFixed(4)} peak ${r.peak.toFixed(4)} -> level ${levels[r.sound]}`)
    continue
  }
  const file = join(OUT, `${String(all.indexOf(k) + 1).padStart(2, '0')}-${k.id}.wav`)
  writeFileSync(file, Buffer.from(r.wav, 'base64'))
  console.log(`${file}  ${k.name}: ${r.sound}, in the game touching it peak ${r.peak.toFixed(4)} rms ${r.rms.toFixed(4)}`)
  // A hair over for rounding; anything more is a level to measure again.
  if (r.peak > PEAK * 1.02) { console.error(`  ${r.sound} peaks past ${PEAK}`); process.exitCode = 1 }
}
if (MEASURE) console.log(JSON.stringify(levels))
else {
  const k = WALK ? all.find((x) => x.id === WALK[0]) : all[0]
  const rho = WALK ? Number(WALK[1]) : 0, speed = WALK ? Number(WALK[2]) : 1.4
  const walk = { rho, speed, closest: speed > 3 ? 2 : 0, still: !WALK }
  const radius = await page.evaluate(([a, b]) => window.spriteSounds.radius(a, b), [rho, walk.still ? 0 : speed])
  // Long enough to come in from past its radius and go out past it again.
  const seconds = Math.max(6, Math.ceil((2 * (radius + rho + 4)) / speed))
  const r = JSON.parse(await page.evaluate(([id, s, g, w]) => window.spriteSounds.render(id, s, g, false, w), [k.id, seconds, GAIN, walk]))
  const file = join(OUT, `walk-past-${k.id}.wav`)
  writeFileSync(file, Buffer.from(r.wav, 'base64'))
  console.log(`${file}  a ${k.name} (body ${rho} gibsons) ${walk.still ? 'walked past' : 'going past'} at ${speed} gibsons a second, ${walk.closest} off at its nearest: heard from ${radius.toFixed(1)} gibsons, ${seconds} s`)
}
await browser.close()
