/**
 * VehicleHud.tsx - the HUD while you ride a VEHICLE (owner, 2027-01-02, after his phone test of the Cyber Hornet's pads
 * in every orientation: "all 4 have problems"). A vehicle is a seat with a ground ride (ShipKind ground: the Cyber
 * Hornet and every hovercraft racer); ships keep their HUD as it is.
 *
 * | Part | While you ride |
 * |---|---|
 * | the hotbar, MAIN's bottom row (menu, chat, the star, the bag, GO) and the 3D compass | gone (App's .app--vehicle, styles.css). The slots' number keys still work with a keyboard (terrain/TerrainView.tsx) |
 * | EXIT | a chip at the bottom's middle, the HUD chips' plate (CHAIN, NEXT): out of the vehicle, as a press on its hotbar slot is (VehicleExit) |
 * | VIEW | GO's row's mode button, the same face and press (GO in the seat, VIEW lit from behind): at the bike's bottom right, so a finger can switch views (owner, 2027-01-02: "without the normal menu and hotbar there is no way to switch between first and third person") |
 * | the speed from behind | at the bike's bottom left (terrain/ShipSpeed.tsx) |
 * | LOOK | where the compass stands, at the top right (hud/RacerPads.tsx RacerLook; styles.css) |
 * | STEER, THROTTLE and JUMP | STEER at the bottom left; the lever at the right with JUMP right under it, one column |
 *
 * EXIT, VIEW and the speed are placed round the bike by measuring the pads (hud/vehicleLayout.ts).
 * Everything else keeps clear of these by measuring them: the lap timer (terrain/TrackLapHud.tsx), the seat's speed
 * (terrain/ShipScreenHud.tsx), the speed from behind (terrain/ShipSpeed.tsx), the target markers (hooks/useCover.ts).
 */

import { useEffect } from 'react'
import { LogOut } from 'lucide-react'
import { useShip, exitShip, type ShipState } from '../store/useShip'
import { useTerrain } from '../store/useTerrain'
import { following, useFollowView } from '../store/followView'
import { pressViewInGo } from '../store/viewToggle'
import { ModeButton } from '../terrain/TerrainDock'
import { placeVehicleBottom } from './vehicleLayout'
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

/** How often the bottom of a vehicle's HUD is placed again, ms: the pads move as the view or the screen changes. */
const PLACE_MS = 250

/** The bottom of a vehicle's HUD: EXIT and VIEW, placed round the bike with the speed from behind (hud/vehicleLayout.ts). */
export function VehicleRow(): JSX.Element {
  useEffect(() => {
    placeVehicleBottom()
    const id = setInterval(placeVehicleBottom, PLACE_MS)
    window.addEventListener('resize', placeVehicleBottom)
    return () => { clearInterval(id); window.removeEventListener('resize', placeVehicleBottom) }
  }, [])
  return <><VehicleExit /><VehicleView /></>
}

/** VIEW: GO's row's mode button as it is there (terrain/TerrainDock.tsx ModeButton), its V printed for a keyboard only. */
function VehicleView(): JSX.Element {
  const behind = useFollowView((s) => s.on)
  const finger = useFingerInput()
  const cover = useCover('bottom', true, { guard: true })
  return (
    <div ref={cover} className={`vehicle-view${finger ? ' is-finger' : ''}`}>
      <ModeButton veil="" behind={behind} press={pressViewInGo} />
    </div>
  )
}

/** EXIT: a chip at the bottom's middle, the HUD chips' plate, its slot's number printed for a keyboard and mouse. */
export function VehicleExit(): JSX.Element | null {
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
      className="vehicle-exit hudplate chamfered"
      aria-label="Exit"
      title={slot >= 0 ? `Exit (${slot + 1})` : 'Exit'}
      aria-keyshortcuts={slot >= 0 ? String(slot + 1) : undefined}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation() }}
      onClick={(e) => { e.currentTarget.blur(); exitVehicle() }}
    >
      <LogOut size={12} strokeWidth={2.25} aria-hidden />
      <span className="vehicle-exit__word">EXIT</span>
      {slot >= 0 && !finger && <Key>{slot + 1}</Key>}
    </button>
  )
}
