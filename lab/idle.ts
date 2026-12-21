// Lab only: how much of each file's time its worker sat idle.
import { afterAll, beforeAll } from 'vitest'
import { appendFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
let e0 = performance.eventLoopUtilization(); const c0 = process.cpuUsage()
beforeAll(() => { e0 = performance.eventLoopUtilization() })
afterAll((s) => { const e = performance.eventLoopUtilization(e0); const c = process.cpuUsage(c0); appendFileSync('lab-out/idle.jsonl', JSON.stringify({ file: (s as { file?: { name: string } }).file?.name ?? (globalThis as any).__vitest_worker__?.filepath, idle: Math.round(e.idle), active: Math.round(e.active), cpu: Math.round((c.user + c.system) / 1000) }) + '\n') })
