/**
 * The ships' voices are let go when TERRAIN closes with nobody seated, never while somebody is still in a seat (owner's
 * bug, 2026-12-22: a drag in VIEW made TERRAIN inactive, this component went away and took the voice with it, and
 * nothing brought it back; terrain/ShipCockpit.tsx).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { ShipCockpit } from '../ShipCockpit'
import { useShip } from '../../store/useShip'
import { registerShipLook, shipLook } from '../../lib/ships/flight'
import { SHIP_KINDS, SKIFF } from '../../lib/ships/shipDef'

afterEach(() => { useShip.setState({ seated: null }) })

/** Mount the cockpit, let its effect run, and take it away again. */
function mountAndRemove(): void {
  const host = document.createElement('div')
  const root = createRoot(host)
  flushSync(() => root.render(<ShipCockpit />))
  flushSync(() => root.unmount())
}

describe('the plain cockpit going away', () => {
  it('keeps every voice while somebody is seated, and lets them go when nobody is', () => {
    const real = SHIP_KINDS.map((k) => [k.id, shipLook(k.id).sound] as const)
    let disposed = 0
    for (const k of SHIP_KINDS) registerShipLook(k.id, { sound: { enter: () => {}, update: () => {}, exit: () => {}, dispose: () => { disposed++ } } })
    try {
      useShip.setState({ seated: SKIFF })
      mountAndRemove()
      expect(disposed).toBe(0)
      useShip.setState({ seated: null })
      mountAndRemove()
      expect(disposed).toBe(SHIP_KINDS.length)
    } finally { for (const [id, sound] of real) registerShipLook(id, { sound }) }
  })
})
