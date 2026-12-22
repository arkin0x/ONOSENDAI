// The typecheck, the ships' tests, and the built worker's size. A throwaway branch's script (onosendai-shots), never merged.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
if (!process.env.CI) process.exit(2)
mkdirSync('shots', { recursive: true })
const tsc = spawnSync('node_modules/.bin/tsc', ['--noEmit', '-p', '.'], { encoding: 'utf8' }); console.log(`tsc exit ${tsc.status}\n${tsc.stdout.slice(0, 2500)}`)
const r = spawnSync('node_modules/.bin/vitest', ['run', 'src/lib/ships', 'src/scene/__tests__/shipInMirror.test.tsx', 'src/scene/__tests__/heldOwnership.test.tsx', 'src/lib/__tests__/workerImports.test.ts', 'src/store/__tests__'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', GITHUB_ACTIONS: '' } }); const t = `${r.stdout}${r.stderr}`; writeFileSync('shots/tests.txt', t); console.log(`tests exit ${r.status}\n${t.split('\n').filter((l) => /×|FAIL|Error|Tests /.test(l)).slice(0, 40).join('\n')}`)
const b = spawnSync('node_modules/.bin/vite', ['build', '--outDir', '/tmp/built'], { encoding: 'utf8' }); console.log(`build exit ${b.status} ${b.stderr.slice(-600)}`)
try { for (const f of readdirSync('/tmp/built/assets')) if (/worker/i.test(f)) console.log(`WORKER ${f} ${(statSync(`/tmp/built/assets/${f}`).size / 1024).toFixed(0)} KB`) } catch (e) { console.log(String(e)) }
process.exit(tsc.status === 0 && r.status === 0 ? 0 : 1)
