/** Throwaway: the type check and a few test files, once. FILES (comma between them). */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const run = (...a) => { const r = spawnSync('npx', a, { encoding: 'utf8', maxBuffer: 1e9 }); return { code: r.status, out: (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '') } }
const only = process.env.ONLY ? ['-t', process.env.ONLY] : []
const t = run('tsc', '--noEmit', '-p', '.'), v = run('vitest', 'run', `--maxWorkers=${process.env.W || 3}`, ...process.env.FILES.split(','), ...only)
const said = v.out.split('\n').filter((l) => /×|FAIL|Error|expected|Expected|Received|passed|failed|❯ src|^\s+[-+] |OUT /.test(l)).slice(0, 200).join('\n')
const text = `tsc ${t.code}\n${t.out.slice(0, 4000)}\nvitest ${v.code}\n${said}\n`
console.log(text)
mkdirSync('shots', { recursive: true }); writeFileSync('shots/files.txt', text)
process.exit(t.code || v.code ? 1 : 0)
