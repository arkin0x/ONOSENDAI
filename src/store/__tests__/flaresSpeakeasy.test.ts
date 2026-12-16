/**
 * flaresSpeakeasy.test.ts - SPEAKEASY MODE: a flare's work is tied to where it began (store/useFlares.ts OwnFlare
 * room). Mined in normal cyberspace and a speakeasy entered meanwhile, or the other way round, it is never signed:
 * it goes out, back in the bag (a switch stops its work). Begun and finished in one place, it is signed and sent as
 * ever. Lit inside, it is yours only inside, across a reload too, and its out marker is never sent from outside. A
 * flare whose binding could not be kept is sent nowhere, and its ten minutes never start. Nothing here opens a socket.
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
import { lastLit, lightFlare, putOutFlare, readOwn, resetFlaresForTest, restoreOwn, setFlareBitsForTest, setFlareClockForTest, setFlareMiner, useFlares, type LightDeps } from '../useFlares'
import { useCyberspace } from '../useCyberspace'
import { bindComposed, composedIn, routeWrite, setBindingStore } from '../../lib/speakeasyRoute'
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
/** Wait for `ok`, up to 2 s. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10))
}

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
  setBindingStore(null)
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
    // Outside, it is not yours: it burns on in its speakeasy, and nothing here can put it out.
    expect(useFlares.getState().own).toBeNull()
    expect(putOutFlare(d)).toBe(false)
    await settle()
    expect(d.sent).toHaveLength(1)
    expect(d.signed).toBe(1)
  })

  it('lit inside, across a reload: not yours outside; yours again back inside, and its out marker goes only there', async () => {
    useCyberspace.setState((s) => ({ identity: { ...s.identity, pubkey: me } }))
    enter()
    const m = heldMiner()
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    m.finish()
    await settle()
    expect(useFlares.getState().own?.phase).toBe('lit')
    // Kept with the speakeasy it was lit in.
    expect(readOwn(me, 1_800_000_000)?.room?.relay).toBe(ROOM.url)
    exitSpeakeasy()
    // A reload, outside: the kept flare is read back, and it is not yours here.
    useFlares.setState({ own: null })
    restoreOwn('')
    restoreOwn(me)
    expect(useFlares.getState().own).toBeNull()
    expect(putOutFlare(d)).toBe(false)
    expect(d.sent).toHaveLength(1)
    // Back inside: yours again, and put out there, its out marker is sent (to where it burns: the store binds it there).
    enter()
    expect(useFlares.getState().own?.room?.relay).toBe(ROOM.url)
    expect(putOutFlare(d)).toBe(true)
    await settle()
    expect(d.sent).toHaveLength(2)
    expect(d.sent[1].kind).toBe(d.sent[0].kind)
  })

  it('lit outside, then a speakeasy entered: still yours (it burns on main, read beside the speakeasy\'s flares)', async () => {
    const m = heldMiner()
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    m.finish()
    await settle()
    expect(readOwn(me, 1_800_000_000)?.room).toBeUndefined()
    enter()
    expect(useFlares.getState().own?.phase).toBe('lit')
  })

  it('lit inside and its binding could not be kept on the device: sent nowhere, so its ten minutes never start', async () => {
    setBindingStore(null)
    enter()
    const m = heldMiner()
    const d = deps()
    d.sign = async (t) => { d.signed++; return bindComposed(finalizeEvent(t, sk) as NostrEvent, composedIn()) }
    d.publish = async (ev) => { const r = await routeWrite(ev, ['wss://relay.onosendai.tech']); if ('refused' in r) return false; d.sent.push(ev); return true }
    lightFlare(42, at, 0, d)
    await settle()
    m.finish()
    await until(() => d.signed > 0 && useFlares.getState().own?.phase === 'lit')
    expect(d.sent).toEqual([])
    expect(lastLit(me)).toBeNull()
  })

  it('lit inside with its binding kept: its ten minutes start, as ever', async () => {
    const rows = new Map<string, string>()
    setBindingStore({ get: async (o, id) => rows.get(`${o}|${id}`) ?? null, put: async (o, id, r) => { rows.set(`${o}|${id}`, r) } })
    enter()
    const m = heldMiner()
    const d = deps()
    d.sign = async (t) => { d.signed++; return bindComposed(finalizeEvent(t, sk) as NostrEvent, composedIn()) }
    lightFlare(42, at, 0, d)
    await settle()
    m.finish()
    await until(() => useFlares.getState().own?.phase === 'lit')
    expect(lastLit(me)).toBe(1_800_000_000)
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
