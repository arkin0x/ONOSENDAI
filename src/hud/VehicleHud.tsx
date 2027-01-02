/**
 * VehicleHud.tsx - the HUD while you ride a VEHICLE (owner, 2027-01-02, after his phone test of the Cyber Hornet's pads
 * in every orientation: "all 4 have problems"). A vehicle is a seat with a ground ride (ShipKind ground: the Cyber
 * Hornet and every hovercraft racer); ships keep their HUD as it is.
 *
 * | Part | While you ride |
 * |---|---|
 * | the hotbar, MAIN's bottom row (menu, chat, the star, the bag, GO) and the 3D compass | gone (App's .app--vehicle, styles.css). The slots' number keys still work with a keyboard (terrain/TerrainView.tsx) |
 * | EXIT | one small plate at the bottom's middle: out of the vehicle, as a press on its hotbar slot is (VehicleExit) |
 * | LOOK | where the compass stands, at the top right (hud/RacerPads.tsx RacerLook; styles.css) |
 * | STEER, THROTTLE and JUMP | STEER at the bottom left; the lever at the right with JUMP right under it, one column |
 *
 * Everything else keeps clear of these by measuring them: the lap timer (terrain/TrackLapHud.tsx), the seat's speed
 * (terrain/ShipScreenHud.tsx), the speed from behind (terrain/ShipSpeed.tsx), the target markers (hooks/useCover.ts).
 */

import type { CSSProperties } from 'react'
import { LogOut } from 'lucide-react'
import { useShip, exitShip, type ShipState } from '../store/useShip'
import { useTerrain } from '../store/useTerrain'
import { following } from '../store/followView'
import { tapSlot } from '../terrain/Hotbar'
import { Key } from '../terrain/TerrainKey'
import { noCallout } from '../hooks/useRepeatable'
import { useCover } from '../hooks/useCover'
import { useFingerInput } from '../hooks/useFingerInput'

/** Whether the seat is a vehicle's (a ground ride: the Cyber Hornet, the hovercraft racers), not a ship's. */
export const inVehicle = (s: Pick<ShipState, 'seated'>): boolean => !!s.seated?.ground

/** Whether you ride a vehicle now. */
export function useInVehicle(): boolean {
  return useShip(inVehicle)
}

/** The hotbar slot the vehicle you ride stands in, or -1 (put away in the bag, say). */
function seatSlot(): number {
  const item = useShip.getState().seated?.itemId
  return item === undefined ? -1 : useTerrain.getState().inventory.hotbar.indexOf(item)
}

/**
 * Out of the vehicle, as a press on its hotbar slot gets you out (terrain/Hotbar.tsx tapSlot), from the seat or from
 * behind you. A vehicle in no slot is left all the same.
 */
export function exitVehicle(): void {
  if (!inVehicle(useShip.getState())) return
  const i = seatSlot()
  if (i >= 0) tapSlot(i, following())
  // The slot did not take you out (it was not the one in hand, a window over it): out all the same.
  if (inVehicle(useShip.getState())) exitShip()
}

/** EXIT: small, at the bottom's middle, its slot's number printed for a keyboard and mouse. */
export function VehicleExit({ rgb }: { rgb?: string }): JSX.Element | null {
  const slot = useTerrain((s) => {
    const item = useShip.getState().seated?.itemId
    return item === undefined ? -1 : s.inventory.hotbar.indexOf(item)
  })
  // Its key printed only for a keyboard and mouse; a finger has no keys (hooks/useFingerInput.ts).
  const finger = useFingerInput()
  // A target marker stops short of it, and a scene label gives way to it (hooks/useCover.ts).
  const cover = useCover('bottom', true, { guard: true })
  return (
    <button
      ref={cover}
      type="button"
      className="vehicle-exit chamfered"
      style={rgb ? ({ '--racer-rgb': rgb } as CSSProperties) : undefined}
      aria-label="Exit"
      title={slot >= 0 ? `Exit (${slot + 1})` : 'Exit'}
      aria-keyshortcuts={slot >= 0 ? String(slot + 1) : undefined}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation() }}
      onClick={(e) => { e.currentTarget.blur(); exitVehicle() }}
    >
      <LogOut size={13} strokeWidth={2.25} aria-hidden />
      <span className="vehicle-exit__word">EXIT</span>
      {slot >= 0 && !finger && <Key>{slot + 1}</Key>}
    </button>
  )
}
