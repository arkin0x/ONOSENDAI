/**
 * salvage-icons.mjs - draws Salvage's pictures into src/assets (salvage-1..3.png, compiler-head-salvage-1..3.png,
 * swarm-pod-salvage-2..3.png) from the app's own models. Run: node scripts/salvage-icons.mjs [out folder]
 * The drawing is scripts/salvage-icons.entry.ts, bundled here and run in node; nothing in the app loads either.
 */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const OUT = resolve(process.argv[2] ?? join(ROOT, 'src/assets'))
mkdirSync(OUT, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'salvage-icons-'))
try {
  await build({ entryPoints: [join(ROOT, 'scripts/salvage-icons.entry.ts')], outfile: join(dir, 'draw.cjs'), bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', loader: { '.png': 'dataurl' }, define: { 'import.meta.env': '{}' }, logOverride: { 'empty-import-meta': 'silent' } })
  process.exitCode = spawnSync(process.execPath, [join(dir, 'draw.cjs'), ROOT, OUT], { stdio: 'inherit' }).status ?? 1
} finally { rmSync(dir, { recursive: true, force: true }) }
