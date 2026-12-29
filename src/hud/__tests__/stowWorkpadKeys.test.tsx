/**
 * stowWorkpadKeys.test.tsx: STOW WORKPAD with a mouse and keys (owner, 2026-12-29, flying the combined build on a
 * desktop: "entering the brawler after deploying the build pad - throttle no longer works with the keyboard. OH. Just
 * found it. i touched the screen and the throttle ui appeared with the stow warning. We need to show that on
 * desktop/keyboard devices too so the user knows").
 * - Seated with the pad set down, the plate in the throttle's place is STOW WORKPAD with its E for every input, not
 *   only a finger's; any ship whose pad is out, not a Brawler check. Without the pad, keys and a mouse draw no lever.
 * - W or S pressed while the pad holds the ship: thrust stays off, and the plate (and the chip beside the hotbar) give
 *   a short pulse, again on each press; never for a press from before the pad was set down.
 * - A click on it stows the pad, and the plate is gone with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  g.innerWidth = 1440
  g.innerHeight = 900
  // A desktop: its main pointer is a mouse.
  g.matchMedia = (q: string) => ({ matches: /pointer:\s*fine|hover:\s*hover/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} })
})
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))

import { createElement } from 'react'
import { ShipThrottle } from '../ShipThrottle'
import { ShipKeysChip } from '../../terrain/TerrainView'
import { allStop, useShip, useThrustBlocked } from '../../store/useShip'
import { shipDrive } from '../../lib/ships/drive'
import { BRAWLER, SAILFIN, type ShipKind } from '../../lib/ships/shipDef'
import { stowWorkPad, useWorkPad } from '../../store/workPadStore'
import { walkKeyDown, walkKeyUp } from '../../hooks/useKeyboard'
import { useCyberspace } from '../../store/useCyberspace'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'

const wears = (h: Host, cls: string): boolean => String(h.props.className ?? '').split(' ').includes(cls)
const placedFor = (k: ShipKind) => ({ kind: k.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down: { axis: 'y' as const, dir: -1 as const }, fwd: [0, 0, -1] as [number, number, number], side: 16 })

let open: Mounted | null = null
const plate = (): Host | undefined => open?.all().find((h) => wears(h, 'ship-throttle'))
const chip = (): Host | undefined => open?.all().find((h) => wears(h, 'terrain-shipkeys'))

/** Seated in `k` with its pad set down, as deploying it and getting back in leave it (store/workPadStore.ts). */
function padOut(k: ShipKind): void {
  useShip.setState({ seated: k })
  allStop()
  useWorkPad.setState({ placed: placedFor(k) })
  shipDrive.seated = true
  shipDrive.frozen = true
}

const key = async (code: 'KeyW' | 'KeyS'): Promise<void> => {
  walkKeyDown({ code, key: code.slice(3).toLowerCase(), repeat: false, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} } as unknown as KeyboardEvent)
  walkKeyUp(code)
  await settled(1)
}

beforeEach(() => {
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 0
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => {}
  useCyberspace.setState({ walking: true })
})
afterEach(async () => {
  await open?.unmount()
  open = null
  useWorkPad.setState({ placed: null })
  shipDrive.seated = false
  shipDrive.frozen = false
  useShip.setState({ seated: null, step: 0, burn: false, reverse: false, ease: 0 })
  useCyberspace.setState({ walking: false })
})

describe('STOW WORKPAD with a mouse and keys', () => {
  it('shows in the throttle\'s place for keys too, for any ship whose pad is out; no lever for keys otherwise', async () => {
    useShip.setState({ seated: BRAWLER })
    open = await mount(createElement(ShipThrottle, { finger: false, terrain: true }))
    expect(plate()).toBeUndefined()
    for (const k of [BRAWLER, SAILFIN]) {
      padOut(k)
      await settled(1)
      const p = plate()!
      expect(wears(p, 'is-stow')).toBe(true)
      expect(textOf(p)).toBe('STOWWORKPADE')
      expect(p.props['aria-label']).toBe('Stow work pad (E)')
      expect(wears(p, 'is-pulse')).toBe(false)
      useWorkPad.setState({ placed: null }); shipDrive.frozen = false
      await settled(1)
      expect(plate()).toBeUndefined()
    }
  })

  it('W or S while it holds the ship: no thrust, and a pulse on the plate and the chip, again on each press', async () => {
    padOut(BRAWLER)
    open = await mount(createElement('div', null, createElement(ShipThrottle, { finger: false, terrain: true }), createElement(ShipKeysChip)))
    const n0 = useThrustBlocked.getState().n
    expect(wears(plate()!, 'is-pulse')).toBe(false)
    expect(wears(chip()!, 'is-pulse')).toBe(false)
    const firstPlate = plate()!
    await key('KeyW')
    expect(useThrustBlocked.getState().n).toBe(n0 + 1)
    expect(useShip.getState()).toMatchObject({ step: 0, ease: 0, burn: false, reverse: false })
    expect(wears(plate()!, 'is-pulse')).toBe(true)
    expect(wears(chip()!, 'is-pulse')).toBe(true)
    // Each press draws it afresh, so its pulse plays again.
    const pulsed = plate()!
    expect(pulsed).not.toBe(firstPlate)
    await key('KeyS')
    expect(useThrustBlocked.getState().n).toBe(n0 + 2)
    expect(useShip.getState()).toMatchObject({ step: 0, reverse: false })
    expect(plate()).not.toBe(pulsed)
    expect(wears(plate()!, 'is-pulse')).toBe(true)
  })

  it('a click stows the pad and the plate goes; set down again, it shows with no pulse left over from before', async () => {
    padOut(BRAWLER)
    open = await mount(createElement(ShipThrottle, { finger: false, terrain: true }))
    await key('KeyW')
    expect(wears(plate()!, 'is-pulse')).toBe(true)
    ;(plate()!.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {} })
    await settled(1)
    expect(useWorkPad.getState().placed).toBeNull()
    expect(shipDrive.frozen).toBe(false)
    expect(plate()).toBeUndefined()
    padOut(BRAWLER)
    await settled(1)
    expect(wears(plate()!, 'is-pulse')).toBe(false)
    stowWorkPad()
  })
})
