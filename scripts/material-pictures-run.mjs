/**
 * material-pictures-run.mjs - material-pictures.mjs on a runner (/data/bin/onosendai-shots): draws every material's
 * pictures with --write, and puts the three files it wrote, and each picture as a PNG to look at, in the out folder.
 *
 * Usage: node scripts/material-pictures-run.mjs [address, unused] [out dir]
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), OUT = resolve(process.argv[3] ?? '/tmp/material-pictures')
mkdirSync(OUT, { recursive: true })
const run = spawnSync(process.execPath, [join(ROOT, 'scripts/material-pictures.mjs'), '--write', '--out', OUT], { stdio: 'inherit', cwd: ROOT })
for (const f of ['pieceIso.gen.ts', 'piecePictures.gen.ts', 'piecePrize.gen.ts']) copyFileSync(join(ROOT, 'src/lib/materials', f), join(OUT, f))
process.exit(run.status ?? 1)
