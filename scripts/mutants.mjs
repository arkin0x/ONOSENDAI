// The rules that keep an old or wrong chunk off the screen, each broken on purpose in what the test reads: its test must fail.
//   node scripts/mutants.mjs <url> <out dir>     MUTS=border,lives
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const FAR = ['fineSum', 'sameSum', 'lives']
const out = []
for (const mut of (process.env.MUTS ?? '').split(',')) {
  const m = mut === 'none' ? '' : mut, t0 = Date.now()
  if (mut === 'tsc') { const r = spawnSync('npx', ['tsc', '--noEmit', '-p', '.'], { encoding: 'utf8', maxBuffer: 1e9 }); out.push(`=== tsc: exit ${r.status}`, ...r.stdout.split('\n').slice(0, 30)); console.log(out.slice(-31).join('\n')); continue }
  const tests = m === '' ? ['src/scene/__tests__/manyWorkers.test.tsx', 'src/store/__tests__/farBuild.test.ts'] : [FAR.includes(m) ? 'src/store/__tests__/farBuild.test.ts' : 'src/scene/__tests__/manyWorkers.test.tsx']
  if (/^spawn/.test(m)) tests.splice(0, 9, 'src/store/__tests__/walkWellGround.test.ts')
  const r = spawnSync('node_modules/.bin/vitest', ['run', '--root', '.', '--config', 'scripts/mutants.vitest.config.mts', '--maxWorkers=2', '--reporter=default', ...(process.env.ONLYT ? ['-t', process.env.ONLYT] : []), ...tests], { env: { ...process.env, MUT: m, NO_COLOR: '1' }, encoding: 'utf8', maxBuffer: 1e9 })
  const lines = [...new Set((r.stdout + r.stderr).split('\n').filter((l) => /HOLE|broken on|✓|✗|×|NOT APPLIED|FAIL|AssertionError|^\s*Tests |Error:/.test(l)))].slice(0, 24)
  out.push(`=== ${mut}: exit ${r.status}, ${Math.round((Date.now() - t0) / 1000)} s`, ...lines.map((l) => l.slice(0, 2500)))
  console.log(out.slice(-1 - lines.length).join('\n'))
}
writeFileSync(`${process.argv[3]}/mutants.txt`, out.join('\n'))
