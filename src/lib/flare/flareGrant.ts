/**
 * flareGrant.ts - flares to test with, on preview builds only, as the
 * Compiler's grant is (lib/blueprint/devGrant.ts: a Vercel preview build or
 * localhost; never the production host, in any build).
 *
 * `?flare=<block id>` (for example `?flare=197`, a Genesis flare), a list
 * (`?flare=40,42,197`) or `?flare=all` (one of every known block) gives this
 * device those flares; `?flare=0` takes them away. They are kept on this
 * device only (localStorage), never counted in the synced inventory, so
 * nothing granted here ever reaches the production app. They light and
 * publish as a real flare does: the work is the same, and so is the event.
 */

import { previewHost } from '../blueprint/devGrant'
import { KINDS } from '../terrain/blocks'
import { isWellCore } from '../gravityWell/wellCore'
import { isWellItem } from '../gravityWell/wellItem'

const KEY = 'onosendai:flare-grant'

let granted: ReadonlySet<number> = new Set()

function read(): ReadonlySet<number> {
  if (!previewHost()) return new Set()
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return new Set(Array.isArray(raw) ? raw.filter((b): b is number => Number.isInteger(b) && b >= 1 && b <= 254) : [])
  } catch { return new Set() }
}

/** The blocks named by a `flare` query value: a list of ids, `all`, or `0` for none; null when it names nothing usable. */
export function grantAsked(value: string | null): number[] | null {
  if (value === null) return null
  if (value === '0') return []
  if (value === 'all') return KINDS.map((k) => k.id).filter((b) => !isWellCore(b) && !isWellItem(b))
  const ids = value.split(',').map((s) => Number(s.trim())).filter((b) => Number.isInteger(b) && b >= 1 && b <= 254)
  return ids.length ? ids : null
}

function fromUrl(): void {
  if (!previewHost()) return
  try {
    const asked = grantAsked(new URLSearchParams(location.search).get('flare'))
    if (asked === null) return
    if (asked.length === 0) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify([...new Set([...read(), ...asked])].sort((a, b) => a - b)))
  } catch { /* no location or no storage: nothing granted */ }
}

if (typeof window !== 'undefined') {
  fromUrl()
  granted = read()
}

/** Whether this device was granted a flare of `block` to test with (never on production). */
export function flareGranted(block: number): boolean {
  return granted.has(block)
}

/** Every block this device was granted a flare of. */
export function grantedFlares(): number[] {
  return [...granted].sort((a, b) => a - b)
}

/** For tests: the grant as given. */
export function setFlareGrantForTest(blocks: readonly number[]): void {
  granted = new Set(blocks)
}

/** How many flares of `block` an inventory holds: its own count, or one granted to test with. */
export function flaresHeld(inv: { flares?: Readonly<Record<number, number>> }, block: number): number {
  const n = inv.flares?.[block] ?? 0
  return n > 0 ? n : granted.has(block) ? 1 : 0
}

/** Every block an inventory holds a flare of (granted ones too), in id order. */
export function heldFlareBlocks(inv: { flares?: Readonly<Record<number, number>> }): number[] {
  const out = new Set<number>(grantedFlares())
  for (const [k, n] of Object.entries(inv.flares ?? {})) if (n > 0) out.add(Number(k))
  return [...out].sort((a, b) => a - b)
}
