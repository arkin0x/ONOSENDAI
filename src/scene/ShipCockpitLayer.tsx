/**
 * ShipCockpitLayer.tsx - the cockpit of the ship you sit in, in the main
 * view's scene (store/useShip.ts): the kind's own (scene/ships, the look
 * side's), handed the flight as it reads it (lib/ships/looks.ts). Nothing
 * while nobody is seated; a kind with no cockpit gets the plain frame over
 * the scene instead (terrain/ShipCockpit.tsx).
 */

import { useShip } from '../store/useShip'
import { SKIFF } from '../lib/ships/shipDef'
import { skiffLookState } from '../lib/ships/looks'
import { FIRST_SHIP_LOOK } from '../lib/ships/look/firstShip'
import { ShipCockpit } from './ships/ShipCockpit'

export function ShipCockpitLayer(): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  if (!kind) return null
  if (kind.id === SKIFF.id) return <ShipCockpit state={skiffLookState} look={FIRST_SHIP_LOOK} />
  return null
}
