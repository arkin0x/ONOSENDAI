// One test file, alone. A throwaway branch's script (onosendai-shots), never merged.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
if (!process.env.CI) process.exit(2)
mkdirSync('shots', { recursive: true }); writeFileSync('shots/done.txt', 'x')
const r = spawnSync('node_modules/.bin/vitest', ['run', ...(process.env.FILES ?? 'src/scene/__tests__/shipInMirror.test.tsx').split(',')], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', GITHUB_ACTIONS: '' } })
console.log(r.stdout.slice(-6000), r.stderr.slice(-2500)); process.exit(r.status ?? 1)
