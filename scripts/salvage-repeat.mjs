import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
mkdirSync('shots', { recursive: true })
for (const f of ['repeatOld', 'repeatNew']) {
  const r = spawnSync('npx', ['vitest', 'run', `src/lib/salvage/__tests__/${f}.test.ts`, '-t', 'floats no more than', '--retry=0', '--reporter=verbose'], { encoding: 'utf8', maxBuffer: 1e9 })
  const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '')
  writeFileSync(`shots/${f}.txt`, out)
  console.log(f, 'exit', r.status, (out.match(/^\s*Tests .*$/m) ?? [''])[0], [...new Set(out.match(/expected \d+ to be \d+/g) ?? [])].join(' | '))
}
