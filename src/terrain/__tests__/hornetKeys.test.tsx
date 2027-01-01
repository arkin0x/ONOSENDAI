/**
 * hornetKeys.test.tsx - the key strip beside the hotbar with a mouse (terrain/TerrainView.tsx ShipKeysChip) names each
 * vehicle's own controls (EVERY SHIP UNIQUE; slice 2 of the Cyber Hornet): the bike's THROTTLE W S, STEER A D, ACCEL
 * SHIFT and JUMP SPACE, never a ship's BURN or STOP; a ship's strip is as it was; ACCEL held lights the pips.
 */
import { afterEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import { createElement } from 'react'
import { mount, textOf, type Mounted } from '../../test/elementRoot'
import { ShipKeysChip } from '../TerrainView'
import { useShip, useShipAccel } from '../../store/useShip'
import { HORNET, SAILFIN } from '../../lib/ships/shipDef'

let m: Mounted | null = null
afterEach(async () => { await m?.unmount(); m = null; useShip.setState({ seated: null, step: 0, burn: false }); useShipAccel.setState({ on: false }) })

// The Cyber Hornet prints its keys on its own pads (hud/RacerPads.tsx; owner, 2027-01-01) and has no strip: its keys as a
// strip are tested on a copy without the pads, as any ground vehicle with keys of its own and no pads would show them.
const STRIPPED = { ...HORNET, racerPads: false }

const lit = (x: Mounted): number => x.all().filter((h) => h.props.className === 'is-lit').length
const words = (x: Mounted): string => x.all().filter((h) => h.type !== '#text').slice(0, 1).map(textOf).join('')

describe('the key strip', () => {
  it('the Cyber Hornet, its keys on its pads: no strip', async () => {
    useShip.setState({ seated: HORNET, step: 0, burn: false })
    m = await mount(createElement(ShipKeysChip))
    expect(m.all().some((h) => String(h.props.className ?? '').includes('terrain-shipkeys'))).toBe(false)
  })

  it("a ground vehicle's own keys: THROTTLE, STEER, ACCEL and JUMP, with their keys; no BURN, no STOP", async () => {
    useShip.setState({ seated: STRIPPED, step: 0, burn: false })
    m = await mount(createElement(ShipKeysChip))
    const t = words(m)
    expect(t).toContain('THROTTLEWS')
    expect(t).toContain('STEERAD')
    expect(t).toContain('ACCELSHIFT')
    expect(t).toContain('JUMPSPACE')
    expect(t).not.toContain('BURN')
    expect(t).not.toContain('STOP')
  })

  it('a ship keeps its own: THROTTLE, BURN and STOP', async () => {
    useShip.setState({ seated: SAILFIN, step: 0, burn: false })
    m = await mount(createElement(ShipKeysChip))
    const t = words(m)
    expect(t).toContain('THROTTLEWS')
    expect(t).toContain('BURNSHIFT')
    expect(t).toContain('STOPX')
  })

  it("the bike's four stand each name over its keys, so the strip is no wider than a ship's three in a row", async () => {
    useShip.setState({ seated: STRIPPED, step: 0, burn: false })
    m = await mount(createElement(ShipKeysChip))
    const chip = m.all().find((h) => String(h.props.className ?? '').includes('terrain-shipkeys '))
    expect(String(chip?.props.className)).toContain('terrain-shipkeys--stacked')
    expect(m.all().filter((h) => h.props.className === 'terrain-shipkeys__group').length).toBe(4)
    await m.unmount()
    useShip.setState({ seated: SAILFIN, step: 0, burn: false })
    m = await mount(createElement(ShipKeysChip))
    expect(m.all().some((h) => String(h.props.className ?? '').includes('terrain-shipkeys--stacked'))).toBe(false)
  })

  it('ACCEL held lights every pip, as the afterburner does', async () => {
    useShip.setState({ seated: STRIPPED, step: 1, burn: false })
    m = await mount(createElement(ShipKeysChip))
    expect(lit(m)).toBe(1)
    await m.unmount()
    useShipAccel.setState({ on: true })
    m = await mount(createElement(ShipKeysChip))
    expect(lit(m)).toBe(HORNET.steps.length - 1)
  })
})
