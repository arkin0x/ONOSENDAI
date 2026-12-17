/**
 * swarmGrant.ts - a swarm pod and missiles to test with, on preview builds
 * only, as the Compiler's and the flares' grants are (lib/blueprint/
 * devGrant.ts previewHost: a Vercel preview build, localhost or a dev
 * server; never the production host, in any build, and never a production
 * deployment's own *.vercel.app address).
 *
 * The pod costs a Chronite, about eight hours of surveying, so the owner
 * cannot reach one to test with. `?swarm=1` gives this device the pod
 * (marked 'granted' in the inventory, never synced: lib/inventoryRecord.ts
 * counts only a pod made from its recipe) and TEST_MISSILES test missiles,
 * spent before any real ones and never counted in the synced inventory
 * either; `?swarm=1` again tops them up. `?swarm=0` takes the grant away, and
 * undoes what it did: the bar as it was before the pod joined it (when it has
 * not been changed since), and LIVE again when the grant was what switched it
 * to LOCAL.
 *
 * Nothing done under the grant is ever published: a strike and the aiming
 * wall are kept on this device (a reload keeps them; owner, 2026-12-17), and
 * the preview's hold below keeps them there; the wall yields nothing and no
 * strike counts in MINING (store/useTerrain.ts); the Missile blueprint is
 * never given for a granted pod (lib/blueprint/gameBlueprint.ts MISSILE_GIFT).
 *
 * And on a preview origin where the grant is on, or ever was, this device
 * publishes nothing more of its own (`swarmHeld`): no TERRAIN layer, no
 * inventory record, no MINING record, LIVE or not. The LIVE switch still
 * switches (a mode toggle never refuses); what waits stays on the device. It
 * covers what an earlier build of this preview recorded under the grant
 * (#1301 at 22f74bb8 wrote its strikes and its wall into your layer): the
 * marker it left, or any cell a strike destroyed kept on the device
 * (`scanSwarmLeftovers`), holds the device too. Only clearing the site's data
 * lets it go. Production is never held: the grant is never on there.
 *
 * The address that asks for the grant also switches the app to LOCAL for
 * that visit (`switchToLocal`), so a test barrage stays on the device; LIVE
 * is the owner's own switch from there. The preview's tuning panel
 * (terrain/SwarmTuning.tsx) shows only while this grant is on.
 */

import { previewHost } from '../blueprint/devGrant'

const KEY = 'onosendai:swarm-grant'
/** What the grant changed, to undo when it is taken away (`?swarm=0`): the LOCAL switch, and each identity's bar. */
const UNDO_KEY = 'onosendai:swarm-grant-undo'
/** This origin has held the grant: kept for good, `?swarm=0` included. */
const HELD_KEY = 'onosendai:swarm-held'
/** How many test missiles a grant gives (and tops back up to). */
export const TEST_MISSILES = 3000

let granted = false
/** Whether this page's address asked for the grant (and so for LOCAL). */
let askedNow = false
/** This origin has held the grant, now or before (HELD_KEY, or an earlier build's leftovers). */
let held = false
/** Whether the look for an earlier build's leftovers is done; publishing waits for it on a preview host. */
let scanned = false

/** What a `swarm` query value asks: true to grant, false to take it away, null for nothing usable. */
export function swarmAsked(value: string | null): boolean | null {
  if (value === '1' || value === 'on' || value === 'all') return true
  if (value === '0' || value === 'off') return false
  return null
}

function read(): boolean {
  if (!previewHost()) return false
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

function fromUrl(): void {
  if (!previewHost()) return
  try {
    const asked = swarmAsked(new URLSearchParams(location.search).get('swarm'))
    if (asked === null) return
    if (asked) { localStorage.setItem(KEY, '1'); askedNow = true } else localStorage.removeItem(KEY)
  } catch { /* no location or no storage: nothing granted */ }
}

function heldBefore(): boolean {
  try { return localStorage.getItem(HELD_KEY) === '1' || localStorage.getItem(KEY) === '1' } catch { return false }
}

/** Hold this device's publishing for good on this origin (a preview's grant, now or before). */
export function markSwarmHeld(): void {
  held = true
  try { localStorage.setItem(HELD_KEY, '1') } catch { /* held for this visit */ }
}

/**
 * Whether this device publishes nothing of its own (TERRAIN layers, the inventory record, the MINING record): on a
 * preview host where the grant is on or ever was, and, until the look for an earlier build's leftovers is done, on any
 * preview host. Never on production.
 */
export function swarmHeld(): boolean {
  if (!previewHost()) return false
  return held || granted || !scanned
}

/**
 * The look for what an earlier build of this preview recorded under the grant: a cell a strike destroyed, kept on the
 * device (lib/terrain/terrainDb.ts destroyedKey), is a strike's leftover. Found, the device is held for good. Done
 * once at load; nothing kept (no storage) is nothing to hold.
 */
export async function scanSwarmLeftovers(): Promise<void> {
  if (scanned) return
  try {
    if (previewHost() && typeof indexedDB !== 'undefined') {
      const { anyDestroyedKept } = await import('../terrain/terrainDb')
      if (await anyDestroyedKept()) markSwarmHeld()
    }
  } catch { /* nothing read: nothing kept to hold */ }
  scanned = true
  if (!swarmHeld()) for (const f of afterScan.splice(0)) { try { f() } catch { /* one listener failing never stops the rest */ } }
}

const afterScan: Array<() => void> = []
/** Run `f` once the look for leftovers is done with nothing held (at once when it already is): publishing waited for it. */
export function whenSwarmScanned(f: () => void): void {
  if (scanned) { if (!swarmHeld()) f(); return }
  afterScan.push(f)
}

if (typeof window !== 'undefined') {
  // Read before the address is: `?swarm=0` takes the grant away, never the hold.
  if (previewHost() && heldBefore()) markSwarmHeld()
  fromUrl()
  granted = read()
  if (granted) markSwarmHeld()
  void scanSwarmLeftovers()
}

/** Whether this device holds the test grant (never on production). */
export function swarmGranted(): boolean {
  return granted && previewHost()
}

/** Whether this page's address asked for the grant: the app goes LOCAL once for it (store/useTerrain.ts). */
export function swarmAskedThisVisit(): boolean {
  return askedNow && previewHost()
}

/** The LOCAL switch was made for this visit: never again on this page. */
export function swarmLocalDone(): void {
  askedNow = false
}

interface Undo {
  /** LIVE was on when the grant switched to LOCAL. */
  live?: boolean
  /** Per identity: the bar before the pod joined it, and the bar right after. */
  bars?: Record<string, { before: number[]; slot: number; after: number[] }>
}

function readUndo(): Undo {
  try { const v = JSON.parse(localStorage.getItem(UNDO_KEY) ?? '{}') as Undo; return v && typeof v === 'object' ? v : {} } catch { return {} }
}

function writeUndo(u: Undo): void {
  try { if (u.live === undefined && !Object.keys(u.bars ?? {}).length) localStorage.removeItem(UNDO_KEY); else localStorage.setItem(UNDO_KEY, JSON.stringify(u)) } catch { /* no storage: nothing to undo */ }
}

/** The grant switched to LOCAL: whether LIVE was on before, kept once (a second grant keeps the first answer). */
export function noteForcedLocal(wasLive: boolean): void {
  const u = readUndo()
  if (u.live === undefined) writeUndo({ ...u, live: wasLive })
}

/** The grant gone: whether LIVE goes back on (it was on before the grant switched it off). Asked once. */
export function takeForcedLocal(): boolean {
  const u = readUndo()
  const live = u.live === true
  if (u.live !== undefined) writeUndo({ ...u, live: undefined })
  return live
}

/** The pod joined `owner`'s bar for the grant: the bar before, and after. Kept once per identity. */
export function noteGrantBar(owner: string, before: readonly number[], slot: number, after: readonly number[]): void {
  const u = readUndo()
  if (u.bars?.[owner]) return
  writeUndo({ ...u, bars: { ...(u.bars ?? {}), [owner]: { before: [...before], slot, after: [...after] } } })
}

/** The grant gone: `owner`'s bar before the pod joined it, when the bar is still as the grant left it; else null. Asked once. */
export function takeGrantBar(owner: string, now: readonly number[]): { hotbar: number[]; slot: number } | null {
  const u = readUndo()
  const had = u.bars?.[owner]
  if (!had) return null
  const bars = { ...(u.bars ?? {}) }
  delete bars[owner]
  writeUndo({ ...u, bars })
  const same = had.after.length === now.length && had.after.every((id, i) => id === now[i])
  return same ? { hotbar: had.before, slot: had.slot } : null
}

/** For tests: the grant as given. */
export function setSwarmGrantForTest(on: boolean, asked = false, hold: { held?: boolean; scanned?: boolean } = {}): void {
  granted = on
  askedNow = asked
  held = hold.held ?? false
  scanned = hold.scanned ?? true
}
