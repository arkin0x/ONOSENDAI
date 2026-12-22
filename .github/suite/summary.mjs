// node .github/suite/summary.mjs <dir of the parts> <shard count>: adds the parts up into summary.md (also the run's
// own page and this log). Every job calls it when it ends, so all but the last find a part missing and say only that.
// It says PASSED only of parts that count (attempt.mjs); when it cannot tell, it says that instead.
// By hand, on parts downloaded from a run: with GITHUB_RUN_ATTEMPT, GITHUB_RUN_ID and GITHUB_REPOSITORY set to that run's.
// The run is red because the job with the failure is; this fails only on what no single job can see, a test file
// that no shard ran.
import { execFileSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
import { now, standing } from './attempt.mjs'

const [dir, count] = process.argv.slice(2)
const parts = standing(dir, count)
const names = (list) => list.map((p) => p.part).join(', ')
const old = parts.filter((p) => p.is === 'old'), unsure = parts.filter((p) => p.is === 'unsure')
const typecheck = parts[0].made?.typecheck
const shards = parts.slice(1).map((p) => p.made).filter(Boolean)
if (old.length) {
  console.log(`From an attempt before their job was run again: ${names(old)}. The last job to end adds them up.`)
  process.exit(0)
}
if (!typecheck || shards.length < Number(count)) {
  console.log(`${shards.length} of ${count} shards and ${typecheck ? 'the' : 'no'} typecheck so far: the last job to end adds them up.`)
  process.exit(0)
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'whole=yes\n')
if (unsure.length) {
  const text = `# Suite NOT KNOWN\n\nNo summary: this is attempt ${now}, and it could not be told whether these parts are the newest: ${names(unsure)}. Start a new run.\n`
  writeFileSync('summary.md', text)
  writeFileSync('summary.json', JSON.stringify({ ok: false, problems: ['not known'] }))
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
  process.exit(0)
}
const problems = []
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
if (missing.length) problems.push(`${missing.length} test file(s) in the repo were run by no shard: ${missing.slice(0, 10).join(', ')}`)

const browser = files.filter((f) => f.browser)
const skipped = files.flatMap((f) => f.skipped.map((t) => `${f.file}: ${t}`))
const ok = !failed.length && !problems.length
const md = []
md.push(`# Suite ${ok ? 'PASSED (a trial, no test was run)' : 'FAILED (a trial, no test was run)'}${retried.length ? ` (${retried.length} file(s) needed a retry)` : ''}`, '')
if (!ok && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') md.push('**It failed, though the run itself is green:** it was started by hand, and a red run is an email to the owner.', '')
md.push(`- Test files: ${files.length - failed.length} passed, ${failed.length} failed, of ${inRepo.length} in the repo`)
md.push(`- Tests: ${sum(files, (f) => f.passed)} passed, ${sum(files, (f) => f.failed)} failed, ${skipped.length} skipped`)
md.push(`- Real browser: ${sum(browser, (f) => f.passed)} tests passed in ${browser.length} files, ${sum(browser, (f) => f.skipped.length)} skipped there`)
md.push(`- Typecheck: ${typecheck}`)
const kept = parts.filter((p) => p.made.attempt !== now)
if (now > 1) md.push(`- Attempt ${now} of this run${kept.length ? `; kept from an earlier one, their jobs not run again: ${names(kept)}` : ', every part from it'}`)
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
process.exit(missing.length ? 1 : 0)
