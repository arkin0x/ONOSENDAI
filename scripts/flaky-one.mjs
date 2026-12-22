// Scratch branch only: some tests of one file, with what each failure said.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const [, , , OUT = 'shots', name = 'PROBE'] = process.argv
spawnSync('npx', ['--no-install', 'vitest', 'run', 'src/store/__tests__/chainRowsStore.test.ts', '--maxWorkers=1', '-t', name, '--reporter=json', '--outputFile=/tmp/one.json'], { stdio: 'inherit', env: { ...process.env, PROBE_OUT: '/tmp/one' } })
const t = JSON.parse(readFileSync('/tmp/one.json', 'utf8')).testResults[0].assertionResults.filter((x) => x.status !== 'pending' && x.status !== 'skipped')
const out = t.map((x) => `${x.status} ${x.title}\n${(x.failureMessages[0] ?? '').slice(0, 700)}`).join('\n\n')
console.log(out); writeFileSync(`${OUT}/one.txt`, out)
