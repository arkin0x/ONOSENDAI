/**
 * wellTest.ts - test gravity wells: those placed on a preview build with its test Singularity cores (lib/terrain/
 * terrainDb.ts withCoreGrant). Ruled 2026-12-18 (review of the core grant on #1345): a well paid with test cores never
 * publishes. It is kept here only, in this preview's own storage, per identity and room: drawn and pulling exactly as
 * a real well does, listed with yours, changed and picked up here, and never written to a bag or any relay (the bag
 * code never reads this store). Picking one up gives its cores back as test cores; any well read from the relays or a
 * bag gives real cores back, always.
 *
 * Only on a preview build (lib/blueprint/devGrant.ts previewHost): anywhere else this store reads as empty and keeps
 * nothing, so production never draws, pulls with or returns cores for a test well.
 */

import type { NostrEvent } from '../lib/events'
import { WELL_KIND } from '../lib/gravityWell/wellRules'
import { previewHost } from '../lib/blueprint/devGrant'

/** One room's test wells: each a signed `kind 3345` entry kept here only, standing (a pick-up removes it). */
export interface TestWells {
  entries: NostrEvent[]
  /** The room's key at height 12, hex. */
  keyHex: string
}

const KEY = (owner: string): string => `onosendai:well-test:${owner}`
const HEX64 = /^[0-9a-f]{64}$/

let memory = new Map<string, Record<string, TestWells>>()
const listeners = new Set<() => void>()

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function tidy(v: unknown, owner: string): Record<string, TestWells> {
  const out: Record<string, TestWells> = {}
  if (!v || typeof v !== 'object') return out
  for (const [lookup, raw] of Object.entries(v as Record<string, unknown>)) {
    const r = raw as Partial<TestWells> | null
    if (!HEX64.test(lookup) || !r || typeof r !== 'object' || !Array.isArray(r.entries) || typeof r.keyHex !== 'string' || !HEX64.test(r.keyHex)) continue
    const entries = r.entries.filter((e): e is NostrEvent => !!e && typeof e === 'object' && (e as NostrEvent).kind === WELL_KIND && (e as NostrEvent).pubkey === owner && typeof (e as NostrEvent).id === 'string' && Array.isArray((e as NostrEvent).tags))
    if (entries.length > 0) out[lookup] = { entries, keyHex: r.keyHex }
  }
  return out
}

/** Every room's test wells of `owner`: none off a preview build. Read fresh from this preview's storage each time. */
export function testWellRooms(owner: string): Record<string, TestWells> {
  if (!owner || !previewHost()) return {}
  const store = storage()
  if (!store) return memory.get(owner) ?? {}
  try { return tidy(JSON.parse(store.getItem(KEY(owner)) ?? 'null'), owner) } catch { return {} }
}

/** `owner`'s test wells in room `lookupId`, or null. */
export function testWellsIn(owner: string, lookupId: string): TestWells | null {
  return testWellRooms(owner)[lookupId] ?? null
}

/** Whether entry `id` is one of `owner`'s test wells in room `lookupId`. */
export function isTestWell(owner: string, lookupId: string, id: string): boolean {
  return !!testWellsIn(owner, lookupId)?.entries.some((e) => e.id === id)
}

/** Set `owner`'s test wells for room `lookupId` (null or none: the room's taken away). Nothing off a preview build. */
export function setTestWells(owner: string, lookupId: string, row: TestWells | null): void {
  if (!owner || !previewHost()) return
  const all = { ...testWellRooms(owner) }
  if (row && row.entries.length > 0) all[lookupId] = row
  else delete all[lookupId]
  memory.set(owner, all)
  try { storage()?.setItem(KEY(owner), JSON.stringify(all)) } catch { /* private mode: this visit's own */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
}

/** Hear every change of your test wells. Returns how to stop. */
export function onTestWells(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** For tests: everything forgotten, storage included for these owners. */
export function resetTestWellsForTest(owners: readonly string[] = []): void {
  memory = new Map()
  for (const o of owners) { try { storage()?.removeItem(KEY(o)) } catch { /* none */ } }
  listeners.clear()
}
