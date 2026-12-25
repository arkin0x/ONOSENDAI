/**
 * town.ts - several devices round one small relay on one fixed clock, each
 * with the link the app runs (link.ts), real keys, real seals and real
 * signatures, for the tests of who is told what. No socket is opened.
 */
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { NostrEvent } from '../../events'
import { regionKeyAt } from '../../shardCrypto'
import type { Position } from '../../space'
import type { Heard } from '../inbox'
import { LiveLink, type LinkDeps } from '../link'
import type { Told } from '../told'
import { roomBase } from '../message'
import type { KeptSession } from '../session'
import type { LiveFrame } from '../writer'
import { EPOCH, ORIGIN } from './harness'

export const holds = (e: NostrEvent): boolean => { try { return verifyEvent(JSON.parse(JSON.stringify(e)) as never) } catch { return false } }

// Seals are made off this thread: a frame is over once all of them are.
let sealing = 0
const subtle = globalThis.crypto.subtle
for (const name of ['encrypt', 'decrypt', 'importKey'] as const) {
  const real = subtle[name].bind(subtle) as (...a: unknown[]) => Promise<unknown>
  Object.defineProperty(subtle, name, { configurable: true, value: (...a: unknown[]) => { sealing++; return real(...a).finally(() => { sealing-- }) } })
}
async function settle(): Promise<void> {
  do await new Promise((r) => setImmediate(r)); while (sealing > 0)
}

const keys = new Map<string, { lookupId: string; key: Uint8Array }>()
export function keyOf(at: Position): { lookupId: string; key: Uint8Array } {
  const b = roomBase(at), id = `${b.x},${b.y},${b.z}`
  let k = keys.get(id)
  if (!k) { const r = regionKeyAt(b, 12, 14); keys.set(id, k = { lookupId: r.lookupId, key: r.key }) }
  return k
}

/** What a relay does with a message: today's refuses the kind; one that takes it; one that says nothing; one that is busy. */
export type Relay = 'takes it' | 'refuses it' | 'never answers' | 'too many'

export interface Pose { x: number; y?: number; z?: number; mode?: number; jump?: 1 | 2; plane?: 0 | 1 }
export interface Device {
  link: LiveLink
  id: string
  sk: Uint8Array
  asked: number
  heard: Array<Heard & { identity: string; ms: number; distance: number }>
  kept: Record<string, KeptSession>
  pose: (ms: number) => Pose
  speaks: boolean
  here: boolean
  /** How far apart it draws its frames, ms: 0 as often as the town ticks. */
  every: number
  framed: number
  /** A key on the device itself; else a signer that has to be asked. */
  silent: boolean
  /** Standing about, with a panel open or MAIN just opened: a moment a signer may be asked in. */
  pause: boolean
  /** How far its clock is off, ms, and how often that has been put right. */
  skew: number
  corrected: number
  /** How often its store fails to open before it does. */
  shut: number
  sign: (t: object) => Promise<NostrEvent>
}

export class Town {
  ms = 0
  relay: Relay = 'takes it'
  /** Everything a relay was handed, and when. */
  sent: Array<{ ev: NostrEvent; ms: number; taken: boolean }> = []
  /** Everything it handed on: bytes and messages by device. */
  out = new Map<Device, { n: number; bytes: number }>()
  subs: Array<{ d: Device; ids: string[]; on: Parameters<LinkDeps['subscribe']>[1]; ms: number }> = []
  subscribed = 0
  devices: Device[] = []
  /** Identities with no chain here, whatever they say. */
  chainless = new Set<string>()
  /** Run on the way from a message's seal to its leaving. */
  sealed: (() => void) | null = null
  private due: Array<{ at: number; go: () => void }> = []

  add(pose: (ms: number) => Pose, more: { random?: () => number; ignores?: (id: string) => boolean; sk?: Uint8Array; silent?: boolean; shut?: number; skew?: number; kept?: Record<string, KeptSession>; verify?: (e: NostrEvent) => boolean } = {}): Device {
    const sk = more.sk ?? generateSecretKey()
    const d = { id: getPublicKey(sk), sk, asked: 0, heard: [], kept: more.kept ?? {}, pose, speaks: true, here: true, every: 0, framed: -Infinity, pause: false, skew: more.skew ?? 0, corrected: 0, silent: more.silent ?? true, shut: more.shut ?? 0 } as unknown as Device
    d.sign = async (t) => { d.asked++; return finalizeEvent(t as never, sk) as unknown as NostrEvent }
    d.link = new LiveLink({
      nowS: () => (EPOCH + this.ms + d.skew) / 1_000,
      clock: () => d.corrected,
      pause: () => d.pause,
      here: (id) => !this.chainless.has(id),
      publish: (ev) => this.take(ev),
      subscribe: (ids, on) => {
        const s = { d, ids, on, ms: this.ms }
        this.subs.push(s); this.subscribed++
        this.due.push({ at: this.ms + 40, go: () => { if (this.subs.includes(s)) on.ready() } })
        return () => { this.subs = this.subs.filter((o) => o !== s) }
      },
      roomKey: async (b) => keyOf(b),
      store: { read: async () => { if (d.shut > 0) { d.shut--; throw new Error('will not open') } return { ...d.kept } }, write: (id, k, was) => { if (k) d.kept[id] = JSON.parse(JSON.stringify(k)) as KeptSession; else if (was === undefined || d.kept[id]?.secret === was) delete d.kept[id] } },
      sign: (t) => d.sign(t),
      signSession: (t, secret) => { const e = finalizeEvent(t as never, secret) as unknown as NostrEvent; this.sealed?.(); return e },
      silent: () => d.silent,
      may: (id) => d.speaks && d.here && id === d.id,
      stands: (id) => !this.chainless.has(id),
      verify: more.verify ?? holds,
      ignores: more.ignores,
      heard: (h, distance) => { d.heard.push({ ...h, ms: this.ms, distance }) },
      random: more.random,
    })
    this.devices.push(d)
    return d
  }

  private take(ev: NostrEvent): Promise<Told> {
    const taken = this.relay === 'takes it'
    // As it goes over a socket: text, with nothing on it that a relay does not send.
    const text = JSON.stringify(ev)
    this.sent.push({ ev: JSON.parse(text) as NostrEvent, ms: this.ms, taken })
    if (taken) {
      const room = ev.tags[0][1]
      for (const s of this.subs) if (s.ids.includes(room)) this.due.push({ at: this.ms + 80, go: () => {
        if (!this.subs.includes(s)) return
        const o = this.out.get(s.d) ?? { n: 0, bytes: 0 }
        o.n++; o.bytes += text.length + 80
        this.out.set(s.d, o)
        s.on.event(JSON.parse(text) as NostrEvent)
      } })
    }
    return new Promise((done) => { this.due.push({ at: this.ms + (this.relay === 'never answers' ? 10_000 : 40), go: () => done(taken ? 'ok' : this.relay === 'refuses it' ? 'unsupported' : this.relay === 'too many' ? 'limited' : 'failed') }) })
  }

  frameOf(d: Device): LiveFrame {
    const p = d.pose(this.ms)
    return { t: EPOCH + this.ms + d.skew, origin: ORIGIN, x: p.x, y: p.y ?? 0, z: p.z ?? 0, mode: p.mode ?? 0, plane: p.plane ?? 0, look: [0, 0, 1], up: [0, 1, 0], item: '', ship: null, jump: p.jump }
  }

  /** On by `ms`, twenty frames a second. */
  async run(ms: number): Promise<void> {
    const end = this.ms + ms
    while (this.ms < end) {
      this.ms += 50
      this.due.sort((a, b) => a.at - b.at)
      while (this.due.length && this.due[0].at <= this.ms) this.due.shift()!.go()
      for (const d of this.devices) if (d.here && this.ms - d.framed >= d.every) { d.framed = this.ms; d.link.frame(d.id, this.frameOf(d), d.speaks, 5_000 + this.ms) }
      await settle()
    }
  }

  /** What the relay was handed since `ms` by `d`'s session. */
  by(d: Device, since = 0): NostrEvent[] {
    return this.sent.filter((s) => s.ms > since && s.ev.pubkey === this.sessionOf(d)).map((s) => s.ev)
  }
  sessionOf(d: Device): string { return (d.link as unknown as { session: { pubkey: string } | null }).session?.pubkey ?? '' }
}
