/**
 * The ships' voices are let go when TERRAIN closes with nobody seated, never while somebody is still in a seat (owner's
 * bug, 2026-12-22: a drag in VIEW made TERRAIN inactive, the plain cockpit went away and took the voice with it, and
 * nothing brought it back; terrain/ShipCockpit.tsx).
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { letShipVoicesGo } from '../ShipCockpit'
import { useShip } from '../../store/useShip'
import { registerShipLook, shipLook } from '../../lib/ships/flight'
import { SHIP_KINDS, SKIFF } from '../../lib/ships/shipDef'

afterEach(() => { useShip.setState({ seated: null }) })

describe('the plain cockpit going away', () => {
  it('keeps every voice while somebody is seated, and lets them go when nobody is', () => {
    const real = SHIP_KINDS.map((k) => [k.id, shipLook(k.id).sound] as const)
    let disposed = 0
    for (const k of SHIP_KINDS) registerShipLook(k.id, { sound: { enter: () => {}, update: () => {}, exit: () => {}, dispose: () => { disposed++ } } })
    try {
      useShip.setState({ seated: SKIFF })
      letShipVoicesGo()
      expect(disposed).toBe(0)
      useShip.setState({ seated: null })
      letShipVoicesGo()
      expect(disposed).toBe(SHIP_KINDS.length)
    } finally { for (const [id, sound] of real) registerShipLook(id, { sound }) }
  })
  it('is what the cockpit runs as it goes, and nothing else there lets a voice go', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../ShipCockpit.tsx'), 'utf8')
    expect(src).toContain('useEffect(() => letShipVoicesGo, [])')
    expect(src.match(/\.dispose\(\)/g)?.length).toBe(1)
  })
})

describe('the aiming mark in a ship', () => {
  it('is hidden while seated, as it is in VIEW: nothing to aim, and the middle of the view stays clear (owner, 2026-12-22)', () => {
    const view = fs.readFileSync(path.resolve(__dirname, '../TerrainView.tsx'), 'utf8')
    expect(view).toContain("const flying = useShip((s) => s.seated !== null)")
    expect(view).toContain("<span className={`terrain-crosshair${covered || resting || flying ? ' is-covered' : ''}`} aria-hidden />")
    // One rule hides it, on every size of screen and whatever the mouse is doing.
    const css = fs.readFileSync(path.resolve(__dirname, '../../styles.css'), 'utf8')
    expect(css).toContain('.terrain-crosshair.is-covered,\n.terrain-crosshair.is-covered + .terrain-crosshair-ring { visibility: hidden; }')
  })
})
