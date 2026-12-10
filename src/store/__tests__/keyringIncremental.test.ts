/**
 * keyringIncremental.test.ts: the keyring kept up to date in place (perf
 * findings 2026-12-06, item 6) gives what a whole rebuild gives, after any
 * sequence of steps.
 *
 * Random walks: steps of one, jumps that change the tall cubes, plane
 * switches, scans that skip heights, a hop box held every step, cube keys
 * held and forgotten (some the same key as a cube you stand in), rooms
 * opened, places stood on and forgotten, locks stored beside their keys (the
 * real saveLocks, two seconds later), and derivation left half done between
 * steps. After every step the index and the keys still waiting are compared
 * with a whole rebuild against the same lock cache; at the end, and now and
 * then, everything is derived and compared with an index built from nothing.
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
import { indexKeyring, LockCache, type CarriedKey, type KeyringLock } from '../../lib/keyringLocks'
import { lockOfHex } from '../../lib/locks'
import { memory } from '../../lib/secrets/vault'
import { useCyberspace } from '../useCyberspace'
import { useSecrets, type CurrentKey, type HeldKey } from '../useSecrets'
import { useShards } from '../useShards'
import { STOOD_EVERY_MS, carriedKeys, keyringSnapshot, keyringWasWhole, keyringWholePlan, noteRoomKey, rebuildKeyringNow, resetKeyring, setKeyringClock, setKeyringMax, startKeyring, useKeyring } from '../useKeyring'

const hex = (s: string): string => bytesToHex(sha256(new TextEncoder().encode(s)))
const zero = { x: '0', y: '0', z: '0' }
const locks = new Map<string, string>()
const realLock = (keyHex: string): string | undefined => {
  if (!locks.has(keyHex)) locks.set(keyHex, lockOfHex(keyHex)?.pubkey ?? '')
  return locks.get(keyHex) || undefined
}

/** A small seeded generator (mulberry32), so a failing walk can be walked again. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Pos { x: number; y: number; z: number; plane: 0 | 1 }
/** The cubes around a point, heights 0 to 12 (less those `skip` names), as a scan names them. */
function cubesAt(p: Pos, skip: ReadonlySet<number> = new Set()): Array<{ lookupId: string; keyHex: string; height: number }> {
  const out = []
  for (let h = 0; h <= 12; h++) {
    if (skip.has(h)) continue
    const id = `${p.plane}:${Math.floor(p.x / 2 ** h)},${Math.floor(p.y / 2 ** h)},${Math.floor(p.z / 2 ** h)}@${h}`
    out.push({ lookupId: hex(`id:${id}`), keyHex: hex(`key:${id}`), height: h })
  }
  return out
}

const entries = (m: Map<string, KeyringLock>): Array<[string, CarriedKey]> => [...m].map(([pubkey, e]): [string, CarriedKey] => [pubkey, e.key]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
const settle = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }

/** Let any update that is due run, then compare with a whole rebuild against the same lock cache. */
async function expectSameAsRebuild(label: string): Promise<void> {
  for (let i = 0; i < 20 && keyringSnapshot().due; i++) await settle(121)
  const snap = keyringSnapshot()
  expect(snap.due, label).toBe(false)
  const plan = keyringWholePlan()
  expect(entries(snap.byLock), label).toEqual(entries(plan.byLock))
  expect(snap.pending.map((k) => k.keyHex), label).toEqual(plan.todo.map((k) => k.keyHex))
  expect(useKeyring.getState().size, label).toBe(snap.byLock.size)
  expect(useKeyring.getState().pending, label).toBe(snap.pending.length)
}

/** Derive everything and compare with an index built from nothing, with a cache of its own. */
async function expectSameWhenDerived(label: string, max: number): Promise<void> {
  rebuildKeyringNow()
  const fresh = indexKeyring(carriedKeys(), new LockCache(), Infinity, max)
  expect(fresh.pending, label).toBe(0)
  expect(entries(keyringSnapshot().byLock), label).toEqual(entries(fresh.byLock))
}

beforeEach(() => {
  resetKeyring()
  memory.drain()
  useSecrets.setState((s) => ({ storage: { ...s.storage, mode: 'loading', places: 0 } }))
  useSecrets.setState({ keys: {}, current: {} })
  useShards.setState({ mine: [], discovered: {} })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); resetKeyring(); memory.drain() })

/** One random walk of `steps` steps, checked at every step. */
async function walk(seed: number, steps: number, max?: number): Promise<{ whole: number; seen: Record<string, number> }> {
  vi.useFakeTimers()
  const r = rng(seed)
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
  // A slice "takes" seven milliseconds a lock (one a slice), so derivation is often left half done between steps.
  let t = 0
  setKeyringClock(() => (t += 7))
  if (max !== undefined) setKeyringMax(max)
  const me = useCyberspace.getState().identity.pubkey
  let pos: Pos = { x: 1_000, y: 2_000, z: 3_000, plane: 0 }
  let skip = new Set<number>()
  let hops = 0
  let places = 0
  const kept: Array<{ id: string; at: number; p: Pos }> = []
  const record = (id: string, p: Pos, at: number, lockAll: boolean): void => {
    const cubes = cubesAt(p)
    memory.record({ id, position: { x: String(p.x), y: String(p.y), z: String(p.z) }, plane: p.plane, keys: cubes.map((c) => c.lookupId), first: at, at }, cubes.map((c) => ({ ...c, base: zero, plane: p.plane, ...(lockAll || r() < 0.5 ? { lock: realLock(c.keyHex) } : {}) })))
  }
  let wholeSeen = 0
  // What the walk went through, so a walk that never reached a case cannot pass for one that did.
  const seen: Record<string, number> = { pending: 0, held: 0, here: 0, stood: 0, room: 0, storedOnHeld: 0 }
  /** Cubes held with no lock beside them: the keyring stores theirs (saveLocks), which replaces the row. */
  const heldBare = new Set<string>()
  const recent: string[] = []
  const scan = (): void => {
    const current: Record<string, CurrentKey> = {}
    for (const c of cubesAt(pos, skip)) current[c.lookupId] = { keyHex: c.keyHex, height: c.height }
    useSecrets.getState().setCurrent(current)
  }
  const hold = (k: HeldKey): void => useSecrets.setState((s) => ({ keys: { ...s.keys, [k.lookupId]: k } }))

  startKeyring()
  scan()
  await settle(500)
  for (let i = 0; i < steps; i++) {
    const roll = r()
    if (roll < 0.55) {
      const axis = pick(['x', 'y', 'z'] as const)
      pos = { ...pos, [axis]: pos[axis] + (r() < 0.5 ? -1 : 1) }
    } else if (roll < 0.65) {
      const axis = pick(['x', 'y', 'z'] as const)
      pos = { ...pos, [axis]: Math.max(0, pos[axis] + (r() < 0.5 ? -1 : 1) * 2 ** Math.floor(r() * 15)) }
    } else if (roll < 0.7) {
      pos = { ...pos, plane: pos.plane === 0 ? 1 : 0 }
    } else if (roll < 0.75) {
      skip = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter(() => r() < 0.3))
    } else if (roll < 0.8) {
      skip = new Set()
    }
    // Every step is a hop, and a hop holds its box: no cube, so never on the keyring.
    hold({ lookupId: hex(`box-id:${seed}:${hops}`), keyHex: hex(`box-key:${seed}:${hops}`), height: 4, heights: { x: 4, y: 1, z: 2 }, base: zero, plane: pos.plane, source: 'hop', at: 1_790_000_000 + hops })
    hops++
    const extra = r()
    if (extra < 0.08) {
      // A cube held: sometimes the very key of a cube you stand in, sometimes a new one.
      const c = r() < 0.5 ? pick(cubesAt(pos).slice(1)) : { lookupId: hex(`held-id:${seed}:${i}`), keyHex: hex(`held-key:${seed}:${i}`), height: 1 + Math.floor(r() * 12) }
      const stored = r() < 0.3
      if (!stored && !useSecrets.getState().keys[c.lookupId]) heldBare.add(c.lookupId)
      hold({ lookupId: c.lookupId, keyHex: c.keyHex, height: c.height, base: zero, plane: pos.plane, source: pick(['scan', 'scanmode', 'cloud'] as const), at: 1_790_000_000 + Math.floor(r() * 100_000), ...(stored ? { lock: realLock(c.keyHex) } : {}) })
    } else if (extra < 0.1) {
      // A burst of cubes held at once (LOOT holds the cubes around where a hop lands), most still to derive at the next step.
      const burst: Record<string, HeldKey> = {}
      for (let j = 0; j < 15; j++) {
        const id = hex(`burst-id:${seed}:${i}:${j}`)
        burst[id] = { lookupId: id, keyHex: hex(`burst-key:${seed}:${i}:${j}`), height: 1 + (j % 12), base: zero, plane: pos.plane, source: 'hop', at: 1_790_000_000 + i }
        recent.push(id)
      }
      useSecrets.setState((s) => ({ keys: { ...s.keys, ...burst } }))
    } else if (extra < 0.14 && recent.length > 0) {
      // Some of them forgotten again, perhaps before their locks were derived.
      const gone = new Set(recent.splice(0, 1 + Math.floor(r() * 10)))
      useSecrets.setState((s) => ({ keys: Object.fromEntries(Object.entries(s.keys).filter(([id]) => !gone.has(id))) }))
    } else if (extra < 0.16) {
      const ids = Object.keys(useSecrets.getState().keys)
      if (ids.length > 0) {
        const gone = pick(ids)
        useSecrets.setState((s) => { const keys = { ...s.keys }; delete keys[gone]; return { keys } })
      }
    } else if (extra < 0.18) {
      noteRoomKey(me, { lookupId: hex(`room-id:${seed}:${i}`), keyHex: hex(`room-key:${seed}:${i}`), doorId: `door${i}`, name: `Room ${i}` })
    } else if (extra < 0.3) {
      // Stood here: the place is kept now, its keys read with the next read of places (at most once a minute).
      const id = `${pos.plane}:P${places++}`
      record(id, pos, 10 * i, false)
      kept.push({ id, at: 10 * i, p: pos })
      useSecrets.setState((s) => ({ placesVersion: s.placesVersion + 1, storage: { ...s.storage, places: memory.totals().places } }))
      if (r() < 0.3) await settle(STOOD_EVERY_MS)
    } else if (extra < 0.32 && places > 0) {
      await useSecrets.getState().forgetPlace(`${pos.plane}:P${Math.floor(r() * places)}`)
    } else if (extra < 0.35 && kept.length > 0) {
      // A place whose locks were stored since it was read: the same keys, now each with its lock.
      const k = pick(kept)
      memory.forget(k.id)
      record(k.id, k.p, k.at, true)
      useSecrets.setState((s) => ({ placesVersion: s.placesVersion + 1 }))
      await settle(STOOD_EVERY_MS)
    }
    scan()
    await settle(pick([121, 121, 140, 300, 2_100]))
    await expectSameAsRebuild(`seed ${seed}, step ${i}`)
    if (keyringWasWhole()) wholeSeen++
    const snap = keyringSnapshot()
    if (snap.pending.length > 0) seen.pending++
    const kinds = new Set([...snap.byLock.values()].map((e) => (e.key.kind === 'room' ? 'room' : e.key.from)))
    for (const k of kinds) seen[k]++
    if ([...heldBare].some((id) => useSecrets.getState().keys[id]?.lock)) seen.storedOnHeld++
    if (i % 40 === 39) await expectSameWhenDerived(`seed ${seed}, step ${i}, derived`, max ?? Infinity)
  }
  await expectSameWhenDerived(`seed ${seed}, end`, max ?? Infinity)
  return { whole: wholeSeen, seen }
}

describe('the keyring kept in place matches a whole rebuild', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`random walk, seed ${seed}`, async () => {
      const { seen } = await walk(seed, 250)
      for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0)
    }, 120_000)
  }

  it('over the cap (rebuilt whole) and back under it', async () => {
    // A cap the walk crosses both ways: the index is rebuilt whole while over it, kept in place again under it.
    const { whole } = await walk(7, 160, 40)
    expect(whole).toBeGreaterThan(0)
  }, 120_000)
})

describe('what a step costs the subscribers', () => {
  it('a step over ground already stood on, its locks known, notifies nobody and keeps every entry', async () => {
    vi.useFakeTimers()
    const path: Pos[] = Array.from({ length: 30 }, (_, i) => ({ x: 4_000 + i, y: 50, z: 70, plane: 0 }))
    path.forEach((p, i) => {
      const cubes = cubesAt(p)
      memory.record({ id: `0:Q${i}`, position: { x: String(p.x), y: String(p.y), z: String(p.z) }, plane: 0, keys: cubes.map((c) => c.lookupId), first: i, at: i }, cubes.map((c) => ({ ...c, base: zero, plane: 0, lock: realLock(c.keyHex) })))
    })
    useSecrets.setState((s) => ({ placesVersion: s.placesVersion + 1, storage: { ...s.storage, places: memory.totals().places } }))
    const scan = (p: Pos): void => useSecrets.getState().setCurrent(Object.fromEntries(cubesAt(p).map((c) => [c.lookupId, { keyHex: c.keyHex, height: c.height }])))
    startKeyring()
    scan(path[0])
    await settle(1_000)
    const before = keyringSnapshot().byLock
    let notes = 0
    const off = useKeyring.subscribe(() => { notes++ })
    for (const p of path.slice(1)) { scan(p); await settle(200) }
    off()
    expect(notes).toBe(0)
    const after = keyringSnapshot().byLock
    // The cubes you stand in took over their places' entries and gave them back: every other entry is the very same object.
    const here = new Set(Object.values(useSecrets.getState().current).map((c) => lockOfHex(c.keyHex)?.pubkey))
    for (const [pubkey, e] of before) if (!here.has(pubkey) && e.key.kind === 'region' && e.key.from !== 'here') expect(after.get(pubkey)).toBe(e)
  })

  it('a step onto new ground bumps the version once, when the new cubes are derived', async () => {
    vi.useFakeTimers()
    const scan = (p: Pos): void => useSecrets.getState().setCurrent(Object.fromEntries(cubesAt(p).map((c) => [c.lookupId, { keyHex: c.keyHex, height: c.height }])))
    startKeyring()
    scan({ x: 0, y: 9_000, z: 0, plane: 0 })
    await settle(1_000)
    let bumps = 0
    let v = useKeyring.getState().version
    const off = useKeyring.subscribe((s) => { if (s.version !== v) { bumps++; v = s.version } })
    let changedSteps = 0
    for (let i = 1; i <= 16; i++) {
      const was = useSecrets.getState().current
      scan({ x: i, y: 9_000, z: 0, plane: 0 })
      const now = useSecrets.getState().current
      if (Object.entries(now).some(([id, k]) => k.height >= 1 && !was[id])) changedSteps++
      await settle(600)
    }
    off()
    expect(changedSteps).toBeGreaterThan(0)
    expect(bumps).toBe(changedSteps)
  })
})
