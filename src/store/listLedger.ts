/**
 * listLedger.ts - when each entry of a list with no times of its own (starred places, TARGET) was last changed and
 * when it was taken off, per list and identity, on this device: what the player record (store/playerLists.ts) carries
 * for those lists.
 *
 * A REMOVAL IS KEPT THE MOMENT IT IS MADE. The list's own store calls noteRemoved from its remove action, so a place
 * taken off stays off whatever happens next and however soon: a new star a moment later, a full list, LOCAL, the
 * tutorial, no relay at all. Nothing is ever inferred from an entry missing from the list (a full list drops its
 * oldest; that is not a removal). noteAdded does the same for a star or an UNDO, so it stands over an older removal.
 *
 * MERGED ON WRITE. Every write is merged into what is stored (kvUpdate, under the record's lock), and into a copy held
 * here for this page until then, so two tabs never write each other's removals away. The merge is the player record's
 * own (lib/selfRecord.ts watchRule): the later change wins, and a removal beats every change made at or before it.
 */

import { kvGet, kvUpdate } from '../lib/kvStore'
import { watchRule, type Watch } from '../lib/selfRecord'

/** An entry: when it was last changed (ms) and the entry itself. */
export interface Kept<T = unknown> { at: number; v: T }
export type LedgerEntry<T = unknown> = Watch<Kept<T>>
export type Ledger<T = unknown> = Record<string, LedgerEntry<T>>

const rule = watchRule<Kept>((v) => {
  if (!v || typeof v !== 'object') return null
  const o = v as { at?: unknown; v?: unknown }
  return typeof o.at === 'number' && Number.isFinite(o.at) && o.at > 0 && 'v' in o ? { at: o.at, v: o.v } : null
})

export const ledgerKey = (name: string, me: string): string => `onosendai:list-ledger:${name}:${me}`

/** Written here, and not yet known to be stored: laid over what is read until then. */
const held = new Map<string, Ledger>()

function parse(text: string | null): Ledger {
  try {
    const raw = JSON.parse(text ?? '{}') as Record<string, unknown>
    const out: Ledger = {}
    for (const [k, v] of Object.entries(raw ?? {})) { const w = rule.valid(v); if (w) out[k] = w }
    return out
  } catch { return {} }
}

function join(a: Ledger, b: Ledger): Ledger {
  const out: Ledger = { ...a }
  for (const [k, w] of Object.entries(b)) out[k] = out[k] ? rule.merge(out[k], w) : w
  return out
}

/** `name`'s ledger for `me` as it stands on this device (not checked against the list's own rules). */
export function readLedgerRaw(name: string, me: string): Ledger {
  const key = ledgerKey(name, me)
  let stored: string | null = null
  try { stored = kvGet(key) } catch { /* unreadable: what is held here */ }
  return join(parse(stored), held.get(key) ?? {})
}

/** `entries` merged into `name`'s ledger for `me`: here at once, and into what is stored. */
export function writeLedger(name: string, me: string, entries: Ledger): void {
  if (!me || Object.keys(entries).length === 0) return
  const key = ledgerKey(name, me)
  held.set(key, join(held.get(key) ?? {}, entries))
  try { void kvUpdate(key, (stored) => JSON.stringify(join(parse(stored), entries))).catch(() => { /* held for this page; the next write tries again */ }) } catch { /* as above */ }
}

/** The player took `key` off `name`: it stays off over every change made before now. */
export function noteRemoved(name: string, me: string, key: string, at = Date.now()): void {
  if (!me) return
  const was = readLedgerRaw(name, me)[key]
  writeLedger(name, me, { [key]: { x: Math.max(at, was?.m?.at ?? 0, was?.x ?? 0) } })
}

/** The player put `key` on `name` (a star, an UNDO): it stands over any removal before now. */
export function noteAdded<T>(name: string, me: string, key: string, v: T, at = Date.now()): void {
  if (!me) return
  const was = readLedgerRaw(name, me)[key]
  writeLedger(name, me, { [key]: { m: { at: Math.max(at, (was?.m?.at ?? 0) + 1, (was?.x ?? 0) + 1), v } } })
}

/** Tests: forget what this page holds (as a reload does). */
export function forgetHeldLedgers(): void { held.clear() }
