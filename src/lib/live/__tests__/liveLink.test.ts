/** link.ts and host.ts, by the app's own road: who is told what, how often, and what a relay that does not take it costs. */
import { describe, expect, it, vi } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { openLive } from '../envelope'
import { readLive, type LiveMessage } from '../message'
import type { LinkDeps } from '../link'
import { Town, keyOf, type Device } from './town'
import { ORIGIN } from './harness'

// Real signatures, a crowd's worth: slow on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

/** Well inside one room, wherever ORIGIN lies in it. */
const MID = { x: 1_000, y: 1_000, z: 1_000 }
const stand = (x = 0) => () => ({ x: MID.x + x, y: MID.y, z: MID.z })
const walk = (x = 0, speed = 4) => (ms: number) => ({ x: MID.x + x, y: MID.y, z: MID.z + Math.abs((((ms / 1_000) * speed) % 200) - 100) })
const told = async (t: Town, d: Device, since = 0): Promise<LiveMessage[]> => Promise.all(t.by(d, since).map(async (e) => {
  const { key } = keyOf({ x: ORIGIN.x + BigInt(MID.x), y: ORIGIN.y + BigInt(MID.y), z: ORIGIN.z + BigInt(MID.z) })
  return readLive((await openLive(e, key))!)!
}))

describe('alone', () => {
  it('asks once who is here, tells nobody anything else, and never asks the signer', async () => {
    const t = new Town(), a = t.add(walk())
    await t.run(60_000)
    expect(t.sent).toHaveLength(1)
    const [m] = await told(t, a)
    expect(m.q).toBe(1)
    expect(m.k).toBeUndefined()
    expect(a.asked).toBe(0)
  })
})

describe('two who are near', () => {
  it('find each other, vouch once, and are heard every second while they walk', async () => {
    const t = new Town(), a = t.add(walk())
    await t.run(10_000)
    const b = t.add(stand(5))
    await t.run(20_000)
    expect(a.asked).toBe(1)
    expect(b.asked).toBe(1)
    expect(a.heard.every((h) => h.identity === b.id)).toBe(true)
    const late = b.heard.filter((h) => h.ms > 20_000)
    expect(late.length).toBeGreaterThanOrEqual(9)
    expect(late.length).toBeLessThanOrEqual(11)
    // The one standing still speaks every fifteen seconds.
    expect((await told(t, b, 15_000)).length).toBeLessThanOrEqual(2)
    // No key of theirs is ever on the outside.
    for (const s of t.sent) { expect(JSON.stringify(s.ev)).not.toContain(a.id); expect(JSON.stringify(s.ev)).not.toContain(b.id) }
  })
  it('sends nothing at all from the moment one goes LOCAL: no goodbye, and not the walk it was gathering', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(stand(5))
    await t.run(15_500)
    const n = t.by(a).length
    expect(n).toBeGreaterThan(5)
    a.speaks = false
    await t.run(60_000)
    expect(t.by(a)).toHaveLength(n)
    // Nobody else is there to be told, so the other goes quiet too: a listener who tells nothing is not known of.
    const from = t.ms
    await t.run(60_000)
    expect(t.by(b, from)).toHaveLength(0)
  })
  it('are heard by a third who tells nothing', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(walk(5)), c = t.add(stand(9))
    c.speaks = false
    await t.run(20_000)
    expect(t.by(c)).toHaveLength(0)
    expect(c.asked).toBe(0)
    expect(new Set(c.heard.map((h) => h.identity))).toEqual(new Set([a.id, b.id]))
  })
  it('hears nothing and tells nothing in a tab nobody sees', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(walk(5))
    await t.run(10_000)
    a.here = false
    a.link.sleep(5_000 + t.ms)
    await t.run(500)
    const n = t.by(a).length, h = a.heard.length
    expect(t.subs.map((s) => s.d)).toEqual([b])
    await t.run(20_000)
    expect(t.by(a)).toHaveLength(n)
    expect(a.heard).toHaveLength(h)
  })
})

describe('far apart, fast, and in a crowd', () => {
  it('tells somebody a long way off every fifteen seconds only', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(stand(900))
    await t.run(60_000)
    expect(b.heard.length).toBeGreaterThan(1)
    expect(t.by(a, 10_000).length).toBeLessThanOrEqual(5)
  })
  it('is silent over 96 gibsons a second, falls aside', async () => {
    const t = new Town(), run = (speed: number, mode: number) => (ms: number) => ({ x: MID.x, z: MID.z, mode, y: MID.y + (ms > 10_000 ? -((ms - 10_000) / 1_000) * speed : 0) })
    const a = t.add(run(150, 2)), f = t.add(run(150, 1))
    t.add(stand(5))
    await t.run(16_000)
    expect(t.by(a, 12_000)).toHaveLength(0)
    expect(t.by(f, 12_000).length).toBeGreaterThan(2)
  })
  it('speaks half as often with more than ten near', async () => {
    const t = new Town(), a = t.add(walk())
    for (let i = 0; i < 13; i++) t.add(stand(i + 2))
    await t.run(20_000)
    const n = t.by(a, 10_000).length
    expect(n).toBeGreaterThanOrEqual(4)
    expect(n).toBeLessThanOrEqual(6)
  })
  it('is answered over three seconds, not all at once, and once each however many ask', async () => {
    const t = new Town(), ds: Device[] = []
    for (let i = 0; i < 12; i++) ds.push(t.add(stand(i), { random: () => i / 12 }))
    await t.run(30_000)
    const from = t.ms
    t.add(stand(30)); t.add(stand(31))
    await t.run(4_000)
    const answers = t.sent.filter((s) => s.ms > from && ds.some((d) => t.sessionOf(d) === s.ev.pubkey)).map((s) => s.ms)
    for (const d of ds) expect(t.by(d, from).length).toBeLessThanOrEqual(3)
    expect(new Set(answers).size).toBeGreaterThan(6)
  })
  it('never lets more than six leave at once, nor two a second after', async () => {
    // Jumping back and forth is what makes the most messages.
    const t = new Town()
    const a = t.add((ms) => ({ x: MID.x + (Math.floor(ms / 100) % 2) * 50, y: MID.y, z: MID.z, jump: ms % 100 === 0 ? 1 : undefined }))
    t.add(stand(5))
    await t.run(20_000)
    expect(t.by(a, 10_000).length).toBeLessThanOrEqual(21)
  })
})

describe('a device too slow to say what it does', () => {
  const asks = async (t: Town, d: Device, since = 0): Promise<number> => (await told(t, d, since)).filter((m) => m.q === 1).length
  const pair = async (): Promise<[Town, Device, Device]> => { const t = new Town(), a = t.add(walk()), b = t.add(walk(5)); await t.run(10_000); return [t, a, b] }
  for (const [what, every, ms] of [['under a frame a second for 70 s', 1_200, 70_000], ['not a frame for a minute', 60_000, 60_000]] as const) it(`both of them, ${what}: they find each other again within three seconds, in the same room`, async () => {
    const [t, a, b] = await pair()
    a.every = b.every = every
    await t.run(ms)
    const from = t.ms
    if (every < ms) for (const d of [a, b]) { expect(d.link.heardCount).toBe(0); expect(t.by(d, from - 45_000)).toHaveLength(0) }
    a.every = b.every = 0
    await t.run(3_000)
    for (const d of [a, b]) { expect(d.heard.filter((h) => h.ms > from).length).toBeGreaterThan(0); expect(d.link.nearCount).toBe(1) }
    await t.run(30_000)
    for (const d of [a, b]) { expect(await asks(t, d, from)).toBe(1); expect(d.heard.filter((h) => h.ms > from + 3_000).length).toBeGreaterThan(25) }
  })
  it('one of them for two minutes, the other in time and walking: the slow one asks, and both are back', async () => {
    const [t, a, b] = await pair()
    a.every = 1_200
    await t.run(120_000)
    for (const d of [a, b]) expect(d.link.heardCount).toBe(0)
    a.every = 0
    const from = t.ms
    await t.run(4_000)
    for (const d of [a, b]) expect(d.heard.filter((h) => h.ms > from).length).toBeGreaterThan(0)
    expect([await asks(t, a, from), await asks(t, b, from)]).toEqual([1, 0])
  })
  it('one after the other, whenever they come back', async () => {
    for (const first of [38_000, 44_000, 46_000, 60_000]) for (const later of [500, 4_000, 50_000]) {
      const [t, a, b] = await pair()
      a.every = b.every = 1_200
      await t.run(first)
      a.every = 0
      await t.run(later)
      b.every = 0
      const from = t.ms
      await t.run(4_000)
      for (const d of [a, b]) expect(d.heard.filter((h) => h.ms > from).length, `${first} ${later}`).toBeGreaterThan(0)
    }
  })
  it('asks nothing more when nobody has been silent: not for a stumble now and then, not at two frames a second, not standing at less than one', async () => {
    for (const how of ['stumbles', 'two a second', 'stands'] as const) {
      const t = new Town(), a = t.add(how === 'stands' ? stand() : walk()), b = t.add(how === 'stands' ? stand(5) : walk(5))
      await t.run(10_000)
      const before = [await asks(t, a), await asks(t, b)]
      for (let i = 0; i < 30; i++) {
        a.every = b.every = how === 'stumbles' ? 1_300 : how === 'stands' ? 1_400 : 500
        await t.run(how === 'stumbles' ? 1_300 : 4_000)
        if (how === 'stumbles') { a.every = b.every = 0; await t.run(2_700) }
      }
      a.every = b.every = 0
      await t.run(5_000)
      expect([await asks(t, a), await asks(t, b)], how).toEqual(before)
    }
  })
  it('alone asks nothing more either', async () => {
    const t = new Town(), a = t.add(walk())
    await t.run(5_000)
    a.every = 1_200
    await t.run(80_000)
    a.every = 0
    await t.run(20_000)
    expect(t.sent).toHaveLength(1)
  })
})

describe('LOCAL, the switch and the account, asked again as a message leaves', () => {
  for (const [what, change] of [
    ['LOCAL', (_t: Town, a: Device) => { a.speaks = false }],
    ['a hidden tab', (t: Town, a: Device) => { a.here = false; a.link.sleep(5_000 + t.ms) }],
    ['another account', (t: Town, a: Device) => { a.link.leave(5_000 + t.ms); a.here = false }],
  ] as const) it(`throws away one already sealed: ${what}`, async () => {
    const t = new Town(), a = t.add(walk())
    t.add(stand(5))
    await t.run(10_000)
    const session = t.sessionOf(a)
    let at = 0
    const n = t.sent.filter((s) => s.ev.pubkey === session).length
    // The next seal of theirs is made, and the change comes before it is sent.
    const real = a.link as unknown as { deps: LinkDeps }
    const signs = real.deps.signSession
    real.deps.signSession = (x, k) => { const e = signs(x, k); if (!at) { at = t.ms; change(t, a) } return e }
    await t.run(20_000)
    expect(at).toBeGreaterThan(0)
    expect(t.sent.filter((s) => s.ev.pubkey === session)).toHaveLength(n)
  })
})

describe('a signer that has to be asked', () => {
  it('is asked once as you log in, alone or not, and never because somebody came', async () => {
    const t = new Town(), a = t.add(walk(), { silent: false })
    await t.run(10_000)
    expect(a.asked).toBe(1)
    t.add(stand(5)); t.add(stand(9))
    await t.run(90_000)
    expect(a.asked).toBe(1)
    expect((await told(t, a)).some((m) => m.k)).toBe(true)
  })
  it('that was not there at the login is not asked while you play: nothing is shared, and the others are still heard', async () => {
    const t = new Town(), a = t.add(walk(), { silent: false })
    const signs = a.sign
    a.sign = async () => { a.asked++; throw new Error('the signer did not answer in time') }
    await t.run(5_000)
    expect(a.asked).toBe(1)
    a.sign = signs
    const from = t.ms, b = t.add(walk(5)), c = t.add(stand(9))
    await t.run(90_000)
    expect(a.asked).toBe(1)
    expect(t.by(a, from)).toEqual([])
    expect(new Set(a.heard.map((h) => h.identity))).toEqual(new Set([b.id, c.id]))
    // LIVE or the setting turned on: that is a moment to ask.
    a.link.moment(5_000 + t.ms)
    await t.run(10_000)
    expect(a.asked).toBe(2)
    expect(b.heard.some((h) => h.identity === a.id)).toBe(true)
  })
  it('is asked once more when the day of its voucher ends, at the next pause; a key on the device renews by itself', async () => {
    for (const silent of [false, true]) {
      const t = new Town(), a = t.add(walk(), { silent }), b = t.add(stand(5))
      await t.run(10_000)
      expect(a.asked).toBe(1)
      const day = (): void => { (a.link as unknown as { session: { until: number } }).session.until = 0 }
      day()
      let from = t.ms
      await t.run(30_000)
      // In the middle of play nobody is asked, and until then nothing is shared.
      expect(a.asked).toBe(silent ? 2 : 1)
      expect(b.heard.some((h) => h.ms > from + 5_000)).toBe(silent)
      expect(a.heard.some((h) => h.ms > from)).toBe(true)
      if (silent) continue
      a.pause = true
      from = t.ms
      await t.run(10_000)
      expect(a.asked).toBe(2)
      expect(b.heard.some((h) => h.identity === a.id && h.ms > from)).toBe(true)
      await t.run(60_000)
      expect(a.asked).toBe(2)
      // And no answer to it is the end of it, at every pause after.
      a.sign = async () => { a.asked++; throw new Error('the signer did not answer in time') }
      day()
      await t.run(120_000)
      expect(a.asked).toBe(3)
    }
  })
})

describe('a signer owed a question', () => {
  /** Told of by name, by the other. */
  const known = (b: Device, a: Device, from: number): boolean => b.heard.some((h) => h.identity === a.id && h.ms > from)
  it('is asked after the first message was lost, at the next pause and once', async () => {
    const t = new Town(), a = t.add(walk(), { silent: false }), b = t.add(stand(5))
    t.relay = 'never answers'
    await t.run(15_000)
    t.relay = 'takes it'
    await t.run(75_000)
    // The relay takes it by now, long after the login: they are walking, so nobody is asked.
    expect(a.link.state).toBe('open')
    expect(a.asked).toBe(0)
    const from = t.ms
    a.pause = true
    await t.run(10_000)
    expect(a.asked).toBe(1)
    expect(known(b, a, from)).toBe(true)
    await t.run(60_000)
    expect(a.asked).toBe(1)
  })
  it('is asked after a first minute in the tutorial or a game', async () => {
    const t = new Town(), a = t.add(walk(), { silent: false })
    t.add(stand(5))
    a.speaks = false
    await t.run(90_000)
    a.speaks = true
    await t.run(20_000)
    expect(a.asked).toBe(0)
    a.pause = true
    await t.run(10_000)
    expect(a.asked).toBe(1)
  })
  it('is not asked at a pause when nothing is owed: it answered, it failed, or the relay takes none of it', async () => {
    const t = new Town(), a = t.add(walk(), { silent: false }), b = t.add(walk(5), { silent: false })
    b.sign = async () => { b.asked++; throw new Error('the signer did not answer in time') }
    a.pause = b.pause = true
    await t.run(200_000)
    expect([a.asked, b.asked]).toEqual([1, 1])
    const u = new Town(), c = u.add(walk(), { silent: false })
    c.pause = true; u.relay = 'refuses it'
    await u.run(120_000)
    expect(c.asked).toBe(0)
  })
})

describe('a clock that is wrong at first', () => {
  for (const skew of [120_000, -120_000, 600_000]) it(`${skew / 1_000} s off: who is here is asked again once it is put right, and they are told of from then on`, async () => {
    const t = new Town(), a = t.add(walk(), { skew }), b = t.add(stand(5))
    b.here = false
    await t.run(500)
    b.here = true
    await t.run(1_500)
    a.skew = 0; a.corrected++
    const from = t.ms
    await t.run(12_000)
    expect(a.heard.some((h) => h.identity === b.id)).toBe(true)
    expect(b.heard.filter((h) => h.identity === a.id && h.ms > from).length).toBeGreaterThan(4)
    expect((await told(t, a, from)).some((m) => m.q === 1)).toBe(true)
  })
  it('a signer asked while it was four minutes fast: they are told of by name once it is right, and it is not asked again', async () => {
    const t = new Town(), a = t.add(walk(), { silent: false, skew: 240_000 }), b = t.add(stand(5))
    await t.run(5_000)
    expect(a.asked).toBe(1)
    a.skew = 0; a.corrected++
    const from = t.ms
    await t.run(15_000)
    expect(a.asked).toBe(1)
    expect(b.heard.filter((h) => h.identity === a.id && h.ms > from).length).toBeGreaterThan(4)
  })
})

describe('identities made up by the dozen', () => {
  it('twenty-one of them with no chain here do not slow the room; with one they do', async () => {
    for (const real of [false, true]) {
      const t = new Town(), a = t.add(walk()), b = t.add(stand(5))
      for (let i = 0; i < 21; i++) { const d = t.add(stand(i + 10)); if (!real) t.chainless.add(d.id) }
      await t.run(30_000)
      const n = t.by(a, 20_000).length
      expect(a.link.nearCount).toBe(real ? 22 : 1)
      if (real) expect(n).toBeLessThanOrEqual(6)
      else expect(n).toBeGreaterThanOrEqual(9)
      expect(b.heard.length).toBeGreaterThan(0)
    }
  })
  it('somebody whose chain is read a while after they are heard is near from then on', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(stand(5))
    t.chainless.add(b.id)
    await t.run(20_000)
    expect(t.by(a, 5_000).length).toBeLessThanOrEqual(3)
    t.chainless.clear()
    const from = t.ms
    await t.run(10_000)
    expect(t.by(a, from).length).toBeGreaterThanOrEqual(8)
  })
})

describe('a store that will not open', () => {
  it('once is tried again, and the voucher in it is used', async () => {
    const t = new Town(), sk = generateSecretKey(), first = t.add(walk(), { sk })
    t.add(stand(5))
    await t.run(10_000)
    first.here = false; first.link.sleep(5_000 + t.ms)
    const again = t.add(walk(), { sk, kept: first.kept, shut: 1 })
    await t.run(15_000)
    expect(again.asked).toBe(0)
    expect(t.by(again).length).toBeGreaterThan(3)
  })
  it('again and again is done without', async () => {
    const t = new Town(), a = t.add(walk(), { shut: 100 })
    t.add(stand(5))
    await t.run(30_000)
    expect(a.asked).toBe(1)
    expect(t.by(a).length).toBeGreaterThan(3)
  })
})

describe('a relay that does not take it', () => {
  it('is asked once, and then there is no subscription, no message and no signer, for an hour', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(stand(5))
    t.relay = 'refuses it'
    await t.run(60_000)
    expect(t.sent).toHaveLength(2)
    expect(t.subs).toEqual([])
    expect(a.asked + b.asked).toBe(0)
    expect(a.link.state).toBe('closed')
    expect(a.heard).toEqual([])
  })
  it('is asked again a minute after no answer', async () => {
    const t = new Town()
    t.add(walk())
    t.relay = 'never answers'
    await t.run(65_000)
    expect(t.sent).toHaveLength(1)
    await t.run(10_000)
    expect(t.sent).toHaveLength(2)
  })
  it('is not given up on for being busy', async () => {
    const t = new Town(), a = t.add(walk())
    t.relay = 'too many'
    await t.run(5_000)
    expect(a.link.state).toBe('unknown')
    expect(t.subs).toHaveLength(1)
  })
})

describe('who is let through', () => {
  it('is not you on another device, nor somebody muted', async () => {
    const t = new Town(), sk = generateSecretKey(), muted = generateSecretKey()
    const a = t.add(walk(), { sk, ignores: (id) => id === getPublicKey(muted) })
    t.add(stand(3), { sk })
    t.add(walk(5), { sk: muted })
    await t.run(15_000)
    expect(a.heard).toEqual([])
  })
  it('is somebody else after a change of identity, by another key, and the last one\'s is deleted', async () => {
    const t = new Town(), a = t.add(walk()), b = t.add(stand(5))
    await t.run(15_000)
    const was = t.sessionOf(a), n = t.by(a).length
    expect(Object.keys(a.kept)).toEqual([a.id])
    a.sk = generateSecretKey()
    const old = a.id
    a.id = getPublicKey(a.sk)
    const { finalizeEvent } = await import('nostr-tools/pure')
    a.sign = async (x) => { a.asked++; return finalizeEvent(x as never, a.sk) as never }
    const from = t.ms
    await t.run(15_000)
    expect(t.sessionOf(a)).not.toBe(was)
    expect(t.sent.filter((s) => s.ev.pubkey === was && s.ms > from)).toEqual([])
    expect(n).toBeGreaterThan(1)
    expect(Object.keys(a.kept)).toEqual([a.id])
    expect(b.heard.filter((h) => h.ms > from + 1_000).every((h) => h.identity === a.id && h.identity !== old)).toBe(true)
  })
  it('asks the signer again no sooner than told to, after a no', async () => {
    const t = new Town(), a = t.add(walk())
    t.add(stand(5))
    a.sign = async () => { a.asked++; throw new Error('no') }
    await t.run(30_000)
    expect(a.asked).toBe(1)
    expect((await told(t, a)).every((m) => m.k === undefined && m.q === 1)).toBe(true)
  })
})
