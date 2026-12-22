/**
 * ShipCockpitLayer.tsx - the cockpit of the ship you sit in, in the main
 * view's scene (store/useShip.ts): the kind's own (scene/ships, the look
 * side's), handed the flight as it reads it (lib/ships/looks.ts). Nothing
 * while nobody is seated; a kind with no cockpit gets the plain frame over
 * the scene instead (terrain/ShipCockpit.tsx).
 */

import { useShip } from '../store/useShip'
import { shipLook } from '../lib/ships/flight'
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
  if (!kind || !inside || outside) return null
  // Each kind's own cockpit, display and lights (lib/ships/looks.ts SHIP_PARTS); a kind with none has the plain frame (terrain/ShipCockpit.tsx).
  const look = shipLook(kind.id)
  if (!look.buildCockpit || !look.state) return null
  return <ShipCockpit key={kind.id} state={look.state} build={look.buildCockpit} />
}
