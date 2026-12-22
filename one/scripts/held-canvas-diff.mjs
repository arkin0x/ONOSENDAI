/**
 * held-canvas-diff.mjs: the held layer before and after (scripts/held-canvas-shots.mjs's *-held.png shots), compared
 * pixel for pixel. For each pair: how many pixels differ at all, how many by more than 2 (of 255) in any channel, the
 * largest difference, and the box they lie in; a picture of where they differ (red, brighter for more) is written
 * beside them as diff-<name>.png when any do.
 *
 * Usage: node scripts/held-canvas-diff.mjs <dir> [before tag] [after tag]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'

const DIR = process.argv[2] ?? '/tmp/held-canvas-shots'
const A = process.argv[3] ?? 'before'
const B = process.argv[4] ?? 'after'
const rows = []
for (const f of readdirSync(DIR).filter((n) => n.startsWith(`${A}-`) && n.endsWith('-held.png')).sort()) {
  const name = f.slice(A.length + 1, -'.png'.length)
  let b
  try { b = PNG.sync.read(readFileSync(`${DIR}/${B}-${name}.png`)) } catch { rows.push({ name, missing: true }); continue }
  const a = PNG.sync.read(readFileSync(`${DIR}/${f}`))
  if (a.width !== b.width || a.height !== b.height) { rows.push({ name, size: `${a.width}x${a.height} vs ${b.width}x${b.height}` }); continue }
  const out = new PNG({ width: a.width, height: a.height })
  let any = 0, over = 0, max = 0, l = Infinity, t = Infinity, r = -1, bt = -1, drawn = 0
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]), Math.abs(a.data[i + 3] - b.data[i + 3]))
    if (a.data[i + 3] > 0 || b.data[i + 3] > 0) drawn++
    out.data[i] = d ? Math.min(255, 80 + d * 4) : 0; out.data[i + 1] = 0; out.data[i + 2] = 0; out.data[i + 3] = d ? 255 : Math.round(a.data[i + 3] * 0.25)
    if (!d) continue
    any++
    if (d > 2) over++
    if (d > max) max = d
    const p = i / 4, x = p % a.width, y = Math.floor(p / a.width)
    if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > bt) bt = y
  }
  if (any) writeFileSync(`${DIR}/diff-${name}.png`, PNG.sync.write(out))
  rows.push({ name, drawn, any, over2: over, max, box: any ? `${l},${t} ${r + 1 - l}x${bt + 1 - t}` : '' })
}
for (const r of rows) {
  if (r.missing) console.log(`${r.name}: no ${B} shot`)
  else if (r.size) console.log(`${r.name}: sizes differ, ${r.size}`)
  else console.log(`${r.any ? (r.over2 ? 'DIFF' : 'near') : 'same'} ${r.name}: ${r.drawn} px drawn, ${r.any} differ (${r.over2} by more than 2), max ${r.max}${r.box ? `, in ${r.box}` : ''}`)
}
writeFileSync(`${DIR}/diff-${A}-${B}.json`, JSON.stringify(rows, null, 2))
