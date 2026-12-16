/**
 * publishedSpeakeasy.test.ts - SPEAKEASY MODE: shards are published and
 * retracted outside speakeasies only (store/usePublished.ts shardsInside).
 * Inside one, PUBLISH and RETRACT sign and send nothing, the record of what is
 * published (normal cyberspace's) is left as it was, and a short plain toast
 * says why. After EXIT both work as ever. No relay is touched.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true, accepted: ['wss://relay.test'] })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  connectRelay: vi.fn(async () => true),
  authForRead: vi.fn(async () => {}),
  subscribeOne: vi.fn(() => ({ close: () => {} })),
}))

import { newShard, type ShardModel } from 'sno-core/shards'
import { publishMany } from '../../lib/relay'
import { SPEAKEASY_RETRACT, SPEAKEASY_SHARDS, usePublished } from '../usePublished'
import { useWorkshop } from '../useWorkshop'
import { useCyberspace } from '../useCyberspace'
import { useToast } from '../useToast'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../speakeasyMode'
import type { Speakeasy } from '../../lib/speakeasy'

const ROOM: Speakeasy = { region: 'abc', name: null, url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }

function step(id: string): ShardModel {
  const s = newShard('Step')
  s.id = id
  s.mode = 'solid'
  s.vertices = [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 1], c: [1, 1, 1] }]
  s.faces = [[0, 1, 2]]
  return s
}

function enter(): void {
  setSpeakeasyHere('abc' + '0'.repeat(61), [ROOM])
  expect(enterSpeakeasy(ROOM)).toBe(true)
}

beforeEach(() => {
  vi.mocked(publishMany).mockClear()
  useWorkshop.setState({ notice: null } as never)
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  useToast.setState({ toast: null })
})

describe('shards and a speakeasy', () => {
  it('RETRACT inside: nothing signed or sent, the record kept, the toast says why; after EXIT it retracts', async () => {
    const s = step('floor-a')
    expect(await usePublished.getState().publish(s)).toBe(true)
    const rec = usePublished.getState().ledger[s.id]
    expect(rec).toBeTruthy()
    vi.mocked(publishMany).mockClear()
    const signed = vi.spyOn(useCyberspace.getState(), 'signEvent')
    enter()
    expect(await usePublished.getState().retract(s)).toBe(false)
    expect(publishMany).not.toHaveBeenCalled()
    expect(signed).not.toHaveBeenCalled()
    expect(usePublished.getState().ledger[s.id]).toEqual(rec)
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT RETRACTED', meta: SPEAKEASY_RETRACT })
    // Said once: in the toast, not the Workshop's line as well.
    expect(useWorkshop.getState().notice).not.toBe(SPEAKEASY_RETRACT)
    expect(useWorkshop.getState().notice).not.toBe(SPEAKEASY_SHARDS)
    signed.mockRestore()
    exitSpeakeasy()
    expect(await usePublished.getState().retract(s)).toBe(true)
    expect(vi.mocked(publishMany).mock.calls.at(-1)![1].kind).toBe(5)
    expect(usePublished.getState().ledger[s.id]).toBeUndefined()
  }, 20_000)

  it('with the Workshop open (it covers the toast chip): said on the Workshop\'s own line, once', async () => {
    const s = step('floor-c')
    expect(await usePublished.getState().publish(s)).toBe(true)
    useWorkshop.setState({ open: true } as never)
    useToast.setState({ toast: null })
    try {
      enter()
      expect(await usePublished.getState().retract(s)).toBe(false)
      expect(useWorkshop.getState().notice).toBe(SPEAKEASY_RETRACT)
      expect(useToast.getState().toast).toBeNull()
      expect(await usePublished.getState().publish(step('floor-d'))).toBe(false)
      expect(useWorkshop.getState().notice).toBe(SPEAKEASY_SHARDS)
      expect(useToast.getState().toast).toBeNull()
    } finally {
      useWorkshop.setState({ open: false } as never)
      exitSpeakeasy()
    }
  }, 20_000)

  it('PUBLISH inside: nothing sent, nothing recorded as published for normal cyberspace; the toast says why', async () => {
    const s = step('floor-b')
    enter()
    expect(await usePublished.getState().publish(s)).toBe(false)
    expect(publishMany).not.toHaveBeenCalled()
    expect(usePublished.getState().ledger[s.id]).toBeUndefined()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT PUBLISHED', meta: SPEAKEASY_SHARDS })
    expect(useWorkshop.getState().notice).not.toBe(SPEAKEASY_SHARDS)
    // What a speakeasy's feed shows of yours is not learned as published either.
    usePublished.getState().learn([{ id: 'e'.repeat(64), kind: 33331, pubkey: useCyberspace.getState().identity.pubkey, created_at: 1, tags: [['d', s.id]] }])
    expect(usePublished.getState().ledger[s.id]).toBeUndefined()
    exitSpeakeasy()
    expect(await usePublished.getState().publish(s)).toBe(true)
    expect(usePublished.getState().ledger[s.id]).toBeTruthy()
  }, 20_000)
})
