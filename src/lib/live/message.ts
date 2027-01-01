/**
 * message.ts - a live message: what is inside one ephemeral event about what
 * somebody's body is doing now (the draft DECK "Live state" §2;
 * onosendai/ideation/LIVE-STATE-2026-12-21.md). JSON with one-letter names.
 *
 * This is the plain text only. The event round it, its seal and its session
 * key come with step 2; sealedEventBytes already counts them, so a message
 * that is written here always fits.
 *
 * `readLive` holds every rule a reader has: a message that breaks a REQUIRED
 * field is nothing at all, any other broken field is left out alone, and
 * what a reader does not know it passes by. `writeLive` never writes one
 * that `readLive` would refuse.
 *
 * Three things the draft did not say, needed in practice and written here:
 *  - `j` is 1 for a hop, which may glide when it is short, and 2 for a real
 *    jump (a respawn, a hyperjump, another plane), which never does. With one
 *    value a respawn nearby could not be told from a hop.
 *  - one path point with a `g` above 0 stands there for that long, so
 *    somebody who plays without moving needs no second copy of a place.
 *  - aboard a ship that flies, each look point may carry the ship's top
 *    after its direction (2.71.0): one `u` for a whole message cannot say a
 *    loop or a roll. A 2.70 reader reads the first four parts and passes the
 *    rest by, as every reader does with what it does not know.
 */

import { CLIENT_TAG } from '../client'
import type { Position } from '../space'
import { EVENT_MAX_BYTES, MAX_BENDS, MAX_ITEMS, MAX_LOOKS, MAX_NOTES, MAX_POINTS, NEXT_MAX_MS, NEXT_MIN_MS, PER_GIBSON, ROOM_GIBSONS, SPAN_MAX_MS } from './tuning'

export const LIVE_VERSION = 1

/** How somebody moves from a point on: 0 on foot, 1 in the air, 2 flying, 3 aboard a ship. Any other is drawn as on foot. */
export const ON_FOOT = 0, IN_AIR = 1, FLYING = 2, ABOARD = 3

/** Milliseconds after `t`, the place in sixteenths of a gibson from the room's base, and the mode from here on. */
export type PathPoint = [dt: number, x: number, y: number, z: number, mode: number]
/**
 * Milliseconds after `t` and a direction, each part -127 to 127; aboard a ship that flies, its top then too, the same way,
 * so a ship looping, rolled or upside down is turned for others as it is (a reader without it goes by `u`).
 */
export type LookPoint = [dt: number, x: number, y: number, z: number, ux?: number, uy?: number, uz?: number]
export type HeldPoint = [dt: number, item: string]
export type ShipState = [kind: string, step: number, burn: number, colour?: string]
export type Note = [dt: number, pitch: number, loudness: number, length?: number, bends?: Array<[number, number]>]

export interface LiveMessage {
  v: 1
  /** When the stretch it covers began, Unix ms by the sender's clock. */
  t: number
  /** How long that stretch is, ms. */
  g: number
  /** The next message comes within this many ms. */
  w: number
  p: 0 | 1
  m: PathPoint[]
  l?: LookPoint[]
  u?: [number, number, number]
  h?: HeldPoint[]
  j?: 1 | 2
  s?: ShipState
  n?: Note[]
  /** The voucher, an event of kind 23336: checked with the session key, in step 2. */
  k?: Record<string, unknown>
  q?: 1
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** `raw` as a list of 1 to `max` things that all read, or nothing. */
function listOf<T>(raw: unknown, max: number, read: (one: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > max) return null
  const out: T[] = []
  for (const one of raw) {
    const r = read(one)
    if (r === null) return null
    out.push(r)
  }
  return out
}
const inOrder = (list: ReadonlyArray<readonly [number, ...unknown[]]>): boolean => list.every((p, i) => i === 0 || p[0] >= list[i - 1][0])

const SIDE = ROOM_GIBSONS * PER_GIBSON - 1
const SAFE = Number.MAX_SAFE_INTEGER

function readPath(raw: unknown, g: number): PathPoint[] | null {
  const m = listOf<PathPoint>(raw, MAX_POINTS, (p) => (Array.isArray(p) && p.length >= 5 && isInt(p[0], 0, g) && isInt(p[1], 0, SIDE) && isInt(p[2], 0, SIDE) && isInt(p[3], 0, SIDE) && isInt(p[4], 0, 255) ? [p[0], p[1], p[2], p[3], p[4]] : null))
  if (!m || m[0][0] !== 0) return null
  for (let i = 1; i < m.length; i++) if (m[i][0] <= m[i - 1][0]) return null
  return m.length > 1 && m[m.length - 1][0] !== g ? null : m
}

function readDirection(p: unknown[], at: number): [number, number, number] | null {
  const x = p[at], y = p[at + 1], z = p[at + 2]
  return isInt(x, -127, 127) && isInt(y, -127, 127) && isInt(z, -127, 127) && (x !== 0 || y !== 0 || z !== 0) ? [x, y, z] : null
}

function readLooks(raw: unknown, g: number): LookPoint[] | null {
  const l = listOf<LookPoint>(raw, MAX_LOOKS, (p) => {
    if (!Array.isArray(p) || !isInt(p[0], 0, g)) return null
    const d = readDirection(p, 1)
    if (!d) return null
    // A top that does not read is left out alone: the look stands.
    const top = p.length >= 7 ? readDirection(p, 4) : null
    return top ? [p[0], d[0], d[1], d[2], top[0], top[1], top[2]] : [p[0], d[0], d[1], d[2]]
  })
  return l && inOrder(l) ? l : null
}

const ITEM = /^(tool:.+|block:\d+)?$/
function readHeld(raw: unknown, g: number): HeldPoint[] | null {
  const h = listOf<HeldPoint>(raw, MAX_ITEMS, (p) => (Array.isArray(p) && isInt(p[0], 0, g) && typeof p[1] === 'string' && p[1].length <= 48 ? [p[0], ITEM.test(p[1]) ? p[1] : ''] : null))
  return h && inOrder(h) ? h : null
}

function readShip(raw: unknown): ShipState | null {
  if (!Array.isArray(raw) || typeof raw[0] !== 'string' || raw[0].length < 1 || raw[0].length > 48 || !isInt(raw[1], 0, 255) || !isInt(raw[2], 0, 100)) return null
  return typeof raw[3] === 'string' && /^#[0-9a-f]{6}$/i.test(raw[3]) ? [raw[0], raw[1], raw[2], raw[3]] : [raw[0], raw[1], raw[2]]
}

function readNotes(raw: unknown, g: number): Note[] | null {
  const n = listOf<Note>(raw, MAX_NOTES, (p) => {
    if (!Array.isArray(p) || !isInt(p[0], 0, g) || !isInt(p[1], 0, 127) || !isInt(p[2], 1, 127)) return null
    const note: Note = [p[0], p[1], p[2]]
    if (isInt(p[3], 0, 60_000)) note[3] = p[3]
    const bends = listOf<[number, number]>(p[4], MAX_BENDS, (b) => (Array.isArray(b) && isInt(b[0], 0, 60_000) && isInt(b[1], -9_600, 9_600) ? [b[0], b[1]] : null))
    if (bends && note[3] !== undefined) note[4] = bends
    return note
  })
  return n && inOrder(n) ? n : null
}

/** A message from its plain text, or null when it is not one this reader may use. */
export function readLive(text: string): LiveMessage | null {
  if (text.length > EVENT_MAX_BYTES) return null
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return null }
  if (!isObject(raw) || raw.v !== LIVE_VERSION) return null
  const { t, g, w, p } = raw
  if (!isInt(t, 0, SAFE) || !isInt(g, 0, SPAN_MAX_MS) || !isInt(w, NEXT_MIN_MS, NEXT_MAX_MS) || (p !== 0 && p !== 1)) return null
  const m = readPath(raw.m, g)
  if (!m) return null
  const out: LiveMessage = { v: LIVE_VERSION, t, g, w, p, m }
  const l = readLooks(raw.l, g)
  if (l) out.l = l
  const u = Array.isArray(raw.u) ? readDirection(raw.u, 0) : null
  if (u) out.u = u
  const h = readHeld(raw.h, g)
  if (h) out.h = h
  if (raw.j === 1 || raw.j === 2) out.j = raw.j
  const s = readShip(raw.s)
  if (s) out.s = s
  const n = readNotes(raw.n, g)
  if (n) out.n = n
  if (isObject(raw.k)) out.k = raw.k
  if (raw.q === 1) out.q = 1
  return out
}

/**
 * The bytes of the whole signed event round a plain text of `plain` bytes:
 * the NIP-01 JSON with a `d` and the client tag, and the content as the payload of spec
 * §7.6 (base64 of a 12 byte nonce, the cipher text and a 16 byte tag).
 */
export function sealedEventBytes(plain: number): number {
  return EVENT_FRAME + 4 * Math.ceil((12 + plain + 16) / 3)
}
const EVENT_FRAME = JSON.stringify({ id: 'a'.repeat(64), pubkey: 'a'.repeat(64), created_at: 1_798_000_000, kind: 23335, tags: [['d', 'a'.repeat(64)], CLIENT_TAG], content: '', sig: 'a'.repeat(128) }).length

const bytes = new TextEncoder()
const fits = (text: string): boolean => sealedEventBytes(bytes.encode(text).length) <= EVENT_MAX_BYTES

export interface Written {
  text: string
  /** The voucher did not fit, and is owed in the next message. */
  voucherOwed: boolean
}

/** A message as its plain text. Too big for the relay, it gives up its notes' bends first and then its voucher; its notes never. */
export function writeLive(msg: LiveMessage): Written {
  let text = JSON.stringify(msg)
  if (fits(text)) return { text, voucherOwed: false }
  const less: LiveMessage = { ...msg }
  if (less.n) {
    less.n = less.n.map((n) => (n.length > 4 ? (n.slice(0, 4) as Note) : n))
    text = JSON.stringify(less)
    if (fits(text)) return { text, voucherOwed: false }
  }
  const voucherOwed = less.k !== undefined
  delete less.k
  text = JSON.stringify(less)
  if (!fits(text)) throw new Error('live message: too big even without its voucher')
  return { text, voucherOwed }
}

// ---------- Places ----------

const LOW = BigInt(ROOM_GIBSONS - 1)

/** The corner of the room a gibson is in. */
export function roomBase(p: Position): Position {
  return { x: p.x & ~LOW, y: p.y & ~LOW, z: p.z & ~LOW }
}

export const samePosition = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z

/** One axis of a place `v` gibsons from `origin`, in sixteenths from the room's base, held inside the room. */
export function toRoom(v: number, origin: bigint, base: bigint): number {
  const s = Math.round((Number(origin - base) + v) * PER_GIBSON)
  return s <= 0 ? 0 : s > SIDE ? SIDE : s
}
