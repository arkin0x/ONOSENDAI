/**
 * flaresSpeakeasy.test.ts - SPEAKEASY MODE: a flare's work is tied to where it began (store/useFlares.ts OwnFlare
 * room). Mined in normal cyberspace and a speakeasy entered meanwhile, or the other way round, it is never signed:
 * it goes out, back in the bag (a switch stops its work). Begun and finished in one place, it is signed and sent as
 * ever. Lit inside, its out marker is never sent from outside. Nothing here opens a socket.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { lightFlare, putOutFlare, resetFlaresForTest, setFlareBitsForTest, setFlareClockForTest, setFlareMiner, useFlares, type LightDeps } from '../useFlares'
import { mineChunk, type MineTemplate } from '../../lib/avatarMine'
import { MineCancelled } from '../../lib/avatarWorker'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../speakeasyMode'
import type { NostrEvent } from '../../lib/events'
import type { Speakeasy } from '../../lib/speakeasy'

const BITS = 8
const sk = generateSecretKey()
const me = getPublicKey(sk)
const at = { x: 5_000_000n, y: 2_000n, z: 9_000_000n }
const ROOM: Speakeasy = { region: 'abc', name: null, url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve() }

function deps(): LightDeps & { sent: NostrEvent[]; signed: number } {
  const out = {
    owner: me, live: true, chainId: 'c'.repeat(64),
    sent: [] as NostrEvent[],
    signed: 0,
    sign: async (t: Parameters<LightDeps['sign']>[0]) => { out.signed++; return finalizeEvent(t, sk) as NostrEvent },
    publish: async (ev: NostrEvent) => { out.sent.push(ev); return true },
  }
  return out
}

/** A miner the test finishes or stops: `cancelled` once the store stopped it. */
function heldMiner(): { finish: () => void; cancelled: () => boolean } {
  let template: MineTemplate | null = null
  let resolve: ((r: { nonce: string; id: string }) => void) | null = null
  let reject: ((e: unknown) => void) | null = null
  let stopped = false
  setFlareMiner(((t: MineTemplate) => {
    template = t
    return {
      done: new Promise((res, rej) => { resolve = res; reject = rej }),
      cancel: () => { stopped = true; reject?.(new MineCancelled()) },
    }
  }) as never)
  return { finish: () => resolve?.(mineChunk(template!, BITS, 0, 1 << 22)!), cancelled: () => stopped }
}

function enter(): void {
  setSpeakeasyHere('abc' + '0'.repeat(61), [ROOM])
  expect(enterSpeakeasy(ROOM)).toBe(true)
}

beforeEach(() => {
  localStorage.clear()
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  resetFlaresForTest()
  setFlareBitsForTest(BITS)
  setFlareClockForTest(() => 1_800_000_000)
})
afterEach(() => {
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  resetFlaresForTest()
  setFlareMiner(null)
  setFlareBitsForTest(null)
  setFlareClockForTest(null)
})

describe('a flare and a speakeasy', () => {
  it('mined outside, a speakeasy entered meanwhile: its work stops, it goes out, nothing is signed or sent', async () => {
    const m = heldMiner()
    const d = deps()
    expect(lightFlare(42, at, 0, d)).toBeNull()
    await settle()
    enter()
    await settle()
    expect(m.cancelled()).toBe(true)
    m.finish()
    await settle()
    expect(useFlares.getState().own).toBeNull()
    expect(d.signed).toBe(0)
    expect(d.sent).toEqual([])
  })

  it('mined inside, EXIT meanwhile: the same, never signed in normal cyberspace', async () => {
    enter()
    const m = heldMiner()
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    exitSpeakeasy()
    await settle()
    expect(m.cancelled()).toBe(true)
    expect(useFlares.getState().own).toBeNull()
    expect(d.signed).toBe(0)
  })

  it('a miner that finishes all the same after the switch: still never signed', async () => {
    let finish: () => void = () => {}
    let template: MineTemplate | null = null
    setFlareMiner(((t: MineTemplate) => { template = t; return { done: new Promise((res) => { finish = () => res(mineChunk(template!, BITS, 0, 1 << 22)!) }), cancel: () => {} } }) as never)
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    enter()
    finish()
    await settle()
    expect(d.signed).toBe(0)
    expect(useFlares.getState().own).toBeNull()
  })

  it('begun and finished inside: signed and sent; put out after EXIT, its out marker is not sent from outside', async () => {
    enter()
    const m = heldMiner()
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    m.finish()
    await settle()
    expect(useFlares.getState().own?.phase).toBe('lit')
    expect(d.sent).toHaveLength(1)
    exitSpeakeasy()
    expect(putOutFlare(d)).toBe(true)
    await settle()
    expect(d.sent).toHaveLength(1)
    expect(d.signed).toBe(1)
  })

  it('normal cyberspace throughout: as ever', async () => {
    const m = heldMiner()
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    m.finish()
    await settle()
    expect(d.sent).toHaveLength(1)
    expect(putOutFlare(d)).toBe(true)
    await settle()
    await settle()
    expect(d.sent).toHaveLength(2)
  })
})
