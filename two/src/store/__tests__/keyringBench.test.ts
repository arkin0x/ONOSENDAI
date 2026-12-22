/**
 * keyringBench.test.ts: what one WALK step costs the keyring, with a key set
 * the size of the owner's (perf findings 2026-12-06, item 6). Skipped unless
 * KEYRING_BENCH=1, so the suite never pays for it:
 *
 *   KEYRING_BENCH=1 KEYRING_BENCH_OUT=/tmp/bench.txt npx vitest run src/store/__tests__/keyringBench.test.ts
 *
 * The key set: 2,000 held keys (70 bought cubes, 430 opened cubes, 1,500 hop
 * boxes, which are not cubes and so never on the keyring), 4,000 place keys
 * from 2,000 places stood on (STOOD_PLACES and about STOOD_MAX), 20 room keys,
 * and the thirteen cubes you stand in. Locks are stored beside every held and
 * place key, as they are after a first session (saveLocks).
 *
 * Each step does what a real one does: the hop holds its box (a new held key)
 * and the scan replaces the cubes you stand in. The time is that of the
 * keyring's update after the step (the 120 ms timer), over a path walked once
 * already, so no lock is derived inside the measured part. A second walk over
 * new ground counts the notifications when the new cubes' locks are derived.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '../../lib/events'
import { memory } from '../../lib/secrets/vault'
import { useCyberspace } from '../useCyberspace'
import { useSecrets, type CurrentKey, type HeldKey } from '../useSecrets'
import { useShards } from '../useShards'
import { noteRoomKey, resetKeyring, startKeyring, useKeyring } from '../useKeyring'

/** The real clock, taken before the fake timers replace performance.now. */
const realNow = performance.now.bind(performance)
const hex = (s: string): string => bytesToHex(sha256(new TextEncoder().encode(s)))
const zero = { x: '0', y: '0', z: '0' }

/** The thirteen cubes around a point, heights 0 to 12, as a scan names them. */
function cubesAt(x: number, y: number, z: number, plane = 0): Array<{ lookupId: string; keyHex: string; height: number }> {
  const out = []
  for (let h = 0; h <= 12; h++) {
    const id = `${plane}:${x >> h},${y >> h},${z >> h}@${h}`
    out.push({ lookupId: hex(`id:${id}`), keyHex: hex(`key:${id}`), height: h })
  }
  return out
}
const currentAt = (x: number, y: number, z: number): Record<string, CurrentKey> => Object.fromEntries(cubesAt(x, y, z).map((c) => [c.lookupId, { keyHex: c.keyHex, height: c.height }]))

function ownerKeys(): Record<string, HeldKey> {
  const keys: Record<string, HeldKey> = {}
  for (let i = 0; i < 2_000; i++) {
    const cube = i < 500
    const source: HeldKey['source'] = i < 70 ? 'cloud' : cube ? 'scan' : 'hop'
    const k: HeldKey = { lookupId: hex(`held-id:${i}`), keyHex: hex(`held-key:${i}`), height: 4 + (i % 12), base: zero, plane: 0, source, at: 1_780_000_000 + i, lock: hex(`held-lock:${i}`), ...(cube ? {} : { heights: { x: 3, y: 5, z: 4 } }) }
    keys[k.lookupId] = k
  }
  return keys
}

/** The places of a walk along x, one every two units, each with its thirteen cube keys, locks stored. */
function standAlong(y: number, n: number, at0: number): void {
  for (let i = 0; i < n; i++) {
    const cubes = cubesAt(2 * i, y, 0)
    memory.record({ id: `0:P${2 * i},${y}`, position: { x: String(2 * i), y: String(y), z: '0' }, plane: 0, keys: cubes.map((c) => c.lookupId), first: at0 + i, at: at0 + i }, cubes.map((c) => ({ ...c, base: zero, plane: 0, lock: hex(`place-lock:${c.keyHex}`) })))
  }
  useSecrets.setState((s) => ({ placesVersion: s.placesVersion + 1, storage: { ...s.storage, places: memory.totals().places } }))
}

let hops = 0
/** One step: the hop holds its box, and the scan replaces the cubes you stand in. */
function step(x: number, y: number): void {
  const box: HeldKey = { lookupId: hex(`hop-id:${hops}`), keyHex: hex(`hop-key:${hops}`), height: 3, heights: { x: 3, y: 0, z: 1 }, base: zero, plane: 0, source: 'hop', at: 1_790_000_000 + hops }
  hops++
  useSecrets.setState((s) => ({ keys: { ...s.keys, [box.lookupId]: box } }))
  useSecrets.getState().setCurrent(currentAt(x, y, 0))
}

const quantile = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]

beforeEach(() => {
  resetKeyring()
  memory.drain()
  useSecrets.setState((s) => ({ storage: { ...s.storage, mode: 'loading', places: 0 } }))
  useSecrets.setState({ keys: {}, current: {} })
  useShards.setState({ mine: [], discovered: {} })
})
afterEach(() => { vi.useRealTimers(); resetKeyring(); memory.drain() })

describe.skipIf(!process.env.KEYRING_BENCH)('keyring per WALK step, owner-sized', () => {
  it('ms per step update, and notifications per step', async () => {
    vi.useFakeTimers()
    const me = useCyberspace.getState().identity.pubkey
    useSecrets.setState({ keys: ownerKeys() })
    for (let i = 0; i < 20; i++) noteRoomKey(me, { lookupId: hex(`room-id:${i}`), keyHex: hex(`room-key:${i}`), doorId: `door${i}`, name: `Room ${i}` })
    // Ten trips of 200 places (STOOD_PLACES in all): about 4,000 distinct place keys of height 1 and up.
    const STEPS = 200
    for (let r = 0; r < 10; r++) standAlong(r * 8_192, 200, r * 1_000)
    startKeyring()
    await vi.advanceTimersByTimeAsync(2_000)
    const size = useKeyring.getState().size
    expect(size).toBeGreaterThan(4_000)

    // Walk once to warm the lock cache, then walk the same path and measure.
    for (let i = 0; i < STEPS; i++) { step(i, 0); await vi.advanceTimersByTimeAsync(200) }
    let notes = 0
    let bumps = 0
    let v = useKeyring.getState().version
    const off = useKeyring.subscribe((s) => { notes++; if (s.version !== v) { bumps++; v = s.version } })
    const ms: number[] = []
    for (let i = 0; i < STEPS; i++) {
      step(i, 0)
      const t0 = realNow()
      vi.advanceTimersByTime(121)
      ms.push(realNow() - t0)
      await vi.advanceTimersByTimeAsync(80)
    }
    off()
    const warm = { notes: notes / STEPS, bumps: bumps / STEPS }
    // What advancing the fake clock costs with nothing to run: the floor under the numbers above.
    const idle: number[] = []
    for (let i = 0; i < STEPS; i++) {
      const t0 = realNow()
      vi.advanceTimersByTime(121)
      idle.push(realNow() - t0)
    }

    // New ground: every step's new cubes have locks to derive.
    notes = 0; bumps = 0; v = useKeyring.getState().version
    const off2 = useKeyring.subscribe((s) => { notes++; if (s.version !== v) { bumps++; v = s.version } })
    const COLD = 60
    for (let i = 0; i < COLD; i++) { step(i, 5_000); await vi.advanceTimersByTimeAsync(600) }
    off2()
    const cold = { notes: notes / COLD, bumps: bumps / COLD }

    const mean = ms.reduce((a, b) => a + b, 0) / ms.length
    const report = [
      `keyring size ${size}, held ${Object.keys(useSecrets.getState().keys).length}`,
      `update per step (walked ground, ${STEPS} steps): mean ${mean.toFixed(3)} ms, median ${quantile(ms, 0.5).toFixed(3)} ms, p95 ${quantile(ms, 0.95).toFixed(3)} ms, max ${Math.max(...ms).toFixed(3)} ms`,
      `fake clock with nothing due: median ${quantile(idle, 0.5).toFixed(3)} ms`,
      `walked ground: ${warm.notes.toFixed(2)} store notifications and ${warm.bumps.toFixed(2)} version bumps per step`,
      `new ground (${COLD} steps): ${cold.notes.toFixed(2)} store notifications and ${cold.bumps.toFixed(2)} version bumps per step`,
    ].map((l) => `[keyring bench] ${l}\n`).join('')
    // The reporter hides a passing test's console: KEYRING_BENCH_OUT names a file to append the numbers to.
    const out = process.env.KEYRING_BENCH_OUT
    if (out) (await import('node:fs')).appendFileSync(out, report)
    else console.log(report)
  }, 300_000)
})
