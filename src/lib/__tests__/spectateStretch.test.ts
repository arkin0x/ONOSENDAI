/**
 * spectateStretch.test.ts - SPECTATE shows the newest part of a long chain while the rest is read, and never takes it
 * for the chain (owner, 2026-12-19: a chain of 8,347 actions took about 45 s before any of its history showed).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  if (typeof localStorage !== 'undefined') return
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

type Opts = { newestFirst: { onRead: (read: () => unknown[]) => void; stop: AbortSignal } }
const reads = vi.hoisted(() => [] as Array<{ pubkey: string; opts: unknown; done: (events: unknown[]) => void; fail: (err: unknown) => void }>)
const watch = vi.hoisted(() => ({ heard: null as null | ((ev: unknown) => void) }))
vi.mock('../chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../chains')>()),
  fetchChainEvents: (pubkey: string, _s: unknown, _h: unknown, _n: unknown, opts: unknown) => new Promise((done, fail) => { reads.push({ pubkey, opts, done, fail }) }),
  askNewestAction: () => new Promise(() => {}),
  watchAuthor: (_p: string, _s: number, onEvent: (ev: unknown) => void) => { watch.heard = onEvent; return () => {} },
}))

import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { useCyberspace } from '../../store/useCyberspace'
import { usePresence } from '../../store/usePresence'
import { useBuilder } from '../../store/useBuilder'
import { ChainGapError } from '../chains'
import { spectate, stopSpectating } from '../spectator'
import { resetChainStops, setV1HopListForTests } from '../chainStop'
import { loadV1HopList } from '../v1HopList'
import { buildChain, positionHex, spawnTemplate, type NostrEvent } from '../events'
import { hopEvent } from './chainFixtures'

const S = () => useCyberspace.getState()
const pk = getPublicKey(generateSecretKey())
const spawn = { ...spawnTemplate(pk, 100), id: 'e'.repeat(64), pubkey: pk, sig: '0'.repeat(128) } as NostrEvent
const chain: NostrEvent[] = [spawn]
for (let i = 1; i <= 60; i++) chain.push(hopEvent({ pubkey: pk, createdAt: 100 + i, genesisId: spawn.id, previousId: chain[i - 1].id, c: i === 1 ? pk : positionHex({ x: BigInt(i - 1) << 31n, y: 0n, z: 0n }, 0), to: { x: BigInt(i) << 31n, y: 0n, z: 0n } }))
const whole = buildChain(chain, pk)
const newest = (n: number): NostrEvent[] => [spawn, ...chain.slice(-n)]
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }
const land = (events: NostrEvent[]): void => { (reads[reads.length - 1].opts as Opts).newestFirst.onRead(() => events); vi.advanceTimersByTime(5_000) }

beforeEach(async () => {
  setV1HopListForTests(await loadV1HopList())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  stopSpectating()
  reads.length = 0
  resetChainStops()
  usePresence.setState({ people: {} })
  useCyberspace.setState({ exploreIndex: null, spectate: null, focus: null, transit: null, walking: false, targets: {} })
  return () => { vi.useRealTimers() }
})

describe('SPECTATE while a long chain is read', () => {
  it('stands at their head with their newest actions behind them, and grows back from there', async () => {
    void spectate(pk)
    land(newest(10))
    expect(S().spectate).toMatchObject({ status: 'loading', stretch: true })
    expect(S().focusChain().map((a) => a.id)).toEqual(chain.slice(-10).map((e) => e.id))
    expect(S().anchor).toEqual(whole[60].position)
    land(newest(40))
    expect(S().focusChain()).toHaveLength(40)
    reads[0].done(chain)
    await settle()
    expect(S().spectate).toMatchObject({ status: 'live' })
    expect(S().spectate!.stretch).toBeUndefined()
    expect(S().focusChain()).toEqual(whole)
  })

  it('a chain found to be an older one goes from the screen at once, for a shorter newer one or for none', () => {
    const again = { ...spawnTemplate(pk, 5_000), id: 'd'.repeat(64), pubkey: pk, sig: '0'.repeat(128) } as NostrEvent
    const move = hopEvent({ pubkey: pk, createdAt: 5_001, genesisId: again.id, previousId: again.id, c: pk, to: { x: 1n << 31n, y: 0n, z: 0n } })
    void spectate(pk)
    land(newest(40))
    land([...newest(40), again])
    expect(S().focusChain()).toHaveLength(0)
    expect(S().spectate).toMatchObject({ status: 'loading' })
    land([...newest(40), again, move])
    expect(S().focusChain().map((a) => a.id)).toEqual([again.id, move.id])
    // The same, heard live rather than read.
    stopSpectating()
    void spectate(pk)
    land(newest(40))
    expect(S().focusChain()).toHaveLength(40)
    watch.heard!(again)
    vi.advanceTimersByTime(5_000)
    expect(S().focusChain()).toHaveLength(0)
  })

  it('a fork found while it is read takes what is shown away until the whole chain says where it ends', async () => {
    const branch = hopEvent({ pubkey: pk, createdAt: 131, genesisId: spawn.id, previousId: chain[30].id, c: positionHex(whole[30].position, 0), to: { x: 9n, y: 0n, z: 0n } })
    void spectate(pk)
    land(newest(20))
    expect(S().focusChain()).toHaveLength(20)
    land([...newest(40), branch])
    expect(S().focusChain()).toHaveLength(0)
    expect(S().spectate).toMatchObject({ status: 'loading' })
    reads[0].done([...chain, branch])
    await settle()
    expect(S().focusChain()).toHaveLength(31)
    expect(S().focusChain()[0].fork).toBeDefined()
  })

  it('the action being looked at stays the one being looked at as older ones land before it', async () => {
    void spectate(pk)
    land(newest(10))
    S().explore(3)
    const at = S().anchor
    const id = S().focusChain()[3].id
    land(newest(40))
    expect(S().focusChain()[S().exploreIndex!].id).toBe(id)
    expect(S().anchor).toEqual(at)
    reads[0].done(chain)
    await settle()
    expect(S().exploreIndex).toBe(54)
    expect(S().focusChain()[54].id).toBe(id)
    expect(S().anchor).toEqual(at)
  })

  it('in BUILD the mark stays on its action too', async () => {
    useBuilder.getState().enter('build')
    void spectate(pk)
    land(newest(10))
    useBuilder.getState().scrubTo(3)
    const id = S().focusChain()[3].id
    land(newest(40))
    expect(S().focusChain()[useBuilder.getState().scrub!].id).toBe(id)
    reads[0].done(chain)
    await settle()
    expect(useBuilder.getState().scrub).toBe(54)
    useBuilder.getState().exit()
  })

  it('a hole nobody could fill: what is shown is the chain up to it, and it says so, as before', async () => {
    void spectate(pk)
    land(newest(10))
    reads[0].fail(new ChainGapError(chain.filter((_, i) => i !== 20)))
    await settle()
    expect(S().spectate).toMatchObject({ status: 'partial' })
    expect(S().spectate!.stretch).toBeUndefined()
    expect(S().focusChain()).toHaveLength(20)
  })

  it('presence is told nothing of a chain still being read, and someone it knows to be stopped is not moved by it', async () => {
    const ingest = vi.spyOn(usePresence.getState(), 'ingest')
    void spectate(pk)
    land(newest(10))
    expect(ingest).not.toHaveBeenCalled()
    stopSpectating()
    usePresence.setState({ people: { [pk]: { pubkey: pk, position: whole[5].position, plane: 0, lastActive: chain[60].created_at, type: 'hop', checkedAt: 0, actionId: chain[60].id, frozen: true } } })
    void spectate(pk)
    land(newest(10))
    expect(S().focusChain()).toHaveLength(0)
    expect(S().anchor).toEqual(whole[5].position)
  })

  it('a move of theirs heard meanwhile joins what is shown and takes nothing away', () => {
    void spectate(pk)
    land(newest(10))
    watch.heard!(hopEvent({ pubkey: pk, createdAt: 200, genesisId: spawn.id, previousId: chain[60].id, c: positionHex(whole[60].position, 0), to: { x: 5n, y: 0n, z: 0n } }))
    expect(S().focusChain()).toHaveLength(10)
    land(newest(12))
    expect(S().focusChain()).toHaveLength(13)
    expect(S().anchor.x).toBe(5n)
  })

  it('ending it, or watching someone else, ends the read', () => {
    void spectate(pk)
    const first = (reads[0].opts as Opts).newestFirst
    expect(first.stop.aborted).toBe(false)
    void spectate(getPublicKey(generateSecretKey()))
    expect(first.stop.aborted).toBe(true)
    first.onRead(() => newest(10))
    vi.advanceTimersByTime(5_000)
    expect(S().focusChain()).toHaveLength(0)
    stopSpectating()
    expect((reads[1].opts as Opts).newestFirst.stop.aborted).toBe(true)
  })
})
