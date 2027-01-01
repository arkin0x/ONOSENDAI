/**
 * trackBuilderRide.ts - the track builder's RIDE (coordinator for the owner, 2027-01-01: "RIDE seats you in the
 * last-used hovercraft (or the Hornet on a Hornet kit) at the gate"). The builder put away, then the craft's slot chosen
 * and sat in, as a tap on that slot would (terrain/Hotbar.tsx tapSlot), tried a few beats while the walk settles on the
 * start gate (the walker set down on its start line first, scene/trackRide.ts walkerToGate). Which hovercraft: the last one you sat in, on this device; UNDERTOW until there is one.
 */

import { HORNET, SHIP_KINDS, UNDERTOW, type ShipKind } from '../lib/ships/shipDef'
import { enterShip, useShip } from './useShip'
import { useTerrain } from './useTerrain'
import { trackBuilder, useTrackBuilder } from './trackBuilder'
import { walkerToGate } from '../scene/trackRide'

const LAST_KEY = 'onosendai:trackbuilder:lastHover'

let lastHover: string | null = null
try { lastHover = typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_KEY) : null } catch { lastHover = null }

// Every seat taken, whatever took it: a hovercraft's is kept as the last one.
useShip.subscribe((s, was) => {
  const k = s.seated
  if (!k || k === was.seated || !k.ground?.hover) return
  lastHover = k.id
  try { localStorage.setItem(LAST_KEY, k.id) } catch { /* kept for this page only */ }
})

/** The craft RIDE seats you in, for a kit: the Hornet's road, the Hornet; a hovercraft's, the last one sat in that is here. */
export function rideCraft(kit: string | null): ShipKind {
  if (kit !== 'hover') return HORNET
  return SHIP_KINDS.find((k) => k.id === lastHover && k.ground?.hover) ?? UNDERTOW
}

/** How long RIDE keeps trying to seat you while the walk settles on the gate, and how far apart. */
const TRY_MS = 10000
const GAP_MS = 150

let pending: ReturnType<typeof setTimeout> | null = null

/** RIDE: the builder away, and you in the kit's craft on the gate (its slot chosen first, as a tap on it would). */
export function rideBuilt(): void {
  trackBuilder.closeBuilder()
  const kind = rideCraft(useTrackBuilder.getState().build?.kit ?? null)
  if (pending !== null) clearTimeout(pending)
  const t0 = Date.now()
  const go = (): void => {
    pending = null
    if (useTrackBuilder.getState().open || useShip.getState().seated?.id === kind.id) return
    const t = useTerrain.getState()
    const slot = t.inventory.hotbar.indexOf(kind.itemId)
    // On the gate first: built from anywhere (the builder's camera goes where it likes), you sit in at its start line.
    if (slot >= 0 && walkerToGate()) {
      if (t.inventory.slot !== slot) t.selectSlot(slot)
      if (enterShip(kind)) return
    }
    if (Date.now() - t0 < TRY_MS) pending = setTimeout(go, GAP_MS)
  }
  pending = setTimeout(go, GAP_MS)
}
