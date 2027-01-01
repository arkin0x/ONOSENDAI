/**
 * liveState.test.ts - live movement in the app: when you are told of, that a
 * relay which does not take it leaves everything as it was, and that a live
 * place is drawn and reaches nothing else.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'

const net = vi.hoisted(() => ({
  says: 'ok' as string,
  sent: [] as Array<{ kind: number; tags: string[][] }>,
  subs: [] as Array<{ filter: { kinds: number[]; '#d': string[] }; h: { onevent: (e: unknown) => void; oneose: () => void }; open: boolean }>,
  kept: {} as Record<string, unknown>,
}))
vi.mock('../../lib/relay', async (real) => ({
  ...(await real<typeof import('../../lib/relay')>()),
  publishLive: vi.fn(async (e: { kind: number; tags: string[][] }) => { net.sent.push(e); return net.says }),
  subscribeOne: vi.fn((_url: string, filter: never, h: never) => {
    const s = { filter, h: h as (typeof net.subs)[0]['h'], open: true }
    net.subs.push(s)
    queueMicrotask(() => { if (s.open) s.h.oneose() })
    return { close: () => { s.open = false } }
  }),
}))
vi.mock('../../lib/deviceCache', async (real) => ({
  ...(await real<typeof import('../../lib/deviceCache')>()),
  readCachedOrFail: vi.fn(async (k: string) => net.kept[k]),
  writeCached: vi.fn(async (k: string, v: unknown) => { net.kept[k] = v; return true }),
}))

const clock1 = vi.hoisted(() => ({ on: 0 }))
vi.mock('../../lib/worldClock', async (real) => ({ ...(await real<typeof import('../../lib/worldClock')>()), noteMoving: (d: number) => { clock1.on += d } }))

import { regionKeyAt } from '../../lib/shardCrypto'
import { bytesToHex } from '../../lib/events'
import { sealLive, voucherTemplate } from '../../lib/live/envelope'
import { roomBase, writeLive } from '../../lib/live/message'
import type { LiveFrame } from '../../lib/live/writer'
import { signLive } from '../../lib/signers'
import { holdBroadcastWhile } from '../../lib/noBroadcast'
import { hideChoiceFor, setHideChoice, withOne } from '../avatarHide'
import { liveShare } from '../hudSwitches'
import { liveNow, mayHear, mayTell, pausing, resetLiveState, setLiveScene, setLiveShare, startLiveState, stepLivePeople, stepLiveSelf, useLiveDrawn } from '../liveState'
import { useCyberspace } from '../useCyberspace'
import { useGame } from '../useGame'
import { usePresence, type Person } from '../usePresence'
import { useTerrain } from '../useTerrain'
import { useTv } from '../useTv'

const AT = { x: (1n << 40n) + 2_000n, y: (1n << 40n) + 2_000n, z: (1n << 40n) + 2_000n }
const room = (() => { const k = regionKeyAt(AT, 12, 14); return { lookupId: k.lookupId, key: k.key } })()

class RoomWorker {
  private hear: ((e: unknown) => void) | null = null
  addEventListener(_: string, f: (e: unknown) => void): void { this.hear = f }
  postMessage(m: { id: number; x: string; y: string; z: string }): void {
    const k = regionKeyAt({ x: BigInt(m.x), y: BigInt(m.y), z: BigInt(m.z) }, 12, 14)
    queueMicrotask(() => this.hear!({ data: { id: m.id, type: 'key', key: { lookupId: k.lookupId, keyHex: bytesToHex(k.key) } } }))
  }
}
vi.stubGlobal('Worker', RoomWorker)

const other = generateSecretKey(), otherId = getPublicKey(other), theirs = generateSecretKey()
const person = (more: Partial<Person> = {}): Person => ({ pubkey: otherId, position: AT, plane: 0, lastActive: Math.floor(Date.now() / 1_000), type: 'hop', checkedAt: 0, actionId: 'a'.repeat(64), ...more })
const from = async (x: number, k = true): Promise<NostrEvent> => {
  const now = Date.now(), b = roomBase(AT)
  const g = (p: bigint, c: bigint): number => Number(p - c) * 16
  const text = writeLive({ v: 1, t: now, g: 0, w: 15_000, p: 0, m: [[0, g(AT.x, b.x) + x * 16, g(AT.y, b.y), g(AT.z, b.z), 0]], ...(k ? { k: finalizeEvent(voucherTemplate(getPublicKey(theirs), now / 1_000) as never, other) as never } : {}) }).text
  return sealLive(room, text, theirs, now / 1_000, signLive)
}
const body = (x = 0): LiveFrame => ({ t: Date.now(), origin: AT, x, y: 0, z: 0, mode: 0, plane: 0, look: [0, 0, 1], up: [0, 1, 0], item: '', ship: null })
let clock = 1_000
/** Some frames on, with time for what is sealed and asked between them. */
async function frames(n: number, step = 100, x = 0): Promise<void> {
  for (let i = 0; i < n; i++) { clock += step; stepLiveSelf(body(x), clock); stepLivePeople(clock); await new Promise((r) => setTimeout(r, 2)) }
}
const open = (): (typeof net.subs)[0] | undefined => net.subs.filter((s) => s.open).pop()
const hear = async (e: NostrEvent): Promise<void> => { open()!.h.onevent(JSON.parse(JSON.stringify(e))); await new Promise((r) => setTimeout(r, 30)) }
const me = (): string => useCyberspace.getState().identity.pubkey

beforeEach(() => {
  resetLiveState()
  net.says = 'ok'; net.sent = []; net.subs = []; net.kept = {}
  useCyberspace.setState({ live: true, genesisId: 'b'.repeat(64), held: false, chainConflict: null, transit: null, position: AT, plane: 0, headPlane: 0 } as never)
  usePresence.setState({ people: { [otherId]: person() } })
  useGame.setState({ session: null })
  useTv.setState({ on: false })
  liveShare.set(true)
  setHideChoice({ all: false, except: [] })
})

describe('when you are told of', () => {
  it('is on by default, LIVE, with a chain of your own', () => {
    liveShare.forget()
    expect(mayTell()).toBe(true)
    expect(liveShare.onFor('c'.repeat(64))).toBe(true)
  })
  it('is never while your place is not public', () => {
    const off: Array<[string, () => void]> = [
      ['LOCAL', () => useCyberspace.setState({ live: false })],
      ['no chain yet', () => useCyberspace.setState({ genesisId: null } as never)],
      ['a chain held back', () => useCyberspace.setState({ held: true })],
      ['two branches', () => useCyberspace.setState({ chainConflict: {} as never })],
      ['on a ride', () => useCyberspace.setState({ transit: {} as never })],
      ['in a game', () => useGame.setState({ session: {} as never })],
      ['switched off', () => liveShare.set(false)],
    ]
    for (const [why, set] of off) {
      useCyberspace.setState({ live: true, genesisId: 'b'.repeat(64), held: false, chainConflict: null, transit: null } as never)
      useGame.setState({ session: null }); liveShare.set(true)
      expect(mayTell(), why).toBe(true)
      set()
      expect(mayTell(), why).toBe(false)
    }
    useGame.setState({ session: null }); useCyberspace.setState({ live: true, genesisId: 'b'.repeat(64), held: false, chainConflict: null, transit: null } as never); liveShare.set(true)
    const back = holdBroadcastWhile(() => true)
    expect(mayTell(), 'the tutorial').toBe(false)
    back()
    expect(mayTell()).toBe(true)
  })
  it('sends nothing at all in any of them, and one question otherwise', async () => {
    useCyberspace.setState({ live: false })
    await frames(20)
    expect(open()).toBeDefined()
    expect(net.sent).toEqual([])
    useCyberspace.setState({ live: true })
    await frames(20)
    expect(net.sent).toHaveLength(1)
    expect(net.sent[0].kind).toBe(23335)
    expect(net.sent[0].tags).toEqual([['d', room.lookupId], ['client', 'ONOSENDAI']])
  })
  it('sends nothing once another window has saved LOCAL, though this one has not heard of it', async () => {
    const key = `onosendai:live:${me()}`, was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    const mem = new Map<string, string>([[key, '0']])
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { length: 0, key: () => null, getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } } })
    try {
      await frames(20)
      expect(useCyberspace.getState().live).toBe(true)
      expect(net.sent).toEqual([])
      mem.set(key, '1')
      resetLiveState(); net.subs = []
      await frames(20)
      expect(net.sent).toHaveLength(1)
    } finally { if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete (globalThis as { localStorage?: unknown }).localStorage }
  })
  it('neither sends nor listens on Cyberspace TV', async () => {
    useTv.setState({ on: true })
    expect(mayHear()).toBe(false)
    await frames(10)
    expect(net.subs).toEqual([])
    expect(net.sent).toEqual([])
  })
})

describe('a relay that does not take it', () => {
  it('costs one refused message, asks no signer, and draws everybody from their chains', async () => {
    const sign = vi.fn(useCyberspace.getState().signEvent)
    const was = useCyberspace.getState().signEvent
    useCyberspace.setState({ signEvent: sign as never })
    net.says = 'unsupported'
    await frames(60)
    expect(net.sent).toHaveLength(1)
    expect(open()).toBeUndefined()
    expect(net.subs).toHaveLength(1)
    expect(sign).not.toHaveBeenCalled()
    expect(useLiveDrawn.getState().drawn).toEqual({})
    expect(liveNow().people.size).toBe(0)
    useCyberspace.setState({ signEvent: was })
  })
})

describe('somebody heard', () => {
  it('is drawn where they say, and nothing else in the app hears of it', async () => {
    await frames(5)
    const chain = usePresence.getState(), mine = useCyberspace.getState()
    await hear(await from(3))
    await frames(100, 50)
    const d = useLiveDrawn.getState().drawn[otherId]
    expect(d).toBeDefined()
    expect(Number(d.origin.x - AT.x) + d.x).toBeCloseTo(3, 0)
    // The chain's word on where they are, and everything read from it, is the very same.
    expect(usePresence.getState()).toBe(chain)
    expect(usePresence.getState().people[otherId].position).toBe(AT)
    expect(useCyberspace.getState().targets).toBe(mine.targets)
    expect(useCyberspace.getState().events).toBe(mine.events)
    expect(useCyberspace.getState().position).toBe(mine.position)
    // And they are handed back to it when they fall silent.
    await frames(80, 1_000)
    expect(useLiveDrawn.getState().drawn[otherId]).toBeUndefined()
  })
  it('is nobody without a chain here, with a broken one, hidden, unvouched, or far from their chain', async () => {
    const cases: Array<[string, () => void, () => Promise<NostrEvent>]> = [
      ['no chain', () => usePresence.setState({ people: {} }), () => from(3)],
      ['broken', () => usePresence.setState({ people: { [otherId]: person({ frozen: true }) } }), () => from(3)],
      ['hidden', () => setHideChoice(withOne(hideChoiceFor(me()), otherId, true)), () => from(3)],
      ['unvouched', () => {}, () => from(3, false)],
      ['far from the chain', () => usePresence.setState({ people: { [otherId]: person({ position: { ...AT, z: AT.z + 1_200n } }) } }), () => from(3)],
    ]
    for (const [why, set, ev] of cases) {
      resetLiveState(); net.subs = []
      usePresence.setState({ people: { [otherId]: person() } }); setHideChoice({ all: false, except: [] })
      set()
      await frames(5)
      await hear(await ev())
      await frames(40, 50)
      expect(useLiveDrawn.getState().drawn[otherId], why).toBeUndefined()
    }
  })
  it('made up by the dozen, with no chain here, is not somebody near', async () => {
    usePresence.setState({ people: {} })
    await frames(5)
    await hear(await from(3))
    await frames(12)
    expect(liveNow().link!.heardCount).toBe(1)
    expect(liveNow().link!.nearCount).toBe(0)
    usePresence.setState({ people: { [otherId]: person({ frozen: true }) } })
    expect(liveNow().link!.nearCount).toBe(0)
    usePresence.setState({ people: { [otherId]: person({ position: { ...AT, z: AT.z + 1_200n } }) } })
    expect(liveNow().link!.nearCount).toBe(0)
    usePresence.setState({ people: { [otherId]: person() } })
    expect(liveNow().link!.nearCount).toBe(1)
  })
})

describe('the signer', () => {
  /** A signer that has to be asked, answering with `says`. */
  async function asked(says: () => Promise<unknown>, run: (sign: ReturnType<typeof vi.fn>) => Promise<void>): Promise<void> {
    const was = useCyberspace.getState(), sign = vi.fn(says)
    useCyberspace.setState({ signEvent: sign as never, signerKind: 'nip46' })
    // One clock for the frames and for the moment a switch is turned on, as in the app.
    const steady = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    try { await run(sign) } finally { steady.mockRestore(); useCyberspace.setState({ signEvent: was.signEvent, signerKind: was.signerKind, identity: was.identity }) }
  }
  it('that clearly says no turns the switch off, once asked, and turned on again is asked again', async () => {
    await asked(async () => { throw new Error('User rejected') }, async (no) => {
      await frames(20)
      expect(no).toHaveBeenCalledTimes(1)
      expect(liveShare.on()).toBe(false)
      const n = net.sent.length
      await hear(await from(3))
      await frames(20)
      expect(net.sent).toHaveLength(n)
      expect(no).toHaveBeenCalledTimes(1)
      setLiveShare(true)
      await frames(20)
      expect(no).toHaveBeenCalledTimes(2)
    })
  })
  it('that faults leaves the switch alone, and is asked again when LIVE is turned on, not when somebody comes', async () => {
    startLiveState()
    for (const words of ['the signer did not answer in time', 'All promises were rejected', 'Signer is on another account', 'relay connection closed', 'undefined is not a function']) {
      resetLiveState(); net.sent = []; net.subs = []
      await asked(async () => { throw new Error(words) }, async (sign) => {
        await frames(20)
        expect(sign, words).toHaveBeenCalledTimes(1)
        expect(liveShare.on(), words).toBe(true)
        const n = net.sent.length
        await hear(await from(3))
        await frames(20)
        expect(sign, words).toHaveBeenCalledTimes(1)
        expect(net.sent, words).toHaveLength(n)
        useCyberspace.setState({ live: false }); useCyberspace.setState({ live: true })
        await frames(20)
        expect(sign, words).toHaveBeenCalledTimes(2)
      })
    }
  })
  it('that says no after the account changed turns it off for the one asked, not for the one on screen', async () => {
    startLiveState()
    let no: (e: Error) => void = () => {}
    await asked(() => new Promise((_, reject) => { no = reject }), async () => {
      await frames(20)
      const first = me(), second = 'e'.repeat(64)
      useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: second } as never })
      no(new Error('User rejected'))
      await new Promise((r) => setTimeout(r, 10))
      expect(liveShare.onFor(first)).toBe(false)
      expect(liveShare.onFor(second)).toBe(true)
    })
  })
})

describe('a pause in the play', () => {
  it('is standing about with something open over the world, or MAIN just opened, and never a ship under way', () => {
    startLiveState()
    let open = false
    setLiveScene({ draws: () => false, turnOf: () => null, forget: () => {}, panelOpen: () => open })
    const steady = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const go = (ms: number, x: (i: number) => number, mode = 0): void => { for (let i = 0; i < ms / 100; i++) { clock += 100; stepLiveSelf({ ...body(x(i)), mode }, clock) } }
    try {
      go(3_000, () => 0)
      expect(pausing(clock)).toBe(false)
      open = true
      expect(pausing(clock)).toBe(true)
      go(3_000, (i) => i)
      expect(pausing(clock)).toBe(false)
      go(1_500, () => 0)
      expect(pausing(clock)).toBe(false)
      open = false
      go(1_000, () => 0)
      const main = (): void => { useTerrain.setState({ active: false }); useTerrain.setState({ active: true }) }
      main()
      expect(pausing(clock)).toBe(true)
      go(2_500, () => 0)
      expect(pausing(clock)).toBe(false)
      go(3_000, (i) => i * 6, 3)
      main()
      expect(pausing(clock)).toBe(false)
    } finally { steady.mockRestore(); useTerrain.setState({ active: false }) }
  })
})

describe('the clock', () => {
  it('is kept right from the first frame, and let go when nothing is told or heard', async () => {
    expect(clock1.on).toBe(0)
    await frames(5)
    expect(clock1.on).toBe(1)
    useTv.setState({ on: true })
    await frames(2)
    expect(clock1.on).toBe(0)
    useTv.setState({ on: false })
    net.says = 'unsupported'
    await frames(30)
    expect(clock1.on).toBe(0)
  })
})

describe('another identity', () => {
  it('drops the last one\'s session before a frame passes', async () => {
    startLiveState()
    const forget = vi.fn()
    setLiveScene({ draws: () => false, turnOf: () => null, forget, panelOpen: () => false })
    await frames(5)
    await hear(await from(3))
    await frames(10)
    const was = useCyberspace.getState().identity
    useCyberspace.setState({ identity: { ...was, pubkey: 'd'.repeat(64) } as never })
    expect(forget).toHaveBeenCalledTimes(1)
    expect(liveNow().people.size).toBe(0)
    expect(open()).toBeUndefined()
    const n = net.sent.length
    await new Promise((r) => setTimeout(r, 20))
    expect(net.sent).toHaveLength(n)
    useCyberspace.setState({ identity: was })
  })
})

describe('who may read it', () => {
  it('is the scene\'s drawing of people (the one you spectate among them), the switch and the start, and nobody else', () => {
    const root = `${__dirname}/../../`
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
    const readers = files.filter((f) => /from '[^']*\/liveState'/.test(readFileSync(root + f, 'utf8'))).map((f) => f.replace(/\\/g, '/')).sort()
    expect(readers).toEqual(['App.tsx', 'hud/ViewPanel.tsx', 'scene/Avatar.tsx', 'scene/PresenceAvatars.tsx', 'scene/TargetAvatars.tsx', 'scene/live/LiveScene.tsx'])
  })
})
