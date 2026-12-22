/**
 * quietClock.ts: a test file's timers without the waiting. Import it first:
 *
 *   import '../../test/quietClock'
 *
 * setTimeout, setInterval, Date and performance.now run as they always do,
 * except that when nothing is left to do but wait, the clock skips to the next
 * timer. A 300 ms settle takes no time, and so does the app's own pacing.
 *
 * It never skips while work is under way: a callback that is queued, an
 * IndexedDB request (fake-indexeddb runs on setImmediate), a file read,
 * WebCrypto, a compression stream, a module still loading. So a timer never
 * runs ahead of the work it was set beside, however busy the machine is. A
 * test that waits 40 ms "for the save to land" waits for the save.
 *
 * Not for a test that measures how long work takes, nor one that talks to
 * another process, a Worker or a real browser: it cannot see their work.
 * A test may still use vi.useFakeTimers on top of it.
 */
import { afterAll, vi } from 'vitest'

interface Timer { id: number; due: number; every: number | null; run: () => void }

const real = {
  setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate, Date: globalThis.Date,
  performanceNow: performance.now, waitFor: vi.waitFor, waitUntil: vi.waitUntil,
}
/** Turns of the event loop with nothing under way before the clock skips. */
const QUIET_TURNS = 2
/** A timer this late fires though something is still under way (work that never ends must not stop the clock). */
const LATE_MS = 1_000

const timers = new Map<number, Timer>()
let nextId = 1
let skipped = 0
/** Promises of WebCrypto and streams not settled yet: Node does not list them. */
let pending = 0
let pumping = false
let quiet = 0
let busyTurns = 0
let on = true

const elapsed = (): number => real.performanceNow.call(performance) + skipped

function moduleLoading(): boolean {
  const state = (globalThis as { __vitest_worker__?: { resolvingModules?: Set<string>; evaluatedModules?: { idToModuleMap: Map<string, { promise?: unknown; evaluated?: boolean }> } } }).__vitest_worker__
  if (state?.resolvingModules?.size) return true
  for (const m of state?.evaluatedModules?.idToModuleMap.values() ?? []) if (m.promise && !m.evaluated) return true
  return false
}

/** Whether anything but a timer is left to happen. */
function working(): boolean {
  if (pending > 0) return true
  for (const r of process.getActiveResourcesInfo()) if (r === 'Immediate' || r.startsWith('FSReq')) return true
  return moduleLoading()
}

function next(): Timer | null {
  let first: Timer | null = null
  for (const t of timers.values()) if (!first || t.due < first.due || (t.due === first.due && t.id < first.id)) first = t
  return first
}

function pump(): void {
  if (pumping || !on || !timers.size) return
  pumping = true
  const turn = (): void => { pumping = false; step(); pump() }
  // Something slow is under way (a module being transformed): look again in a while instead of spinning.
  if (busyTurns > 200) real.setTimeout.call(globalThis, turn, 1)
  else real.setImmediate(turn)
}

function step(): void {
  const t = next()
  if (!t) return
  if (working()) {
    quiet = 0
    busyTurns++
    if (elapsed() < t.due + LATE_MS) return
  } else {
    busyTurns = 0
    if (++quiet < QUIET_TURNS) return
  }
  quiet = 0
  skipped += Math.max(0, t.due - elapsed())
  if (t.every === null) timers.delete(t.id)
  else t.due = Math.max(t.due + t.every, elapsed())
  t.run()
}

function add(fn: unknown, ms: unknown, args: unknown[], repeat: boolean): object {
  const wait = Math.max(1, Number(ms) || 0)
  const id = nextId++
  timers.set(id, { id, due: elapsed() + wait, every: repeat ? wait : null, run: () => { (fn as (...a: unknown[]) => void)(...args) } })
  pump()
  const handle = { ref: () => handle, unref: () => handle, hasRef: () => true, refresh: () => { const t = timers.get(id); if (t) t.due = elapsed() + wait; return handle }, close: () => { timers.delete(id); return handle }, [Symbol.toPrimitive]: () => id }
  return handle
}
/** Clears ours; a timer set before this clock was in place is Node's own. */
function clear(h: unknown): void {
  if (h === undefined || h === null) return
  if (typeof h === 'object' && !(Symbol.toPrimitive in h && 'close' in h && !('_idleTimeout' in h))) return
  if (typeof h === 'object' && '_idleTimeout' in h) { real.clearTimeout.call(globalThis, h as unknown as NodeJS.Timeout); return }
  timers.delete(Number(h))
}

const RealDate = real.Date
const start = RealDate.now() - real.performanceNow.call(performance)
const dateNow = (): number => Math.floor(start + elapsed())
function QuietDate(this: unknown, ...a: unknown[]): unknown {
  if (!new.target) return new RealDate(dateNow()).toString()
  return Reflect.construct(RealDate, a.length ? a : [dateNow()], new.target === (QuietDate as unknown) ? RealDate : new.target)
}
Object.setPrototypeOf(QuietDate, RealDate)
QuietDate.prototype = RealDate.prototype
;(QuietDate as unknown as { now: () => number }).now = dateNow

/** Counts a promise as work under way until it settles. */
function track<T>(p: T): T {
  if (!p || typeof (p as unknown as Promise<unknown>).then !== 'function') return p
  pending++
  const done = (): void => { pending-- }
  ;(p as unknown as Promise<unknown>).then(done, done)
  return p
}
const undo: Array<() => void> = []
function trackMethods(proto: object | undefined, names: string[]): void {
  for (const name of names) {
    const d = proto && Object.getOwnPropertyDescriptor(proto, name)
    if (!d || typeof d.value !== 'function') continue
    const f = d.value as (...a: unknown[]) => unknown
    Object.defineProperty(proto, name, { ...d, value(this: unknown, ...a: unknown[]) { return track(f.apply(this, a)) } })
    undo.push(() => { Object.defineProperty(proto, name, d) })
  }
}

Object.assign(globalThis, {
  setTimeout: (fn: unknown, ms?: unknown, ...a: unknown[]) => add(fn, ms, a, false),
  setInterval: (fn: unknown, ms?: unknown, ...a: unknown[]) => add(fn, ms, a, true),
  clearTimeout: clear, clearInterval: clear, Date: QuietDate,
})
performance.now = elapsed
trackMethods(Object.getPrototypeOf(crypto.subtle) as object, ['encrypt', 'decrypt', 'digest', 'sign', 'verify', 'deriveBits', 'deriveKey', 'importKey', 'exportKey', 'generateKey', 'wrapKey', 'unwrapKey'])
trackMethods(Response.prototype, ['arrayBuffer', 'blob', 'json', 'text'])

/** vi.waitFor and vi.waitUntil on this clock (vitest's own look again on a real 50 ms timer). */
async function poll<T>(look: () => T | Promise<T>, ok: (v: T) => boolean, o: number | { timeout?: number; interval?: number } | undefined, ends: string): Promise<T> {
  const { timeout = 1_000, interval = 50 } = typeof o === 'number' ? { timeout: o } : o ?? {}
  const until = elapsed() + timeout
  let error: unknown = new Error(ends)
  for (;;) {
    try { const v = await look(); if (ok(v)) return v } catch (e) { if (ends === 'waitUntil') throw e; error = e }
    if (elapsed() >= until) throw error
    await new Promise<void>((r) => { add(r, interval, [], false) })
  }
}
vi.waitFor = ((fn: () => unknown, o?: number | object) => (vi.isFakeTimers() ? real.waitFor(fn, o) : poll(fn, () => true, o, 'waitFor'))) as typeof vi.waitFor
vi.waitUntil = ((fn: () => unknown, o?: number | object) => (vi.isFakeTimers() ? real.waitUntil(fn, o) : poll(fn, Boolean, o, 'waitUntil'))) as typeof vi.waitUntil

afterAll(() => {
  on = false
  timers.clear()
  Object.assign(globalThis, { setTimeout: real.setTimeout, setInterval: real.setInterval, clearTimeout: real.clearTimeout, clearInterval: real.clearInterval, Date: RealDate })
  performance.now = real.performanceNow
  vi.waitFor = real.waitFor
  vi.waitUntil = real.waitUntil
  for (const f of undo.splice(0)) f()
})
