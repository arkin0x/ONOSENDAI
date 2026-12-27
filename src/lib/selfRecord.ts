/**
 * selfRecord.ts - a private record of your own, the same on every device signed in as you, pure: its format, its merge
 * and its shards. The sync that reads and writes it is store/selfRecordSync.ts.
 *
 * WHY ONE MORE. The records that already follow a player (the hidden list, MINING, the inventory, the starred chunks,
 * the melodies) each grew their own format and merge. This is the same event and the same sealing, made general, so
 * that anything else a player builds up (the CODEX's watches and finds, the badges, starred places) syncs the same
 * way without one more hand-made format: owner, 2026-12-27, "assume that all codex stuff should be synced from day
 * one. no more shipping without sync".
 *
 * THE EVENT. NIP-78 app data, exactly as the hidden list's (lib/hidesRecord.ts): kind 30078, addressable, `d` =
 * `<prefix><i>`, i from 0 to MAX_SHARDS - 1. Not a Cyberspace kind, and the spec does not change. The content is
 * `1:<wrapped>:<body>`: `body` the shard's JSON, deflated and base64'd, sealed with NIP-44 v2 under a random 32-byte
 * record key; `wrapped` that key sealed from you to you by your signer. One signer decrypt per load opens every shard;
 * one encrypt, the first time only, wraps a new key. Only the `d` tag is public: nothing in the event says what you
 * watch, where you have been or what you have earned.
 *
 * THE RECORD. Named sections, each a map from a key to a value, with a merge of its own (SectionRule). A section's
 * merge must be commutative, associative and idempotent, so two devices that changed things offline come to the same
 * record whichever reads first, and nothing either holds is lost unless the other holds something newer for the same
 * key. A thing taken off a list keeps a tombstone in its own entry (lib/selfRecord.ts watchRule), so an older copy on
 * another device never brings it back.
 *
 * A SECTION THIS BUILD DOES NOT KNOW (a later build's) is carried through untouched: kept, and merged key by key by
 * a fixed order of their text, so nothing a newer client wrote is dropped by an older one.
 *
 * SHARDS. Most players need one. An entry goes in the shard its section and key pick (shardOf), so a new watch
 * changes one shard and only that one is signed again; more shards are used only when one would pass
 * MAX_SHARD_CHARS, and never fewer than the relay's copy used.
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { EventTemplate, NostrEvent } from './events'
import { MAX_SHARD_CHARS, fromBase64, toBase64 } from './hidesRecord'

export { MAX_SHARD_CHARS }
export { newRecordKey, openShard, sealShard, shardContent } from './hidesRecord'

/** NIP-78 application-specific data, as every private record of the app's. */
export const SELF_KIND = 30078
/** The most shards a record is written in. */
export const MAX_SHARDS = 16
const FORMAT = 1

/** One section's rules: what a value read back is (null: dropped), and two values for one key as one. */
export interface SectionRule<V = unknown> {
  valid: (v: unknown) => V | null
  merge: (a: V, b: V) => V
  /**
   * Soft: what changes here on its own while playing (a sprite seen, a find read from the relay). A soft change is
   * written with the next hard one, or after a long wait: never a signature of its own soon after.
   */
  soft?: boolean
}

export type Rules = Readonly<Record<string, SectionRule<any>>>

/** The record: section, then key, then value. */
export type SelfRecord = Record<string, Record<string, unknown>>

export const emptySelf = (): SelfRecord => ({})

/** Every key in a text of fixed order, so the same thing is always the same text. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

/** Of two values a section does not know, the one whose text sorts later: the same whichever side is which. */
const unknownMerge = (a: unknown, b: unknown): unknown => (canonical(a) >= canonical(b) ? a : b)

function ruleOf(rules: Rules, section: string): SectionRule<unknown> | null {
  return Object.prototype.hasOwnProperty.call(rules, section) ? (rules[section] as unknown as SectionRule<unknown>) : null
}

/** Two records as one, section by section, key by key. Nothing either holds is dropped. */
export function mergeSelf(rules: Rules, a: SelfRecord, b: SelfRecord): SelfRecord {
  const out: SelfRecord = {}
  for (const section of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const rule = ruleOf(rules, section)
    const merge = rule ? rule.merge : unknownMerge
    const x = a[section] ?? {}
    const y = b[section] ?? {}
    const m: Record<string, unknown> = { ...x }
    for (const [k, v] of Object.entries(y)) m[k] = k in x ? merge(x[k], v) : v
    if (Object.keys(m).length > 0) out[section] = m
  }
  return out
}

/** Whether two records say the same thing; `only` limits it to the sections it picks. */
export function sameSelf(a: SelfRecord, b: SelfRecord, only?: (section: string) => boolean): boolean {
  const pick = (r: SelfRecord): SelfRecord => (only ? Object.fromEntries(Object.entries(r).filter(([s, m]) => only(s) && Object.keys(m).length > 0)) : Object.fromEntries(Object.entries(r).filter(([, m]) => Object.keys(m).length > 0)))
  return canonical(pick(a)) === canonical(pick(b))
}

/** Whether a section's changes are soft (SectionRule soft). A section this build does not know is soft: it never asks for a signature. */
export const isSoft = (rules: Rules, section: string): boolean => { const rule = ruleOf(rules, section); return !rule || rule.soft === true }

/** A record read from anywhere, every value checked: one that does not read is dropped alone. */
export function validSelf(rules: Rules, raw: unknown): SelfRecord {
  const out: SelfRecord = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [section, entries] of Object.entries(raw as Record<string, unknown>)) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue
    const rule = ruleOf(rules, section)
    const m: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(entries as Record<string, unknown>)) {
      if (k.length > 200) continue
      const ok = rule ? rule.valid(v) : v
      if (ok !== null && ok !== undefined) m[k] = k in m && rule ? rule.merge(m[k], ok) : ok
    }
    if (Object.keys(m).length > 0) out[section] = m
  }
  return out
}

// -- shards ---------------------------------------------------------------------

/** FNV-1a of a text: where an entry goes. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h >>> 0
}

/** The shard an entry goes in when the record uses `k` shards. */
export const shardOf = (section: string, key: string, k: number): number => hash(`${section}\u0000${key}`) % k

/** The part of a record shard `i` of `k` carries. */
export function shardPart(r: SelfRecord, i: number, k: number): SelfRecord {
  const out: SelfRecord = {}
  for (const [section, m] of Object.entries(r)) {
    for (const [key, v] of Object.entries(m)) {
      if (shardOf(section, key, k) !== i) continue
      ;(out[section] ??= {})[key] = v
    }
  }
  return out
}

/** One shard's text before sealing: its JSON, deflated, base64. The same record always gives the same text. */
export function encodeShard(part: SelfRecord, i: number, k: number): string {
  return toBase64(deflateSync(strToU8(canonical({ v: FORMAT, i, k, s: part })), { level: 9 }))
}

/** A shard's text, read back. Throws when it is not one at all (a later format's too); drops what does not read. */
export function decodeShard(rules: Rules, text: string): { i: number; k: number; rec: SelfRecord } {
  const raw = JSON.parse(strFromU8(inflateSync(fromBase64(text)))) as { v?: unknown; i?: unknown; k?: unknown; s?: unknown }
  if (raw.v !== FORMAT) throw new Error('not a record this client reads')
  const k = typeof raw.k === 'number' && Number.isInteger(raw.k) && raw.k >= 1 && raw.k <= MAX_SHARDS ? raw.k : 1
  const i = typeof raw.i === 'number' && Number.isInteger(raw.i) && raw.i >= 0 && raw.i < MAX_SHARDS ? raw.i : 0
  return { i, k, rec: validSelf(rules, raw.s) }
}

export class SelfTooLarge extends Error {
  constructor() { super(`Too much to save to the relay in ${MAX_SHARDS} parts.`) }
}

/** The shards a record is written as: the fewest (at least `minK`, a power of two) whose every text fits MAX_SHARD_CHARS. */
export function planShards(r: SelfRecord, minK = 1, max = MAX_SHARD_CHARS): { k: number; texts: string[]; parts: SelfRecord[] } {
  let k = 1
  while (k < minK) k *= 2
  for (; k <= MAX_SHARDS; k *= 2) {
    const parts = Array.from({ length: k }, (_, i) => shardPart(r, i, k))
    const texts = parts.map((p, i) => encodeShard(p, i, k))
    if (texts.every((t) => t.length <= max)) return { k, texts, parts }
  }
  throw new SelfTooLarge()
}

/** The `d` tags of a record's shards. */
export const shardTags = (prefix: string): string[] => Array.from({ length: MAX_SHARDS }, (_, i) => `${prefix}${i}`)

/** Shard `i`'s event, unsigned. Only the `d`: nothing else about it is public. */
export function shardTemplate(prefix: string, i: number, content: string, createdAt: number): EventTemplate {
  return { kind: SELF_KIND, created_at: createdAt, tags: [['d', `${prefix}${i}`]], content }
}

/** The newest event for each shard, of this author's only (replaceable: the newest, ties to the lowest id). */
export function newestShards(prefix: string, events: readonly NostrEvent[], me: string): Map<number, NostrEvent> {
  const tags = shardTags(prefix)
  const out = new Map<number, NostrEvent>()
  for (const ev of events) {
    if (ev.pubkey !== me || ev.kind !== SELF_KIND) continue
    const i = tags.indexOf(ev.tags.find((t) => t[0] === 'd')?.[1] ?? '')
    if (i < 0) continue
    const was = out.get(i)
    if (!was || ev.created_at > was.created_at || (ev.created_at === was.created_at && ev.id < was.id)) out.set(i, ev)
  }
  return out
}

// -- rules the sections share -----------------------------------------------------

const isTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0 && t < 1e14

/** A time per key, the EARLIEST kept: when something was first seen, found or earned. */
export const firstRule: SectionRule<number> = { valid: (v) => (isTime(v) ? Math.floor(v) : null), merge: (a, b) => Math.min(a, b) }
/** A time per key, the LATEST kept: when a list was last looked at. */
export const lastRule: SectionRule<number> = { valid: (v) => (isTime(v) ? Math.floor(v) : null), merge: (a, b) => Math.max(a, b) }
/** firstRule, soft. */
export const firstSoft: SectionRule<number> = { ...firstRule, soft: true }
/** lastRule, soft. */
export const lastSoft: SectionRule<number> = { ...lastRule, soft: true }

/**
 * A watch (or a star): `m`, the mark, while it stands, with `m.at` when it was made; `x`, when it was last taken off.
 * A mark made at or before `x` is gone. Of two marks still standing, the later one stands (so a mark is never brought
 * back by an older copy, whatever order three devices merge in), and on a tie the one whose text sorts later.
 */
export interface Watch<M extends { at: number }> { m?: M; x?: number }

export function watchRule<M extends { at: number }>(validMark: (v: unknown) => M | null): SectionRule<Watch<M>> {
  const merge = (a: Watch<M>, b: Watch<M>): Watch<M> => {
    const x = Math.max(a.x ?? -1, b.x ?? -1)
    const live = [a.m, b.m].filter((m): m is M => !!m && m.at > x)
    const m = live.length === 2 ? (live[0].at !== live[1].at ? (live[0].at > live[1].at ? live[0] : live[1]) : (canonical(live[0]) >= canonical(live[1]) ? live[0] : live[1])) : live[0]
    return { ...(m ? { m } : {}), ...(x >= 0 ? { x } : {}) }
  }
  return {
    valid: (v) => {
      if (!v || typeof v !== 'object') return null
      const o = v as { m?: unknown; x?: unknown }
      const m = o.m === undefined ? null : validMark(o.m)
      const x = isTime(o.x) ? o.x : undefined
      if (!m && x === undefined) return null
      return merge({ ...(m ? { m } : {}), ...(x !== undefined ? { x } : {}) }, {})
    },
    merge,
  }
}

/** The marks of a watch section that stand. */
export function standing<M extends { at: number }>(section: Record<string, unknown> | undefined): Record<string, M> {
  const out: Record<string, M> = {}
  for (const [k, w] of Object.entries(section ?? {})) {
    const v = w as Watch<M>
    if (v.m && v.m.at > (v.x ?? -1)) out[k] = v.m
  }
  return out
}
