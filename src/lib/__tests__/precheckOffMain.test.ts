/**
 * precheckOffMain.test.ts - the signatures a bag's opening checks one by one
 * (its referenced objects, kind 33331, and its inline shards, kind 3330) are
 * checked ahead in the kept worker (lib/sigCheck.ts precheck, and relay.ts
 * queryAny with offThread through keepAuthentic), so the main thread compares
 * fields instead of running a Schnorr check apiece: the owner's phone spent
 * about 2.2 s on them arriving in a new area (perf findings of 2026-12-06,
 * fourth diag). Every event is kept or refused exactly as before, a forged
 * one included, and a worker that fails changes nothing.
 *
 * Main-thread time for 300 mixed events is written to $BENCH_OUT when it is
 * set. The stand-in worker answers from the known verdicts, so what is timed
 * is what stays on the main thread: the copy for the post, the marks, and
 * the reader's own checks.
 */

import { appendFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { endKeptWorker, keepAuthentic, precheck } from '../sigCheck'
import { countVerifies, verifyOnce } from '../verifiedSigs'
import { verifiedFresh } from '../foundCache'
import type { NostrEvent } from '../events'

const sk = generateSecretKey()
const hex = (n: number, seed: number): string => Array.from({ length: n }, (_, i) => ((i * 7 + seed * 13) % 16).toString(16)).join('')
const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/** 150 objects (33331) of about 3 KB and 150 shards (3330) of about 1.5 KB, two of them forged. */
function mixed(): { events: NostrEvent[]; forged: Set<string> } {
  const events: NostrEvent[] = []
  for (let i = 0; i < 300; i++) {
    const object = i % 2 === 0
    const t = object
      ? { kind: 33331, created_at: 1_700_000_000 + i, tags: [['d', `obj-${i}`], ['encrypted', 'region']], content: hex(3_000, i) }
      : { kind: 3330, created_at: 1_700_000_000 + i, tags: [['C', hex(64, i)]], content: hex(1_500, i) }
    events.push(fresh(finalizeEvent(t, sk)) as NostrEvent)
  }
  const forged = new Set<string>()
  for (const i of [17, 222]) {
    events[i] = { ...events[i], content: `${events[i].content.slice(0, -1)}0` === events[i].content ? `${events[i].content.slice(0, -1)}1` : `${events[i].content.slice(0, -1)}0` }
    forged.add(events[i].id)
  }
  return { events, forged }
}

const realWorker = (globalThis as { Worker?: unknown }).Worker
/** Answers as workers/sig.worker.ts does, from verdicts known beforehand, at once: posting copies the request, as a browser does. */
function standInWorker(forged: ReadonlySet<string>, fail = false): unknown {
  return class {
    onmessage: ((m: { data: { bad: string[]; seq?: number } }) => void) | null = null
    onerror: (() => void) | null = null
    postMessage(request: { events: NostrEvent[]; seq?: number }): void {
      const copy = structuredClone(request)
      void Promise.resolve().then(() => {
        if (fail) { this.onerror?.(); return }
        this.onmessage?.({ data: { bad: copy.events.filter((e) => forged.has(e.id)).map((e) => e.id), seq: copy.seq } })
      })
    }
    terminate(): void {}
  }
}

function note(line: string): void {
  const out = process.env.BENCH_OUT
  if (out) appendFileSync(out, `${line}\n`)
}

beforeEach(() => endKeptWorker())
afterEach(() => { endKeptWorker(); (globalThis as { Worker?: unknown }).Worker = realWorker })

describe('a bag opening\'s signatures checked ahead in the worker', () => {
  it('the reader\'s own checks are comparisons, with the same verdicts, and far less main-thread time', async () => {
    // Before: every check on the main thread (each object a fresh copy, as a relay or a store hands it over).
    const before = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = undefined
    const countBefore = countVerifies()
    countBefore.take()
    let t = performance.now()
    const verdictsBefore = before.events.map((e) => verifyOnce(fresh(e)))
    const beforeMs = performance.now() - t
    const statsBefore = [...countBefore.take().values()].reduce((a, k) => ({ schnorr: a.schnorr + k.schnorr, compared: a.compared + k.compared }), { schnorr: 0, compared: 0 })

    // Now: a fresh set (none of it remembered), checked ahead, then read as the opening reads it.
    const after = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = standInWorker(after.forged)
    const countAfter = countVerifies()
    countAfter.take()
    const copies = after.events.map((e) => fresh(e))
    t = performance.now()
    await precheck(copies)
    const verdictsAfter = copies.map((e) => verifyOnce(e))
    const afterMs = performance.now() - t
    const statsAfter = [...countAfter.take().values()].reduce((a, k) => ({ schnorr: a.schnorr + k.schnorr, compared: a.compared + k.compared }), { schnorr: 0, compared: 0 })

    expect(verdictsBefore.filter((v) => !v)).toHaveLength(2)
    expect(verdictsAfter).toEqual(verdictsBefore)
    expect(statsBefore.schnorr).toBe(300)
    // Only the two forged ones are checked in full on the main thread, and refused there.
    expect(statsAfter.schnorr).toBe(2)
    expect(statsAfter.compared).toBe(298)
    note(`[precheck] 300 mixed 33331 and 3330: main thread ${beforeMs.toFixed(0)} ms before (300 Schnorr checks), ${afterMs.toFixed(1)} ms now (${statsAfter.compared} compared, ${statsAfter.schnorr} Schnorr: the forged ones)`)
    expect(afterMs).toBeLessThan(beforeMs)
  })

  it('a stored row\'s fresh copies (verifiedFresh) pass and fail as before', async () => {
    const { events, forged } = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = standInWorker(forged)
    await precheck(events)
    for (const e of events) expect(verifiedFresh(e)).toBe(!forged.has(e.id))
    // Changed after the check: compared against the fields that were checked, and refused.
    const changed = { ...events[0], content: 'not what was signed' }
    expect(verifiedFresh(changed)).toBe(false)
  })

  it('a worker that fails marks nothing: every check is made in full by the reader, with the same verdicts', async () => {
    const { events, forged } = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = standInWorker(forged, true)
    await precheck(events)
    const count = countVerifies()
    count.take()
    for (const e of events) expect(verifyOnce(e)).toBe(!forged.has(e.id))
    const schnorr = [...count.take().values()].reduce((a, k) => a + k.schnorr, 0)
    expect(schnorr).toBe(300)
  })

  it('keepAuthentic for a reference read: every relay answer kept to what holds, however few, and the readers\' checks are comparisons', async () => {
    const { events, forged } = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = standInWorker(forged)
    const few = events.slice(10, 20)
    const kept = await keepAuthentic(few, { workerFrom: 1, keepBodies: true })
    expect(kept.map((e) => e.id)).toEqual(few.filter((e) => !forged.has(e.id)).map((e) => e.id))
    const count = countVerifies()
    count.take()
    for (const e of kept) expect(verifyOnce(fresh(e))).toBe(true)
    const all = [...count.take().values()].reduce((a, k) => ({ schnorr: a.schnorr + k.schnorr, compared: a.compared + k.compared }), { schnorr: 0, compared: 0 })
    expect(all).toEqual({ schnorr: 0, compared: kept.length })
  })
})

describe('precheck never holds a bag opening long, and marks nothing on the objects', () => {
  /** A worker that takes `ms` to answer, the verdicts known beforehand. */
  function slowWorker(forged: ReadonlySet<string>, ms: number): unknown {
    return class {
      onmessage: ((m: { data: { bad: string[]; seq?: number } }) => void) | null = null
      onerror: (() => void) | null = null
      postMessage(request: { events: NostrEvent[]; seq?: number }): void {
        setTimeout(() => this.onmessage?.({ data: { bad: request.events.filter((e) => forged.has(e.id)).map((e) => e.id), seq: request.seq } }), ms)
      }
      terminate(): void {}
    }
  }

  it('gives up after its own short wait, leaving every check to the reader in full', async () => {
    const { events, forged } = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = slowWorker(forged, 200)
    const t = performance.now()
    await precheck(events, 30)
    expect(performance.now() - t).toBeLessThan(150)
    const count = countVerifies()
    count.take()
    for (const e of events) expect(verifyOnce(e)).toBe(!forged.has(e.id))
    expect([...count.take().values()].reduce((a, k) => a + k.schnorr, 0)).toBe(300)
  })

  it('does not queue behind a long worker queue: nothing is posted', async () => {
    const { events, forged } = mixed()
    let posted = 0
    ;(globalThis as { Worker?: unknown }).Worker = class {
      onmessage: unknown = null
      onerror: unknown = null
      postMessage(): void { posted++ }
      terminate(): void {}
    }
    // A catch-up's page of 1,000 queued and not yet answered.
    void keepAuthentic(Array.from({ length: 1_000 }, (_, i) => events[i % events.length]))
    expect(posted).toBe(1)
    await precheck(events.filter((e) => !forged.has(e.id)), 30)
    expect(posted).toBe(1)
  })

  it('marks no verified flag on the objects it checked', async () => {
    const { events, forged } = mixed()
    ;(globalThis as { Worker?: unknown }).Worker = standInWorker(forged)
    await precheck(events)
    for (const e of events) expect(Object.getOwnPropertySymbols(e)).toEqual([])
    // Changed after the check: compared with the fields that were checked, and refused.
    const good = events.find((e) => !forged.has(e.id))!
    good.content = 'changed after the check'
    expect(verifyOnce(good)).toBe(false)
  })
})
