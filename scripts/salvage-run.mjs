import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
mkdirSync('shots', { recursive: true })
const run = (name, cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1e9 })
  const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '')
  writeFileSync(`shots/${name}.txt`, out)
  console.log(name, 'exit', r.status, (out.match(/^\s*Tests .*$/m) ?? [''])[0])
}
if (!process.env.OLD) run('tsc', 'npx', ['tsc', '--noEmit', '-p', '.'])
run('tests', 'npx', ['vitest', 'run', 'src/lib/salvage', ...(process.env.OLD ? [] : ['src/store/__tests__/quarry']), '--retry=0', '--reporter=verbose'])
