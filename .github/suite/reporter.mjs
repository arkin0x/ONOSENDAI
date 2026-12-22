// A vitest reporter that writes what happened to each test file as JSON, for shard.mjs.
// Vitest's own JSON reporter leaves out errors that belong to no test, and those can fail a run.
import { readFileSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'

const strip = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '')
const first = (e) => strip(e?.message || e?.stack || e).split('\n').slice(0, 12).join('\n').slice(0, 1200)

export default class SuiteReporter {
  onTestRunEnd(modules, unhandled) {
    const root = process.cwd()
    const files = modules.map((m) => {
      const file = relative(root, m.moduleId)
      const out = {
        file,
        // passed, skipped or failed. Anything else (pending, queued) is a file that never finished.
        state: m.state(),
        browser: /from ['"]playwright['"]/.test(readFileSync(m.moduleId, 'utf8')),
        ms: Math.round(m.diagnostic().duration),
        importMs: Math.round(m.diagnostic().collectDuration + m.diagnostic().setupDuration),
        passed: 0, failed: 0, skipped: [],
        failures: m.errors().map((e) => ({ test: '(the file itself)', message: first(e) })),
      }
      for (const t of m.children.allTests()) {
        const r = t.result()
        if (r.state === 'passed') out.passed++
        else if (r.state === 'skipped') out.skipped.push(t.fullName)
        else { out.failed++; out.failures.push({ test: t.fullName, message: first(r.errors?.[0] ?? `the test ended as "${r.state}"`) }) }
      }
      for (const s of m.children.allSuites()) for (const e of s.errors()) out.failures.push({ test: `${s.fullName} (a hook)`, message: first(e) })
      return out
    })
    const errors = unhandled.map((e) => ({ file: e?.VITEST_TEST_PATH ? relative(root, e.VITEST_TEST_PATH) : null, message: first(e) }))
    writeFileSync(process.env.SUITE_REPORT, JSON.stringify({ files, errors }))
  }
}
