/**
 * RideDock.tsx - the bottom of the screen during a ride past the tour (store/rideScreen.ts): the HUD of the mode you
 * rode from, unchanged (owner, 2026-12-19: "the hud looks the same as before - old controls instead of new ones, strange
 * chat chip"). A free VIEW over the ride draws its own (hud/TouchControls.tsx); this is GO's, and VIEW-behind-you's.
 *
 * It is GO's own layer (`.terrainview`) with GO's own parts in it, so every measure of GO's in styles.css places them and
 * nothing moves as the ride starts, lands or is cancelled:
 *
 * | Part | During the ride |
 * |---|---|
 * | the hotbar, 1 to 9 | live: a slot is chosen, an empty one opens the bag |
 * | the bottom row: MENU, CHAT, the star, the pinned blueprint, BAG | live, GO's own (terrain/TerrainDock.tsx) |
 * | the mode button | live: from GO, VIEW over the ride; from VIEW behind you, GO (store/viewToggle.ts pressView) |
 * | MOVE, JUMP, DOWN, LOOK, PLACE, SMASH, SURVEY, GRAVITY | at rest: in their places, dimmed, taking no touch |
 *
 * What rests would move you or work the ground you have left, and the ride's proof is bound to where it started. What the
 * ride is doing, and its CANCEL, are the bar at the top left (hud/HyperspaceBar.tsx).
 */

import { useEffect } from 'react'
import { Box, Hammer, Radar, Rocket } from 'lucide-react'
import { strikerInHand, useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { useWorkshop } from '../store/useWorkshop'
import { usePad } from '../store/usePad'
import { useRideFrom, useRideScreen } from '../store/rideScreen'
import { pressView } from '../store/viewToggle'
import { isPod } from '../lib/terrain/terrainDb'
import { HotbarSlots, barKey } from '../terrain/Hotbar'
import { HudLine } from '../terrain/HudLine'
import { AirStepper } from '../terrain/AirStepper'
import { GravityChip, InventorySheet } from '../terrain/TerrainView'
import { TerrainDock } from '../terrain/TerrainDock'
import { Key } from '../terrain/TerrainKey'
import { useFingerInput } from '../hooks/useFingerInput'
import { WalkStickHome } from './WalkStick'
import { walkPad } from './TouchControls'

/** GO's column at the right thumb, at rest: the faces it has for what is in hand (terrain/TerrainView.tsx). */
function RestingTools(): JSX.Element {
  const held = useTerrain((s) => s.inventory.hotbar[s.inventory.slot])
  const air = useRideFrom((s) => s.air)
  const launch = isPod(held)
  const Smash = launch ? Rocket : Hammer
  // As MAIN's (terrain/TerrainView.tsx): SMASH only with the Hammer, the Compiler or the pod in hand, its place kept.
  const away = useTerrain((s) => !isPod(s.inventory.hotbar[s.inventory.slot]) && !strikerInHand(s.inventory))
  return (
    <div className="terrain-tools" aria-label="Place, smash and survey">
      <button type="button" className="terrain-act terrain-act--place" disabled><Box size={15} strokeWidth={2.25} aria-hidden />PLACE<Key>E</Key></button>
      <span className="terrain-tools__slot terrain-tools__slot--smash">
        <button type="button" className={`terrain-act terrain-act--smash${away ? ' is-away' : ''}`} disabled aria-hidden={away || undefined}><Smash size={15} strokeWidth={2.25} aria-hidden />{launch ? 'LAUNCH' : 'SMASH'}<Key>F</Key></button>
      </span>
      {air && <AirStepper resting />}
      <span className="terrain-tools__slot terrain-tools__slot--survey">
        <button type="button" className="terrain-act terrain-act--survey" disabled><Radar size={15} strokeWidth={2.25} aria-hidden />SURVEY<Key>G</Key></button>
      </span>
    </div>
  )
}

/** The hotbar's and the bag's keys (terrain/Hotbar.tsx barKey), as in GO and in VIEW. */
function useBarKeys(): void {
  useEffect(() => {
    const down = (ev: KeyboardEvent): void => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey || useWorkshop.getState().open) return
      if ((ev.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      barKey(ev)
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [])
}

function RideHud({ covered }: { covered: boolean }): JSX.Element {
  useBarKeys()
  const bag = useTerrain((s) => s.sheet)
  const folded = usePad((s) => !s.open)
  const behind = useRideFrom((s) => s.from !== 'go')
  return (
    <div className={`terrainview is-riding${covered ? ' is-covered' : ''}${bag ? ' is-bag' : ''}${folded ? ' is-folded' : ''}${behind ? ' is-behind' : ''}`} role="group" aria-label="Riding" aria-hidden={covered || undefined}>
      <HudLine hidden={covered} />
      <RestingTools />
      <HotbarSlots view={behind} after={<GravityChip resting />} />
      <TerrainDock ride={{ behind, press: pressView }} />
      <InventorySheet />
    </div>
  )
}

/** GO's HUD over the ride, for App: there on the ride screen, never in a VIEW over it. */
export function RideDock({ covered = false }: { covered?: boolean }): JSX.Element | null {
  return useRideScreen() === 'home' ? <RideHud covered={covered} /> : null
}

/** GO's MOVE, JUMP and DOWN at rest, in the pad's own box (App's .hudpad), away with the pad as they are in GO. */
export function RidePad(): JSX.Element | null {
  const home = useRideScreen() === 'home'
  const open = usePad((s) => s.open)
  const gravity = useWalk((s) => s.gravity)
  const finger = useFingerInput()
  if (!home || !open) return null
  return (
    <>
      <div className="touchpad touchpad--mode-walk touchpad--terrain is-riding" aria-hidden>
        <span className="walkstick-slot"><WalkStickHome finger={finger} held={false} terrain /></span>
      </div>
      <div className="walkside is-riding" role="group" aria-label="Jump and down">
        {walkPad(gravity, () => () => {}).map((b) => (
          <button key={b.cell} type="button" className={`touchpad__key touchpad__key--${b.cell}${b.tone ? ` is-${b.tone}` : ''}`} aria-label={b.sub} disabled>
            {b.glyph}
            <span className="touchpad__sub">{b.sub}</span>
            <span className="touchpad__keyhint" aria-hidden>{b.keyHint}</span>
          </button>
        ))}
      </div>
    </>
  )
}
