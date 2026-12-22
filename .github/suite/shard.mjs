// node .github/suite/shard.mjs <n>/<of>: runs one shard of the tests and writes suite-report/shard-<n>.json.
// Which files are in it goes by how long each takes (vitest.config.mts here).
// A file that fails is run once more, alone on one worker: a few tests fail only on a busy machine.
// One that passes then is reported as "needed a retry"; one that fails again fails the shard.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

/** More failed files than this in one shard is not a busy machine: report them all, retry none. */
const RETRY_AT_MOST = 12

const [n, of] = (process.argv[2] ?? '').split('/').map(Number)
if (!n || !of) throw new Error('usage: shard.mjs <n>/<of>')
mkdirSync('suite-report', { recursive: true })

function vitest(name, args) {
  const report = `suite-report/raw-${n}-${name}.json`
  const run = spawnSync('npx', ['--no-install', 'vitest', 'run', '--config=.github/suite/vitest.config.mts', '--root=.', '--reporter=default', '--reporter=./.github/suite/reporter.mjs', '--silent=passed-only', ...args],
    { stdio: 'inherit', env: { ...process.env, SUITE_REPORT: report } })
  return { exit: run.status ?? 1, report: existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null }
}

const bad = (f, errors) => (f.state !== 'passed' && f.state !== 'skipped') || f.failed > 0 || f.failures.length > 0 || errors.some((e) => e.file === f.file)
const why = (f, errors) => {
  const list = [...f.failures, ...errors.filter((e) => e.file === f.file).map((e) => ({ test: '(an error outside any test)', message: e.message }))]
  return list.length ? list : [{ test: '(the file itself)', message: `the file ended as "${f.state}"` }]
}

const t0 = Date.now()
const whole = vitest('all', [`--shard=${n}/${of}`])
// The attempt, so a part kept from an earlier one is told from this one's (attempt.mjs).
const out = { shard: n, of, attempt: Number(process.env.GITHUB_RUN_ATTEMPT), files: whole.report?.files ?? [], retried: [], failed: [], fatal: [] }
if (!whole.report) out.fatal.push(`vitest exited ${whole.exit} and wrote no report: see the log of shard ${n}`)
else {
  const { files, errors } = whole.report
  for (const e of errors) if (!files.some((f) => f.file === e.file)) out.fatal.push(`an error that belongs to no test file: ${e.message}`)
  const failed = files.filter((f) => bad(f, errors))
  if (whole.exit !== 0 && !failed.length && !out.fatal.length) out.fatal.push(`vitest exited ${whole.exit} and named no failed test: see the log of shard ${n}`)
  for (const f of failed) {
    const before = why(f, errors)
    if (failed.length > RETRY_AT_MOST) { out.failed.push({ file: f.file, retried: false, failures: before }); continue }
    console.log(`\n=== RETRY, alone: ${f.file}\n`)
    const again = vitest(`retry-${out.retried.length + out.failed.length}`, [f.file, '--maxWorkers=1'])
    const g = again.report?.files.find((x) => x.file === f.file)
    // Exit 0 is asked for too, so nothing vitest itself calls a failure can pass here.
    if (again.exit === 0 && g && !bad(g, again.report.errors)) {
      out.retried.push({ file: f.file, failures: before })
      files[files.indexOf(f)] = g
    } else {
      out.failed.push({ file: f.file, retried: true, failures: g && bad(g, again.report.errors) ? why(g, again.report.errors) : before })
      if (g) files[files.indexOf(f)] = g
    }
  }
}
out.seconds = Math.round((Date.now() - t0) / 1000)
writeFileSync(`suite-report/shard-${n}.json`, JSON.stringify(out))
const ok = !out.failed.length && !out.fatal.length
console.log(`\nshard ${n}/${of}: ${ok ? 'passed' : 'FAILED'}, ${out.files.length} files in ${out.seconds} s, ${out.retried.length} needed a retry, ${out.failed.length} failed`)
process.exit(ok ? 0 : 1)
