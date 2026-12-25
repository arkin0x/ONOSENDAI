/**
 * ShipRefuel.tsx - a Glowcore into the tank, in a ship that has a tank
 * (store/shipFuel.ts; owner, 2026-12-22: "should cost a glowcore to
 * produce"). A Glowcore and how many you carry: one press puts one in.
 *
 * - over the throttle's lever on a phone, in the throttle's chip with a mouse
 *   (`chip`), its key printed;
 * - dim, and no button, with none to use, or with more than a tank in it
 *   already (lib/ships/fuel.ts ROOM FOR TWO): the same place and size, and its
 *   key does nothing either;
 * - in the tank's green, red when it is low, as the cockpit's gauge is. From
 *   behind the ship that gauge is out of sight, so what is left runs along
 *   its foot there.
 *
 * Only a press here or the key spends a Glowcore; its slot in the hotbar does
 * what every slot does. A ship that never runs out has none of this.
 */

import { useEffect, useRef, type CSSProperties } from 'react'
import { GLOWCORE } from '../lib/ships/fuel'
import { useFollowView } from '../store/followView'
import { refuel, shipFuel, useFuelPlate } from '../store/shipFuel'
import { useShip } from '../store/useShip'
import { useCover } from '../hooks/useCover'
import { noCallout } from '../hooks/useRepeatable'
import { Swatch } from '../terrain/Swatch'
import { Key } from '../terrain/TerrainKey'
import { heightFor } from './ShipThrottle'

/** How often the line of what is left is drawn, ms. */
const EVERY_MS = 250

function FuelLeft(): JSX.Element {
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const draw = (): void => { if (bar.current) bar.current.style.transform = `scaleX(${shipFuel.gauge.toFixed(3)})` }
    draw()
    const id = setInterval(draw, EVERY_MS)
    return () => clearInterval(id)
  }, [])
  return <span className="ship-refuel__left" aria-hidden><i ref={bar} /></span>
}

export function ShipRefuel({ chip = false }: { chip?: boolean }): JSX.Element | null {
  const { on, cores, ready, low } = useFuelPlate()
  const steps = useShip((s) => s.seated?.steps.length ?? 0)
  const behind = useFollowView((s) => s.on && s.outside)
  // Over the lever, a target marker stops beside it as beside the lever (hud/ShipThrottle.tsx).
  const cover = useCover('left', on && !chip)
  if (!on) return null
  return (
    <button
      ref={cover}
      type="button"
      className={`ship-refuel chamfered${chip ? ' ship-refuel--chip' : ''}${low ? ' is-low' : ''}`}
      style={chip ? undefined : { '--lever': `${heightFor(steps)}px` } as CSSProperties}
      disabled={!ready}
      aria-label={`Refuel: ${cores} Glowcore${cores === 1 ? '' : 's'}`}
      aria-keyshortcuts={chip ? 'R' : undefined}
      {...noCallout}
      onClick={(e) => { e.currentTarget.blur(); void refuel() }}
    >
      <Swatch id={GLOWCORE} size={chip ? 16 : 22} />
      <span>{cores}</span>
      {chip && <Key>R</Key>}
      {behind && <FuelLeft />}
    </button>
  )
}
