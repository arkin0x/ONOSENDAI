// Scratch: stands in for a job's work and runs no test. TRIAL says which job misbehaves in which attempt.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const n = process.argv[2], attempt = Number(process.env.GITHUB_RUN_ATTEMPT), trial = process.env.TRIAL
await new Promise((r) => setTimeout(r, process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? 180_000 : 5_000))
if (trial === 'hang' && attempt === 2 && n === '3') await new Promise((r) => setTimeout(r, 3_600_000))
if (n === 'typecheck') process.exit(0)
const bad = trial === 'redo' && attempt === 1 && n === '1'
const all = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f))
const files = all.filter((_, i) => i % 4 === n - 1).map((file) => ({ file, state: 'passed', passed: 0, failed: 0, skipped: [], failures: [], ms: 0 }))
const failed = bad ? [{ file: files[0].file, retried: true, failures: [{ test: 'a trial', message: 'made to fail in the first attempt' }] }] : []
mkdirSync('suite-report', { recursive: true })
writeFileSync(`suite-report/shard-${n}.json`, JSON.stringify({ shard: Number(n), of: 4, attempt, files, retried: [], failed, fatal: [], seconds: 0 }))
process.exit(bad ? 1 : 0)
