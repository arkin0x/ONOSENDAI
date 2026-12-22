/**
 * ShipFace.tsx - a ship's picture in a hotbar slot and on its bag tile:
 * LOOK's icon for the kind when it has one (lib/ships/flight.ts shipLook),
 * else a plain lucide mark.
 */

import { Rocket } from 'lucide-react'
import { shipByItem } from '../lib/ships/shipDef'
import { shipLook } from '../lib/ships/flight'
import '../lib/ships/looks'

export function ShipFace({ id, size = 26 }: { id: number; size?: number }): JSX.Element | null {
  const kind = shipByItem(id)
  if (!kind) return null
  const icon = shipLook(kind.id).icon
  if (icon) return <img className="terrain-slot__ship-art" src={icon} alt="" aria-hidden draggable={false} />
  return <Rocket className="terrain-slot__ship-mark" size={size} strokeWidth={1.75} aria-hidden />
}
