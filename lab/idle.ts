import { afterAll, beforeAll, expect } from 'vitest'
import { appendFileSync } from 'node:fs'
import { performance as perf } from 'node:perf_hooks'
let e0 = perf.eventLoopUtilization()
beforeAll(() => { e0 = perf.eventLoopUtilization() })
afterAll(() => { const e = perf.eventLoopUtilization(e0); appendFileSync('lab-out/idle.jsonl', JSON.stringify({ file: String(expect.getState().testPath).split('/src/').pop(), idle: Math.round(e.idle), active: Math.round(e.active) }) + '\n') })
