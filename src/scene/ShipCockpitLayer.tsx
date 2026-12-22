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
import { shipByItem } from '../lib/ships/shipDef'
import { prepareShip, sitInShip, useShipReady } from '../lib/ships/ready'
import '../lib/ships/looks'
import { ShipCockpit } from './ships/ShipCockpit'
import { useCyberspace } from '../store/useCyberspace'
import { useFollowView } from '../store/followView'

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
  const ready = useShipReady(seat, 'seat')
  if (!kind || !inside || outside || !ready) return null
  // Each kind's own cockpit, display and lights (lib/ships/looks.ts SHIP_PARTS); a kind with none has the plain frame (terrain/ShipCockpit.tsx).
  const look = shipLook(kind.id)
  if (!look.buildCockpit || !look.state) return null
  return <ShipCockpit key={kind.id} state={look.state} build={look.buildCockpit} />
}
