/**
 * namingPage.test.ts - a builder key's naming walk read thinned, off the main
 * thread (lib/terrain/namingPage.ts, namingPageClient.ts,
 * workers/namingPage.worker.ts), comes to exactly what it came to with every
 * action parsed on the main thread: the same statuses, the same namings kept,
 * the same walks (cursors, floors, caps), the same questions asked. And what
 * reaches the main thread of a page is counted, before and after.
 *
 * The relay here hands over frames as a socket would; the old asker reads
 * them as nostr-tools and lib/relay.ts askOne do (parsed, held to the filter,
 * each id once), the new one through askThinned. No network.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { bytesToHex } from 'nostr-tools/utils'
import { matchFilters, type Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'

const relay = vi.hoisted(() => ({ frames: (_f: unknown): string[] => [], trouble: null as string | null, asked: [] as unknown[], unverified: 0 }))

vi.mock('../relay', () => ({
  queryAnyFrames: vi.fn(async (_relays: string[], f: Filter) => {
    relay.asked.push(f)
    return { answers: relay.trouble ? [] : [{ url: 'wss://relay.test/', events: [], frames: relay.frames(f) }], trouble: relay.trouble }
  }),
  queryAnyUnverified: vi.fn(async (_relays: string[], f: Filter) => {
    relay.asked.push(f)
    relay.unverified++
    return { events: relay.trouble ? [] : asNostrToolsReads(relay.frames(f), f), trouble: relay.trouble }
  }),
}))

import { IN_GAME_KEY_CHECKS, KeyChecks, NAMING_PAGE, type AskRelay } from '../terrain/builderStatus'
import { thinAction, thinFrames } from '../terrain/namingPage'
import { NAMING_WORKER_IDLE_MS, askThinned, endNamingWorker, thinOffThread } from '../terrain/namingPageClient'
import type { NamingPageRequest, NamingPageResponse } from '../../workers/namingPage.worker'

/** One relay's frames read as nostr-tools reads them and lib/relay.ts askOne keeps them: what the walk was handed before. */
function asNostrToolsReads(frames: string[], f: Filter): NostrEvent[] {
  const kept = new Map<string, NostrEvent>()
  for (const frame of frames) {
    try {
      const data = JSON.parse(frame) as unknown[]
      if (data[0] !== 'EVENT') continue
      const e = data[2] as NostrEvent
      if (!matchFilters([f], e)) continue
      if (!kept.has(e.id)) kept.set(e.id, e)
    } catch { /* dropped, as nostr-tools drops it */ }
  }
  return [...kept.values()]
}

const hex = (n: number): string => bytesToHex(crypto.getRandomValues(new Uint8Array(n)))
const T0 = 1_797_000_000

/**
 * A movement action shaped like a real hop (lib/events.ts hopTemplate): its
 * tags in that order, `mp` the openings (`mpChars` hex: about 7,600 in a real
 * one). Signed when it names or retires a key (the walk checks those); the
 * rest carry a made-up id and signature, which nothing reads.
 */
function action(sk: Uint8Array, at: number, extra: string[][] = [], mpChars = 64): NostrEvent {
  const tags = [['A', 'hop'], ['e', 'a'.repeat(64), '', 'genesis'], ['e', hex(32), '', 'previous'], ['c', hex(32)], ['proof', hex(32)], ['mn', hex(8)], ['mp', hex(mpChars / 2)], ['S', '1'], ['X', '2'], ['Y', '3'], ['Z', '4'], ...extra]
  if (extra.length) return JSON.parse(JSON.stringify(finalizeEvent({ kind: 3333, created_at: at, tags, content: '' }, sk))) as NostrEvent
  return { id: hex(32), pubkey: getPublicKey(sk), created_at: at, kind: 3333, tags, content: '', sig: hex(64) }
}

/** A relay over `held` answering as the canonical one does (newest first, at most 500), as frames; `junk` sent in every answer too. */
function framesOver(held: NostrEvent[], junk: string[] = []): (f: unknown) => string[] {
  const frameOf = new Map<string, string>()
  return (fu) => {
    const f = fu as Filter
    const got = held.filter((e) => matchFilters([{ ...f, limit: undefined }], e))
      .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
      .slice(0, Math.min(NAMING_PAGE, f.limit ?? NAMING_PAGE))
    const frames = got.map((e) => {
      let s = frameOf.get(e.id)
      if (!s) { s = JSON.stringify(['EVENT', 'sub:1', e]); frameOf.set(e.id, s) }
      return s
    })
    // Junk at the front and a repeat of the first at the end: dropped either way.
    return [...junk, ...frames, ...(frames.length ? [frames[0]] : [])]
  }
}

const verify = (e: NostrEvent): boolean => verifyEvent(e as never)

/** Everything a KeyChecks keeps between checks, for comparing two of them. */
function insides(c: KeyChecks): unknown {
  const o = c as unknown as Record<string, Map<string, unknown>>
  return { named: [...o.named], walks: [...o.walks], deepUnknown: [...o.deepUnknown], caughtUpAt: [...o.caughtUpAt] }
}

interface Step { author: string; keys: string[]; hints?: Map<string, number>; at: number; held: NostrEvent[] }

/** The same checks through the old asker and the new: every status, every question and everything kept, compared. */
async function sameBothWays(steps: Step[], junk: string[] = []): Promise<Array<Map<string, string>>> {
  const run = async (thinned: boolean): Promise<{ out: unknown[]; asked: unknown[]; insides: unknown }> => {
    let now = 1_000_000
    let nowS = T0
    const checks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify, now: () => now, nowS: () => nowS })
    const out: unknown[] = []
    relay.asked = []
    for (const s of steps) {
      now = 1_000_000 + (s.at - T0) * 1000
      nowS = s.at
      relay.frames = framesOver(s.held, junk)
      const old: AskRelay = async (f) => { relay.asked.push(f); return { events: asNostrToolsReads(relay.frames(f), f), trouble: null } }
      const skipped = new Set<string>()
      const got = await checks.status(thinned ? askThinned(['wss://relay.test/'], s.author) : old, s.author, s.keys, s.hints, skipped)
      out.push([[...got], [...skipped]])
    }
    return { out, asked: relay.asked, insides: insides(checks) }
  }
  const before = await run(false)
  const after = await run(true)
  expect(after.out).toEqual(before.out)
  expect(after.asked).toEqual(before.asked)
  expect(after.insides).toEqual(before.insides)
  return (before.out as Array<[Array<[string, string]>, string[]]>).map(([m]) => new Map(m))
}

afterEach(() => {
  relay.trouble = null
  relay.unverified = 0
})

describe('the naming walk, read thinned, comes to the same', () => {
  it('a long chain past every page: namings in the pages, one near first use, a retirement by name, a forged naming, a key named later; caps and cursors the same', { timeout: 60_000 }, async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const [k1, k2, k3, k4, k5, k6] = Array.from({ length: 6 }, () => getPublicKey(generateSecretKey()))
    // 12,000 actions, three to a second, so pages end inside a second (the floor's ids).
    const at = (i: number): number => T0 - 10_000 + Math.floor(i / 3)
    const held: NostrEvent[] = []
    for (let i = 0; i < 12_000; i++) {
      const extra = i === 500 ? [['builder', k2]] : i === 11_700 ? [['builder', k1]] : i === 11_000 ? [['builder', k4]] : i === 11_500 ? [['builder-retire', k4]] : i === 150 ? [['builder-retire', 'all'], ['R', 'all']] : []
      held.push(action(sk, at(i), extra))
    }
    // A naming of k5 under a signature that does not hold.
    const forged = action(sk, at(11_900), [['builder', k5]])
    held.push({ ...forged, sig: 'f'.repeat(128) })
    // Someone else's actions and other kinds, answered alongside (a loose relay): held to the filter either way.
    const other = action(generateSecretKey(), at(11_950), [['builder', k6]])
    const junk = [JSON.stringify(['EVENT', 'sub:1', other]), JSON.stringify(['EVENT', 'sub:1', { ...action(sk, at(11_960)), kind: 1 }]), '["EVENT","sub:1",{not json', JSON.stringify(['NOTICE', 'hi'])]
    const later = [...held, action(sk, T0 + 30, [['builder', k3]]), ...Array.from({ length: 40 }, (_, i) => action(sk, T0 + 31 + i))]
    const statuses = await sameBothWays([
      { author, keys: [k1, k2, k3, k4, k5], hints: new Map([[k2, at(500) + 30]]), at: T0 },
      // A minute on: from what was kept.
      { author, keys: [k3, k6], at: T0 + 60, held },
      // Past ten minutes: brought up to date, and k3's naming since is found.
      { author, keys: [k3], at: T0 + 11 * 60, held: later },
    ].map((s) => ({ held, ...s })), junk)
    // What they came to, so the comparison is not of two empty answers.
    expect(statuses[0].get(k1)).toBe('valid')
    expect(statuses[0].get(k2)).toBe('valid')
    expect(statuses[0].get(k4)).toBe('void')
    expect(statuses[0].get(k5)).toBeUndefined()
    expect(statuses[2].get(k3)).toBe('valid')
  })

  it('a short chain read to its start: a key never named is void, one named valid', async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const [named, never] = [getPublicKey(generateSecretKey()), getPublicKey(generateSecretKey())]
    const held = Array.from({ length: 700 }, (_, i) => action(sk, T0 - 1000 + Math.floor(i / 2), i === 20 ? [['builder', named]] : []))
    const statuses = await sameBothWays([{ author, keys: [named, never], at: T0, held }])
    expect(statuses[0].get(named)).toBe('valid')
    expect(statuses[0].get(never)).toBe('void')
  })

  it('a naming with the b index tag far past the pages: found by one #b filter either way, and a b alone names nothing (cyberspace #142)', { timeout: 60_000 }, async () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const [indexed, bOnly] = [getPublicKey(generateSecretKey()), getPublicKey(generateSecretKey())]
    // Oldest first: the naming with b at the very start, a b alone for the other key, then 12,000 moves (past the 10,000 the pages read).
    const held = Array.from({ length: 12_002 }, (_, i) => action(sk, T0 - 20_000 + i, i === 1 ? [['builder', indexed], ['b', indexed]] : i === 2 ? [['b', bOnly]] : []))
    const statuses = await sameBothWays([{ author, keys: [indexed], at: T0, held }])
    expect(statuses[0].get(indexed)).toBe('valid')
    const asked = relay.asked as Filter[]
    expect(asked.filter((f) => (f as Record<string, unknown>)['#b'])).toHaveLength(1)
    expect(asked.filter((f) => f.limit === NAMING_PAGE && !(f as Record<string, unknown>)['#b'])).toHaveLength(0)
    const bAlone = await sameBothWays([{ author, keys: [bOnly], at: T0, held: held.slice(0, 300) }])
    expect(bAlone[0].get(bOnly)).toBe('void')
  })

  it('a relay in trouble is trouble either way, and a key\'s own layers are still asked as before', async () => {
    const author = getPublicKey(generateSecretKey())
    relay.trouble = 'unreachable'
    const ask = askThinned(['wss://relay.test/'], author)
    expect(await ask({ kinds: [3333], authors: [author], limit: 500 })).toEqual({ events: [], trouble: 'unreachable' })
    relay.trouble = null
    relay.frames = () => []
    await ask({ kinds: [33339], authors: [author], limit: 100 })
    expect(relay.unverified).toBe(1)
  })
})

describe('what is kept whole is what the walk decides on', () => {
  it('namingPage.ts\'s test is builderStatus.ts\'s, word for word, for the same kind', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const read = (f: string): string => fs.readFileSync(path.resolve(__dirname, '../terrain', f), 'utf8')
    const body = (src: string): string => /function namesOrRetires\(e: NostrEvent\): boolean \{\n([^]*?)\n\}/.exec(src)![1]
    const kind = (src: string): string => /^const ACTION = (\d+)$/m.exec(src)![1]
    expect(body(read('namingPage.ts'))).toBe(body(read('builderStatus.ts')))
    expect(kind(read('namingPage.ts'))).toBe(kind(read('builderStatus.ts')))
    expect(kind(read('namingPage.ts'))).toBe('3333')
    // builderStatus.ts's walk takes an action only by the author, of that kind, naming or retiring a key (`own`).
    expect(read('builderStatus.ts')).toContain('if (e.pubkey === author && e.kind === ACTION && namesOrRetires(e) && verify(e)) kept.push(slim(e))')
  })

  it('kept whole: by the author, a movement action, with a builder or builder-retire tag; anything else only as id and time', () => {
    const author = 'a'.repeat(64)
    const base = { id: 'e'.repeat(64), pubkey: author, created_at: T0, kind: 3333, content: '', sig: 'f'.repeat(128) }
    const cases: Array<[string, unknown, boolean]> = [
      ['a naming', { ...base, tags: [['A', 'hop'], ['builder', 'k']] }, true],
      ['a retirement', { ...base, tags: [['builder-retire', 'k'], ['R', 'k']] }, true],
      ['an `all`', { ...base, tags: [['builder-retire', 'all']] }, true],
      ['a bare tag name', { ...base, tags: [['builder']] }, true],
      ['an R tag alone', { ...base, tags: [['R', 'k']] }, false],
      ['a naming with its b', { ...base, tags: [['A', 'hop'], ['builder', 'k'], ['b', 'k']] }, true],
      ['a b tag alone', { ...base, tags: [['b', 'k']] }, false],
      ['a near name', { ...base, tags: [['builders', 'k'], ['Builder', 'k']] }, false],
      ['no tags', { ...base, tags: [] }, false],
      ['tags not a list', { ...base, tags: 'builder' }, false],
      ['a tag not a list', { ...base, tags: ['builder', 'k'] }, false],
      ['someone else\'s', { ...base, pubkey: 'b'.repeat(64), tags: [['builder', 'k']] }, false],
      ['another kind', { ...base, kind: 1, tags: [['builder', 'k']] }, false],
    ]
    for (const [what, e, whole] of cases) {
      const got = thinAction(e as NostrEvent, author)
      expect([what, got === e]).toEqual([what, whole])
      if (!whole) expect([what, got]).toEqual([what, { id: base.id, created_at: T0 }])
    }
  })
})

describe('the page in the worker', () => {
  /** The real worker's onmessage, loaded once with a stand-in `self`. */
  let workerOnMessage: (m: { data: NamingPageRequest }) => void
  let reply: (a: NamingPageResponse) => void = () => {}
  beforeAll(async () => {
    const self: { onmessage?: (m: { data: NamingPageRequest }) => void; postMessage: (a: NamingPageResponse) => void } = { postMessage: (a) => reply(a) }
    vi.stubGlobal('self', self)
    await import('../../workers/namingPage.worker')
    workerOnMessage = self.onmessage!
  })
  const realWorker = (globalThis as { Worker?: unknown }).Worker
  afterEach(() => {
    endNamingWorker()
    ;(globalThis as { Worker?: unknown }).Worker = realWorker
    vi.useRealTimers()
  })
  /** A Worker that runs workers/namingPage.worker.ts in this thread, a turn later (or never, or failing), through a structured clone as postMessage does. */
  function runsTheWorker(log: string[], mode: 'answers' | 'silent' | 'fails' | 'unreadable' = 'answers'): void {
    ;(globalThis as { Worker?: unknown }).Worker = class {
      onmessage: ((m: { data: NamingPageResponse }) => void) | null = null
      onerror: (() => void) | null = null
      onmessageerror: (() => void) | null = null
      constructor() { log.push('made') }
      postMessage(request: NamingPageRequest): void {
        log.push(`asked ${request.frames.flat().length}`)
        if (mode === 'silent') return
        setTimeout(() => {
          if (mode === 'fails') { this.onerror?.(); return }
          if (mode === 'unreadable') { this.onmessageerror?.(); return }
          reply = (a) => this.onmessage?.({ data: structuredClone(a) })
          workerOnMessage({ data: structuredClone(request) })
        }, 0)
      }
      terminate(): void { log.push('ended') }
    }
  }
  const sk = generateSecretKey()
  const author = getPublicKey(sk)
  const page = Array.from({ length: 50 }, (_, i) => action(sk, T0 + i, i === 7 ? [['builder', author]] : []))
  const frames = page.map((e) => JSON.stringify(['EVENT', 'sub:1', e]))
  const filter: Filter = { kinds: [3333], authors: [author], limit: 500 }
  const expected = page.map((e) => thinAction(e, author))

  it('one kept worker reads the pages, and hands back the namings whole and the rest as id and time', async () => {
    const log: string[] = []
    runsTheWorker(log)
    expect(await thinOffThread([frames], filter, author)).toEqual([expected])
    expect(await thinOffThread([frames, frames.slice(0, 5)], filter, author)).toEqual([expected, expected.slice(0, 5)])
    expect(log).toEqual(['made', 'asked 50', 'asked 55'])
    const whole = expected.filter((e) => e.sig)
    expect(whole).toHaveLength(1)
    expect(whole[0]).toEqual(page[7])
    expect(expected.filter((e) => !e.sig).every((e) => Object.keys(e).join() === 'id,created_at')).toBe(true)
  })

  it('a worker that fails, sends an answer that cannot be read, or never answers, is read on this thread instead; an idle one is ended', async () => {
    const log: string[] = []
    runsTheWorker(log, 'fails')
    expect(await thinOffThread([frames], filter, author)).toEqual([expected])
    expect(log).toEqual(['made', 'asked 50', 'ended'])
    const unreadable: string[] = []
    runsTheWorker(unreadable, 'unreadable')
    expect(await thinOffThread([frames], filter, author)).toEqual([expected])
    expect(unreadable).toEqual(['made', 'asked 50', 'ended'])
    vi.useFakeTimers()
    const silent: string[] = []
    runsTheWorker(silent, 'silent')
    const late = thinOffThread([frames], filter, author)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await late).toEqual([expected])
    expect(silent).toEqual(['made', 'asked 50', 'ended'])
    const idle: string[] = []
    runsTheWorker(idle)
    const got = thinOffThread([frames], filter, author)
    await vi.advanceTimersByTimeAsync(1)
    expect(await got).toEqual([expected])
    await vi.advanceTimersByTimeAsync(NAMING_WORKER_IDLE_MS + 1)
    expect(idle).toEqual(['made', 'asked 50', 'ended'])
  })
})

/** Objects and arrays in a value, counted all the way down: what a page puts on the heap it is held on. */
function objectsIn(v: unknown): number {
  if (v === null || typeof v !== 'object') return 0
  let n = 1
  for (const x of Array.isArray(v) ? v : Object.values(v)) n += objectsIn(x)
  return n
}

describe('what a page costs the main thread, before and after (perf findings of 2026-12-06, #1B)', () => {
  it('a page of 500 hops of about 8 KB, three of them naming or retiring a key', () => {
    const sk = generateSecretKey()
    const author = getPublicKey(sk)
    const k = getPublicKey(generateSecretKey())
    const page = Array.from({ length: 500 }, (_, i) => action(sk, T0 - i, i === 40 ? [['builder', k]] : i === 300 ? [['builder-retire', k]] : i === 450 ? [['builder', author]] : [], 7_600))
    const frames = page.map((e) => JSON.stringify(['EVENT', 'sub:1', e]))
    const bytes = frames.reduce((n, f) => n + f.length, 0)
    expect(bytes / 500).toBeGreaterThan(7_900)
    const filter: Filter = { kinds: [3333], authors: [author], limit: 500 }
    const ms = (fn: () => unknown, rounds = 10): number => {
      fn()
      const t = performance.now()
      for (let r = 0; r < rounds; r++) fn()
      return (performance.now() - t) / rounds
    }
    // Before: every frame parsed and held to the filter on the main thread (nostr-tools, askOne), the page held whole.
    const before = asNostrToolsReads(frames, filter)
    const beforeMs = ms(() => asNostrToolsReads(frames, filter))
    // After, on the main thread: the request handed to the worker (structuredClone: the copy postMessage makes, both
    // ways, so more than the main thread's half), and its answer taken back (the same).
    const thinned = thinFrames(frames, [filter], author)
    const afterMs = ms(() => structuredClone({ seq: 1, frames: [frames], filter, author })) + ms(() => structuredClone({ seq: 1, events: [thinned] }))
    // In the worker, off the main thread: the parse and the thinning.
    const workerMs = ms(() => thinFrames(frames, [filter], author))
    const whole = thinned.filter((e) => e.sig)
    console.log(`[naming page] ${frames.length} frames, ${Math.round(bytes / 1024)} KB | before: main thread ${beforeMs.toFixed(1)} ms, ${before.length} whole events, ${objectsIn(before)} objects | after: main thread ${afterMs.toFixed(1)} ms, ${whole.length} whole events + ${thinned.length - whole.length} id/time pairs, ${objectsIn(thinned)} objects; worker ${workerMs.toFixed(1)} ms`)
    expect(before).toHaveLength(500)
    expect(whole.map((e) => e.id)).toEqual([page[40].id, page[300].id, page[450].id])
    expect(objectsIn(thinned)).toBeLessThan(objectsIn(before) / 10)
  })
})
