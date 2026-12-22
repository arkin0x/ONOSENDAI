/** envelope.ts, session.ts and inbox.ts: what a live event shows outside, who may speak for whom, and what is turned away. */
import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { NostrEvent } from '../../events'
import { regionKeyAt } from '../../shardCrypto'
import { VOUCHER_S, openLive, readVoucher, roomOfLive, sealLive as sealWith, voucherTemplate } from '../envelope'
import { LiveInbox } from '../inbox'
import { roomBase, writeLive, type LiveMessage } from '../message'
import { LiveSession, type KeptSession } from '../session'
import { roomId, roomsNear } from '../rooms'

const NOW = 1_798_000_000
const verify = (e: NostrEvent): boolean => { try { return verifyEvent(JSON.parse(JSON.stringify(e)) as never) } catch { return false } }
const signAs = (sk: Uint8Array) => (t: object): NostrEvent => finalizeEvent(t as never, sk) as unknown as NostrEvent
const sealLive = (r: Parameters<typeof sealWith>[0], text: string, sk: Uint8Array, nowS: number): Promise<NostrEvent> => sealWith(r, text, sk, nowS, (t, k) => signAs(k)(t))
const AT = { x: 5_000n * 4_096n + 7n, y: 3_000n, z: 99n * 4_096n + 4_000n }
const real = regionKeyAt(AT, 12, 14)
const room = { lookupId: real.lookupId, key: real.key, base: roomBase(AT) }
const still = (more: Partial<LiveMessage> = {}): LiveMessage => ({ v: 1, t: NOW * 1000, g: 0, w: 15_000, p: 1, m: [[0, 100, 200, 300, 0]], ...more })

function someone(): { id: string; sk: Uint8Array; session: Uint8Array; pub: string; k: Record<string, unknown> } {
  const sk = generateSecretKey(), session = generateSecretKey(), pub = getPublicKey(session)
  return { id: getPublicKey(sk), sk, session, pub, k: signAs(sk)(voucherTemplate(pub, NOW)) as unknown as Record<string, unknown> }
}
const inbox = (nowS = (): number => NOW): LiveInbox => new LiveInbox({ room: (id) => (id === room.lookupId ? room : undefined), verify, nowS })

describe('the envelope', () => {
  it('says the room, a session key, a time and a size, and nothing else', async () => {
    const a = someone()
    const text = writeLive(still({ k: a.k })).text
    const ev = await sealLive(room, text, a.session, NOW + 0.7)
    expect(Object.keys(ev).filter((k) => typeof k === 'string').sort()).toEqual(['content', 'created_at', 'id', 'kind', 'pubkey', 'sig', 'tags'])
    expect(ev.tags).toEqual([['d', room.lookupId]])
    expect(ev.pubkey).toBe(a.pub)
    expect(ev.kind).toBe(23335)
    // The player's own key is nowhere in it, nor is anything of the place.
    expect(JSON.stringify(ev)).not.toContain(a.id)
    expect(verify(ev)).toBe(true)
    expect(roomOfLive(ev, NOW)).toBe(room.lookupId)
    expect(await openLive(ev, room.key)).toBe(text)
  })
  it('opens only with the key of its own room', async () => {
    const ev = await sealLive(room, 'x', generateSecretKey(), NOW)
    const next = regionKeyAt({ ...AT, x: AT.x + 4_096n }, 12, 14)
    expect(next.lookupId).not.toBe(room.lookupId)
    expect(await openLive(ev, next.key)).toBeNull()
  })
  it('refuses another outside: a second tag, a late or early time, one too big, another kind', async () => {
    const sk = generateSecretKey(), ev = await sealLive(room, 'x', sk, NOW)
    expect(roomOfLive(ev, NOW + 31)).toBeNull()
    expect(roomOfLive(ev, NOW - 31)).toBeNull()
    expect(roomOfLive({ ...ev, tags: [...ev.tags, ['p', 'a'.repeat(64)]] }, NOW)).toBeNull()
    expect(roomOfLive({ ...ev, kind: 23330 }, NOW)).toBeNull()
    expect(roomOfLive({ ...ev, content: 'A'.repeat(4_000) }, NOW)).toBeNull()
  })
})

describe('the voucher', () => {
  it('counts for the session it names, for a day, and no longer', () => {
    const a = someone()
    expect(readVoucher(a.k, a.pub, NOW, verify)).toEqual({ identity: a.id, at: NOW, until: NOW + VOUCHER_S })
    expect(readVoucher(a.k, someone().pub, NOW, verify)).toBeNull()
    expect(readVoucher(a.k, a.pub, NOW + VOUCHER_S, verify)).toBeNull()
    expect(readVoucher({ ...a.k, content: 'changed' }, a.pub, NOW, verify)).toBeNull()
    const long = signAs(a.sk)({ ...voucherTemplate(a.pub, NOW), tags: [['session', a.pub], ['expiration', String(NOW + VOUCHER_S + 1)]] })
    expect(readVoucher(long, a.pub, NOW, verify)).toBeNull()
    const two = signAs(a.sk)({ ...voucherTemplate(a.pub, NOW), tags: [['session', a.pub], ['session', a.pub], ['expiration', String(NOW + 60)]] })
    expect(readVoucher(two, a.pub, NOW, verify)).toBeNull()
  })
})

describe('the session key', () => {
  const make = (): { kept: Record<string, KeptSession>; asked: number; now: number; deps: (sk: Uint8Array, say?: 'no' | 'other') => Parameters<typeof LiveSession.open>[1] } => {
    const s = {
      kept: {} as Record<string, KeptSession>, asked: 0, now: NOW,
      deps: (sk: Uint8Array, say?: 'no' | 'other') => ({
        store: { read: async () => ({ ...s.kept }), write: (id: string, k: KeptSession | null) => { if (k) s.kept[id] = k; else delete s.kept[id] } },
        sign: async (t: object) => { s.asked++; if (say === 'no') throw new Error('refused'); return signAs(say === 'other' ? generateSecretKey() : sk)(t) },
        verify, nowS: () => s.now,
      }),
    }
    return s
  }
  it('asks the signer once a day, and a reload does not ask again', async () => {
    const s = make(), sk = generateSecretKey(), id = getPublicKey(sk)
    const one = await LiveSession.open(id, s.deps(sk))
    expect(one.vouched()).toBeNull()
    expect(s.kept).toEqual({})
    expect(await Promise.all([one.vouch(), one.vouch()])).toEqual([true, false])
    expect(await one.vouch()).toBe(false)
    expect(s.asked).toBe(1)
    const two = await LiveSession.open(id, s.deps(sk))
    expect(two.pubkey).toBe(one.pubkey)
    expect(two.vouched()).not.toBeNull()
    s.now = NOW + VOUCHER_S - 30
    const was = two.pubkey
    expect(two.vouched()).toBeNull()
    expect(two.pubkey).not.toBe(was)
    expect(s.kept).toEqual({})
  })
  it('never asks a signer that said no, or that signed as somebody else, until it is turned on again', async () => {
    for (const say of ['no', 'other'] as const) {
      const s = make(), sk = generateSecretKey(), one = await LiveSession.open(getPublicKey(sk), s.deps(sk, say))
      expect(await one.vouch()).toBe(false)
      expect(one.off).toBe(true)
      await one.vouch()
      expect(s.asked).toBe(1)
      one.askAgain()
      await one.vouch()
      expect(s.asked).toBe(2)
      expect(s.kept).toEqual({})
    }
  })
  it('is deleted when its identity goes, and an answer that comes after that is thrown away', async () => {
    const s = make(), sk = generateSecretKey(), one = await LiveSession.open(getPublicKey(sk), s.deps(sk))
    const asking = one.vouch()
    one.end()
    expect(await asking).toBe(false)
    expect(one.secret.every((b) => b === 0)).toBe(true)
    expect(s.kept).toEqual({})
  })
  it('leaves another identity\'s key alone while it holds, and deletes any that ran out', async () => {
    const s = make(), a = generateSecretKey(), b = generateSecretKey()
    const one = await LiveSession.open(getPublicKey(a), s.deps(a))
    await one.vouch()
    await LiveSession.open(getPublicKey(b), s.deps(b))
    expect(Object.keys(s.kept)).toEqual([getPublicKey(a)])
    s.now += VOUCHER_S
    await LiveSession.open(getPublicKey(b), s.deps(b))
    expect(s.kept).toEqual({})
  })
})

describe('the inbox', () => {
  it('knows who speaks only from a voucher inside a message of that very session', async () => {
    const box = inbox(), a = someone(), thief = generateSecretKey()
    const bare = await box.hear(await sealLive(room, writeLive(still({ q: 1 })).text, a.session, NOW), 0, '')
    expect(bare).toMatchObject({ identity: null, msg: { q: 1 }, base: room.base })
    // A voucher copied into somebody else's message says nothing of them.
    expect((await box.hear(await sealLive(room, writeLive(still({ k: a.k })).text, thief, NOW), 1, ''))!.identity).toBeNull()
    expect((await box.hear(await sealLive(room, writeLive(still({ k: a.k })).text, a.session, NOW), 2, ''))!.identity).toBe(a.id)
    // And from then on without it.
    expect((await box.hear(await sealLive(room, writeLive(still({ t: 5 })).text, a.session, NOW), 3, ''))!.identity).toBe(a.id)
  })
  it('lets the session vouched for last speak, and the older one no more', async () => {
    const box = inbox(), a = someone(), newer = generateSecretKey()
    const k2 = signAs(a.sk)(voucherTemplate(getPublicKey(newer), NOW + 5)) as unknown as Record<string, unknown>
    const say = async (sk: Uint8Array, k?: Record<string, unknown>): Promise<string | null> => (await box.hear(await sealLive(room, writeLive(still(k ? { k } : {})).text, sk, NOW), 0, ''))!.identity
    expect(await say(a.session, a.k)).toBe(a.id)
    expect(await say(newer, k2)).toBe(a.id)
    expect(await say(a.session)).toBeNull()
    expect(await say(a.session, a.k)).toBeNull()
  })
  it('turns away its own, a wrong seal, a changed signature, another version, and a room it has no key of', async () => {
    const box = inbox(), a = someone(), ok = writeLive(still()).text
    expect(await box.hear(await sealLive(room, ok, a.session, NOW), 0, a.pub)).toBeNull()
    expect(await box.hear(await sealLive({ ...room, key: new Uint8Array(32) }, ok, a.session, NOW), 0, '')).toBeNull()
    const ev = await sealLive(room, ok, a.session, NOW)
    expect(await box.hear({ ...ev, sig: '0'.repeat(128) }, 0, '')).toBeNull()
    expect(await box.hear(await sealLive(room, ok.replace('"v":1', '"v":2'), a.session, NOW), 0, '')).toBeNull()
    expect(await box.hear(await sealLive({ ...room, lookupId: 'b'.repeat(64) }, ok, a.session, NOW), 0, '')).toBeNull()
    expect(box.dropped).toEqual({ seal: 1, signature: 1, message: 1, room: 1 })
  })
  it('takes ten at once of one session and two a second, and never opens the rest', async () => {
    const a = someone(), b = someone()
    let opened = 0
    const box = new LiveInbox({ room: () => room, verify: (e) => { opened++; return verify(e) }, nowS: () => NOW })
    const flood = await sealLive(room, writeLive(still()).text, a.session, NOW)
    let got = 0
    for (let i = 0; i < 100; i++) if (await box.hear(flood, 0, '')) got++
    expect(got).toBe(10)
    expect(opened).toBe(10)
    for (let i = 0; i < 100; i++) if (await box.hear(flood, i * 10, '')) got++
    expect(got).toBe(11)
    expect(await box.hear(await sealLive(room, writeLive(still()).text, b.session, NOW), 1_000, '')).not.toBeNull()
  })
  it('is not worn out by a flood that is for no room of yours, too old or too big', async () => {
    const box = inbox(), a = someone(), text = writeLive(still({ k: a.k })).text
    const other = await sealLive({ ...room, lookupId: 'b'.repeat(64) }, text, someone().session, NOW), old = await sealLive(room, text, someone().session, NOW - 60)
    for (let i = 0; i < 2_000; i++) for (const e of [other, old, { ...other, content: 'A'.repeat(5_000) }]) expect(await box.hear({ ...e, pubkey: i.toString(16).padStart(64, '0') }, 0, '')).toBeNull()
    expect(box.dropped).toEqual({ room: 2_000, outside: 4_000 })
    expect(box.remembered).toEqual({ known: 0, strangers: 0, speaks: 0 })
    expect((await box.hear(await sealLive(room, text, a.session, NOW), 0, ''))!.identity).toBe(a.id)
  })
  it('hears those already vouched for through a flood of new keys in the room itself', async () => {
    const box = inbox(), a = someone()
    expect((await box.hear(await sealLive(room, writeLive(still({ k: a.k })).text, a.session, NOW), 0, ''))!.identity).toBe(a.id)
    const junk = await sealLive(room, writeLive(still()).text, generateSecretKey(), NOW)
    let next = 0
    for (let ms = 0; ms < 10_000; ms += 10) {
      await box.hear({ ...junk, pubkey: ms.toString(16).padStart(64, '0') }, ms, '')
      if (ms % 1_000 === 0) expect((await box.hear(await sealLive(room, writeLive(still({ t: NOW * 1_000 + ++next })).text, a.session, NOW), ms, ''))!.identity).toBe(a.id)
    }
    expect(box.dropped.flood).toBeGreaterThan(700)
    expect(box.remembered.strangers).toBeLessThanOrEqual(200)
  })
  it('forgets who a session spoke for with the session, and when it speaks for another', async () => {
    let now = NOW
    const box = inbox(() => now), a = someone(), b = someone()
    const say = async (sk: Uint8Array, k?: Record<string, unknown>): Promise<string | null> => (await box.hear(await sealLive(room, writeLive(still(k ? { k } : {})).text, sk, now), 0, ''))!.identity
    expect(await say(a.session, a.k)).toBe(a.id)
    // The same key, vouched for by somebody else a little later.
    expect(await say(a.session, signAs(b.sk)(voucherTemplate(a.pub, NOW + 5)) as unknown as Record<string, unknown>)).toBe(b.id)
    expect(box.remembered).toEqual({ known: 1, strangers: 0, speaks: 1 })
    now = NOW + VOUCHER_S + 10
    expect(await say(a.session)).toBeNull()
    expect(box.remembered).toEqual({ known: 0, strangers: 1, speaks: 0 })
  })
})

describe('the rooms heard', () => {
  it('is your own in the middle of one, and up to eight at a corner', () => {
    const base = { x: 4_096n * 9n, y: 4_096n * 9n, z: 4_096n * 9n }
    const at = (d: bigint): string[] => roomsNear({ x: base.x + d, y: base.y + d, z: base.z + d }).map(roomId)
    expect(at(2_048n)).toEqual([roomId(base)])
    expect(at(10n)).toHaveLength(8)
    expect(at(10n)[0]).toBe(roomId(base))
    expect(roomsNear({ x: base.x + 511n, y: base.y + 2_000n, z: base.z + 2_000n })).toHaveLength(2)
    expect(roomsNear({ x: 1n, y: 1n, z: 1n })).toHaveLength(1)
  })
  it('lets a room go a little later than it takes it', () => {
    const base = { x: 4_096n * 9n, y: 4_096n * 9n, z: 4_096n * 9n }, at = { x: base.x + 540n, y: base.y + 2_000n, z: base.z + 2_000n }
    const before = roomId({ ...base, x: base.x - 4_096n })
    expect(roomsNear(at).map(roomId)).not.toContain(before)
    expect(roomsNear(at, new Set([before])).map(roomId)).toContain(before)
  })
})
