/**
 * liveSpectate.test.ts - the one you spectate, however far, is drawn by live state as anyone near you is (owner,
 * 2027-01-01: a spectator 19,900 AU away saw him upright with his head in the Mossweave ceiling he stood on upside
 * down). Their room is listened to, nothing is ever sent into it, and what is heard there alone never makes you speak
 * in your own; their up comes through (a ceiling's); the spectation ended, they are let go.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'

const net = vi.hoisted(() => ({
  sent: [] as Array<{ kind: number; tags: string[][] }>,
  subs: [] as Array<{ filter: { kinds: number[]; '#d': string[] }; h: { onevent: (e: unknown) => void; oneose: () => void }; open: boolean }>,
  kept: {} as Record<string, unknown>,
}))
vi.mock('../../lib/relay', async (real) => ({
  ...(await real<typeof import('../../lib/relay')>()),
  publishLive: vi.fn(async (e: { kind: number; tags: string[][] }) => { net.sent.push(e); return 'ok' }),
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
vi.mock('../../lib/worldClock', async (real) => ({ ...(await real<typeof import('../../lib/worldClock')>()), noteMoving: () => {} }))

import { regionKeyAt } from '../../lib/shardCrypto'
import { bytesToHex } from '../../lib/events'
import { sealLive, voucherTemplate } from '../../lib/live/envelope'
import { roomBase, writeLive, type LiveMessage } from '../../lib/live/message'
import type { LiveFrame } from '../../lib/live/writer'
import { signLive } from '../../lib/signers'
import type { Position } from '../../lib/space'
import { setHideChoice } from '../avatarHide'
import { liveShare } from '../hudSwitches'
import { resetLiveState, stepLivePeople, stepLiveSelf, useLiveDrawn, watchedNow } from '../liveState'
import { useCyberspace } from '../useCyberspace'
import { useGame } from '../useGame'
import { usePresence } from '../usePresence'
import { useTv } from '../useTv'

/** You, and the one you spectate: 2^20 gibsons away on every axis, a room of their own far from any of yours. */
const AT: Position = { x: (1n << 40n) + 2_000n, y: (1n << 40n) + 2_000n, z: (1n << 40n) + 2_000n }
const FAR: Position = { x: AT.x + (1n << 20n), y: AT.y + (1n << 20n), z: AT.z + (1n << 20n) }
const keyOf = (p: Position): { lookupId: string; key: Uint8Array } => { const k = regionKeyAt(p, 12, 14); return { lookupId: k.lookupId, key: k.key } }
const mine = keyOf(AT), theirs = keyOf(FAR)

class RoomWorker {
  private hear: ((e: unknown) => void) | null = null
  addEventListener(_: string, f: (e: unknown) => void): void { this.hear = f }
  postMessage(m: { id: number; x: string; y: string; z: string }): void {
    const k = regionKeyAt({ x: BigInt(m.x), y: BigInt(m.y), z: BigInt(m.z) }, 12, 14)
    queueMicrotask(() => this.hear!({ data: { id: m.id, type: 'key', key: { lookupId: k.lookupId, keyHex: bytesToHex(k.key) } } }))
  }
}
vi.stubGlobal('Worker', RoomWorker)

const walker = generateSecretKey(), walkerId = getPublicKey(walker), session = generateSecretKey()
/** Their chain as the spectation holds it: one hop, to FAR. */
const chain = [{ id: 'a'.repeat(64), pubkey: walkerId, createdAt: Math.floor(Date.now() / 1_000), type: 'hop', name: 'hop', role: 'link', coordHex: '', position: FAR, plane: 0 as const }]
const real = { focusChain: useCyberspace.getState().focusChain, focusStand: useCyberspace.getState().focusStand }
function watch(on: boolean): void {
  if (!on) { useCyberspace.setState({ spectate: null, focusChain: real.focusChain, focusStand: real.focusStand } as never); return }
  useCyberspace.setState({
    spectate: { pubkey: walkerId, npub: '', events: [], actions: chain, lastActive: chain[0].createdAt, status: 'live', known: null },
    focusChain: () => chain,
    focusStand: (i: number) => chain[i] ?? null,
  } as never)
}

/** A live message of theirs, sealed to the room they stand in: `x` gibsons along from FAR; with `u`, their up, and a look along +x (the track carries an up on its turns). */
const from = async (x: number, u?: [number, number, number]): Promise<NostrEvent> => {
  const now = Date.now(), b = roomBase(FAR)
  const g = (p: bigint, c: bigint): number => Number(p - c) * 16
  const text = writeLive({ v: 1, t: now, g: 0, w: 15_000, p: 0, m: [[0, g(FAR.x, b.x) + x * 16, g(FAR.y, b.y), g(FAR.z, b.z), 0]], ...(u ? { u, l: [[0, 127, 0, 0]] as LiveMessage['l'] } : {}), k: finalizeEvent(voucherTemplate(getPublicKey(session), now / 1_000) as never, walker) as never }).text
  return sealLive(theirs, text, session, now / 1_000, signLive)
}
const body = (): LiveFrame => ({ t: Date.now(), origin: AT, x: 0, y: 0, z: 0, mode: 0, plane: 0, look: [0, 0, 1], up: [0, 1, 0], item: '', ship: null })
let clock = 1_000
async function frames(n: number, step = 100): Promise<void> {
  for (let i = 0; i < n; i++) { clock += step; stepLiveSelf(body(), clock); stepLivePeople(clock); await new Promise((r) => setTimeout(r, 2)) }
}
const open = (): (typeof net.subs)[0] | undefined => net.subs.filter((s) => s.open).pop()
const hear = async (e: NostrEvent): Promise<void> => { open()!.h.onevent(JSON.parse(JSON.stringify(e))); await new Promise((r) => setTimeout(r, 30)) }
const sentTo = (lookupId: string): number => net.sent.filter((e) => e.tags.some((t) => t[0] === 'd' && t[1] === lookupId)).length

beforeEach(() => {
  resetLiveState()
  watch(false)
  net.sent = []; net.subs = []; net.kept = {}
  useCyberspace.setState({ live: true, genesisId: 'b'.repeat(64), held: false, chainConflict: null, transit: null, position: AT, plane: 0, headPlane: 0 } as never)
  // Nobody near you: the one you spectate is far away, in nobody's presence list.
  usePresence.setState({ people: {} })
  useGame.setState({ session: null })
  useTv.setState({ on: false })
  liveShare.set(true)
  setHideChoice({ all: false, except: [] })
})

describe('the one you spectate, far away', () => {
  it('is their chain\'s head, in its plane, and nobody while you watch nobody', () => {
    expect(watchedNow()).toBeNull()
    watch(true)
    expect(watchedNow()).toMatchObject({ pubkey: walkerId, actionId: chain[0].id, stand: { position: FAR, plane: 0, kind: 'hop' } })
    watch(false)
    expect(watchedNow()).toBeNull()
  })

  it('is listened to in their own room, and nothing is sent there', async () => {
    watch(true)
    await frames(10)
    expect(open()?.filter['#d']).toContain(mine.lookupId)
    expect(open()?.filter['#d']).toContain(theirs.lookupId)
    await hear(await from(3))
    await frames(60, 50)
    expect(sentTo(theirs.lookupId)).toBe(0)
  })

  it('is drawn where they say, by the same viewer as anyone near you, and never makes you speak in your own room', async () => {
    watch(true)
    await frames(10)
    const before = net.sent.length
    await hear(await from(3))
    await frames(100, 50)
    const d = useLiveDrawn.getState().drawn[walkerId]
    expect(d).toBeDefined()
    expect(d.source).toBe('live')
    expect(Number(d.origin.x - FAR.x) + d.x).toBeCloseTo(3, 0)
    // Heard only in their room: the host was not told of anybody, so nothing more left this device.
    expect(net.sent.length).toBe(before)
    expect(sentTo(mine.lookupId)).toBe(before)
  })

  it('upside down on a ceiling: their up comes through as cyberspace down', async () => {
    watch(true)
    await frames(10)
    await hear(await from(1, [0, -127, 0]))
    await frames(100, 50)
    const d = useLiveDrawn.getState().drawn[walkerId]
    expect(d).toBeDefined()
    expect(d.up[1]).toBeLessThan(-0.99)
  })

  it('is let go when the spectation ends: no longer drawn, their room no longer heard', async () => {
    watch(true)
    await frames(10)
    await hear(await from(3))
    await frames(60, 50)
    expect(useLiveDrawn.getState().drawn[walkerId]).toBeDefined()
    watch(false)
    await frames(20)
    expect(useLiveDrawn.getState().drawn[walkerId]).toBeUndefined()
    expect(open()?.filter['#d']).not.toContain(theirs.lookupId)
  })

  it('a stranger heard only in their room is never drawn', async () => {
    watch(true)
    await frames(10)
    const other = generateSecretKey(), otherSession = generateSecretKey(), now = Date.now(), b = roomBase(FAR)
    const text = writeLive({ v: 1, t: now, g: 0, w: 15_000, p: 0, m: [[0, Number(FAR.x - b.x) * 16, Number(FAR.y - b.y) * 16, Number(FAR.z - b.z) * 16, 0]], k: finalizeEvent(voucherTemplate(getPublicKey(otherSession), now / 1_000) as never, other) as never }).text
    await hear(await sealLive(theirs, text, otherSession, now / 1_000, signLive))
    await frames(60, 50)
    expect(useLiveDrawn.getState().drawn[getPublicKey(other)]).toBeUndefined()
  })
})
