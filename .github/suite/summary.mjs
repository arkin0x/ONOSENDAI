// node .github/suite/summary.mjs <dir of shard-*.json> <shard count> <typecheck result>:
// adds the shards up into summary.md (also the run's own page and this log) and fails unless everything passed.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const [dir, count, typecheck] = process.argv.slice(2)
const shards = []
const problems = []
for (let n = 1; n <= Number(count); n++) {
  const path = `${dir}/shard-${n}.json`
  if (existsSync(path)) shards.push(JSON.parse(readFileSync(path, 'utf8')))
  else problems.push(`shard ${n} left no report (it crashed, timed out or never got to the tests)`)
}
if (typecheck !== 'success') problems.push(`the typecheck ended as "${typecheck}": see the "typecheck" job`)
for (const s of shards) for (const f of s.fatal) problems.push(`shard ${s.shard}: ${f}`)

const files = shards.flatMap((s) => s.files)
const failed = shards.flatMap((s) => s.failed)
const retried = shards.flatMap((s) => s.retried)
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0)

// Every test file in the repo must have been run by some shard: a file nobody ran is not a pass.
const inRepo = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f))
const seen = new Set(files.map((f) => f.file))
const missing = inRepo.filter((f) => !seen.has(f))
if (missing.length && shards.length === Number(count)) problems.push(`${missing.length} test file(s) in the repo were run by no shard: ${missing.slice(0, 10).join(', ')}`)

const browser = files.filter((f) => f.browser)
const skipped = files.flatMap((f) => f.skipped.map((t) => `${f.file}: ${t}`))
const ok = !failed.length && !problems.length
const md = []
md.push(`# Suite ${ok ? 'PASSED' : 'FAILED'}${retried.length ? ` (${retried.length} file(s) needed a retry)` : ''}`, '')
md.push(`- Test files: ${files.length - failed.length} passed, ${failed.length} failed, of ${inRepo.length} in the repo`)
md.push(`- Tests: ${sum(files, (f) => f.passed)} passed, ${sum(files, (f) => f.failed)} failed, ${skipped.length} skipped`)
md.push(`- Real browser: ${sum(browser, (f) => f.passed)} tests passed in ${browser.length} files, ${sum(browser, (f) => f.skipped.length)} skipped there`)
md.push(`- Typecheck: ${typecheck}`)
md.push(`- Shard times: ${shards.map((s) => `${s.shard}: ${s.seconds} s`).join(', ')}`)
const block = (title, list) => {
  if (!list.length) return
  md.push('', `## ${title}`)
  for (const f of list) {
    md.push('', `### ${f.file}`)
    for (const x of f.failures.slice(0, 20)) md.push('', `- ${x.test}`, '', ...x.message.split('\n').map((l) => `      ${l}`))
    if (f.failures.length > 20) md.push('', `- and ${f.failures.length - 20} more`)
  }
}
if (problems.length) md.push('', '## Problems', '', ...problems.map((p) => `- ${p}`))
block('Failed', failed.map((f) => ({ ...f, file: `${f.file}${f.retried ? ' (failed again alone)' : ' (not retried: too many failures in its shard)'}` })))
block('Needed a retry: failed once, then passed alone', retried)
md.push('', '## Skipped tests', '', ...skipped.map((s) => `- ${s}`))
md.push('', '## Slowest files', '', ...[...files].sort((a, b) => b.ms - a.ms).slice(0, 10).map((f) => `- ${(f.ms / 1000).toFixed(1)} s ${f.file}`))
const text = `${md.join('\n')}\n`
writeFileSync('summary.md', text)
writeFileSync('summary.json', JSON.stringify({ ok, problems, failed, retried, skipped, files }))
console.log(text)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
for (const f of retried) console.log(`::warning title=Needed a retry::${f.file} failed once and passed alone`)
for (const f of failed) console.log(`::error title=Test failed::${f.file}: ${f.failures.map((x) => x.test).slice(0, 5).join('; ')}`)
process.exit(ok ? 0 : 1)
