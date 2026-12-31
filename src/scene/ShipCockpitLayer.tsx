/**
 * ShipCockpitLayer.tsx - the cockpit of the ship you sit in, in the main
 * view's scene (store/useShip.ts): the kind's own (scene/ships, the look
 * side's), handed the flight as it reads it (lib/ships/looks.ts). Nothing
 * while nobody is seated; a kind with no cockpit gets the plain frame over
 * the scene instead (terrain/ShipCockpit.tsx).
 */

import { useEffect } from 'react'
import { useShip } from '../store/useShip'
import { useTerrain } from '../store/useTerrain'
import { shipLook } from '../lib/ships/flight'
import { SHIP_KINDS, shipByItem } from '../lib/ships/shipDef'
import { ownsShip } from '../lib/terrain/terrainDb'
import { prepareShip, sitInShip, useShipReady } from '../lib/ships/ready'
import '../lib/ships/looks'
import { ShipCockpit } from './ships/ShipCockpit'
import { useCyberspace } from '../store/useCyberspace'
import { useFollowView } from '../store/followView'

/** How long after the page has settled a model of a ship you own is fetched (ms): nothing of the first frames waits on it. */
const MODEL_AFTER_MS = 8000

export function ShipCockpitLayer(): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  // Only from the seat: from behind you in VIEW (store/followView.ts), and from a free one, the ship is seen from outside
  // (scene/ships/ShipOutside.tsx). In a tight place the camera slides back in, and this is up again.
  const inside = useCyberspace((s) => s.walking && s.atHead())
  const outside = useFollowView((s) => s.outside)
  // The ships on your bar are made ready while you walk (lib/ships/ready.ts), so that sitting down waits for nothing. Sat
  // in before that, the cockpit comes when it is.
  const walking = useCyberspace((s) => s.walking)
  const bar = useTerrain((s) => s.inventory.hotbar.map((i) => shipByItem(i)?.id).filter(Boolean).join())
  const seat = kind?.id ?? null
  useEffect(() => { sitInShip(seat) }, [seat])
  useEffect(() => () => sitInShip(null), [])
  useEffect(() => {
    if (walking && bar) for (const id of bar.split(',')) prepareShip(id)
  }, [walking, bar])
  // A ship whose model comes in a chunk of its own (flight.ts ShipLook model) is fetched for a player who owns one, once
  // the page has settled, wherever it is in the bag: its card and toy are ready then. Nobody else fetches it until it
  // is wanted (lib/ships/looks.ts).
  const owned = useTerrain((s) => SHIP_KINDS.filter((k) => shipLook(k.id).model && ownsShip(s.inventory, k.id)).map((k) => k.id).join())
  useEffect(() => {
    if (!owned) return
    const t = setTimeout(() => { for (const id of owned.split(',')) shipLook(id).model?.load().catch(() => undefined) }, MODEL_AFTER_MS)
    return () => clearTimeout(t)
  }, [owned])
  const ready = useShipReady(seat, 'seat')
  if (!kind || !inside || !ready) return null
  // Each kind's own cockpit, display and lights (lib/ships/looks.ts SHIP_PARTS); a kind with none has the plain frame (terrain/ShipCockpit.tsx).
  const look = shipLook(kind.id)
  if (!look.buildCockpit || !look.state) return null
  // From behind you it is kept, only hidden: built anew and its shaders compiled on every way back into the seat, the
  // screen froze there (owner, 2026-12-30: "a hard screen freeze when going from 3rd person to 1st person").
  // A ground vehicle that glides between the seat and behind fades its cockpit on the way (lib/ships/ground/ride.ts chase.glide).
  return <ShipCockpit key={kind.id} state={look.state} build={look.buildCockpit} hidden={outside} fadeTo={kind.ground?.chase?.glide?.cross} />
}
