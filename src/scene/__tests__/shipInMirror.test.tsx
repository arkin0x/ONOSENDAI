/**
 * shipInMirror.test.tsx - a gravity well's reflection shows the ship you sit in as others see it, and nothing that is
 * fixed to the camera (scene/wellMirror.ts). The well draws the scene with six cameras of its own: the cockpit, drawn
 * wherever the camera is, stood in all six, and your ship was not there at all from its own seat.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

vi.mock('../AvatarShape', async () => {
  const { createElement } = await import('react')
  return { AvatarShape: (p: { outline?: boolean; firstPerson?: boolean }) => createElement('group', { name: p.outline ? 'proven-outline' : p.firstPerson ? 'inside' : 'whole' }) }
})
vi.mock('../TapTarget', async (real) => ({ ...(await real<object>()), TapTarget: () => null }))
vi.mock('../../store/useAvatars', async (real) => ({ ...(await real<object>()), useAvatarShard: () => null }))
// The seat alone: the store's own rules (a ship not in your hand puts you out of it) are its own tests'.
vi.mock('../../store/useShip', async (real) => {
  const { create } = await import('zustand')
  return { ...(await real<object>()), useShip: create(() => ({ seated: null as { id: string } | null })) }
})
// Any hull: what the ships look like is their own tests'.
const made = vi.hoisted(() => ({ lite: [] as Array<boolean | undefined> }))
vi.mock('../../lib/ships/outside', async (real) => {
  const { Group } = await import('three')
  return { ...(await real<object>()), shipOutside: () => ({ scale: 1, engine: { size: 1, at: [0, 0, 1] }, build: (lite?: boolean) => { made.lite.push(lite); const object = new Group(); object.name = 'hull'; return { object, dispose: () => {} } } }) }
})

import { act, createElement } from 'react'
import { Group, Quaternion, Vector3, type Object3D } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { Cockpit } from '../../lib/ships/look/cockpit'
import type { ShipFlightState } from '../../lib/ships/look/shipFlightState'
import { Avatar } from '../Avatar'
import { ownOnly, shownInScene } from '../portalRegistry'
import { ShipCockpit } from '../ships/ShipCockpit'
import { useCyberspace } from '../../store/useCyberspace'
import { useFollowView } from '../../store/followView'
import { useGravityWells } from '../../store/useGravityWells'
import { useShip } from '../../store/useShip'

let r: R3fRoot
/** What had its shaders compiled, and whether into a target, as the world and a reflection are drawn. */
const compiled: Array<[string, boolean]> = []
const before = useCyberspace.getState()
const all = (name: string): Object3D[] => { const out: Object3D[] = []; r.state().scene.traverse((o) => { if (o.name === name) out.push(o) }); return out }

beforeEach(async () => {
  useCyberspace.setState({ identity: { ...before.identity, pubkey: 'c'.repeat(64) }, walking: true, focus: null, scaleExp: 0, spectate: null, exploreIndex: null })
  useGravityWells.setState({ owners: [{ wells: [{}] }] as never })
  useShip.setState({ seated: { id: 'any' } } as never)
  r = await r3fRoot()
  // The root has a renderer to give the rest to once something is drawn.
  await r.render(createElement('group'))
  compiled.length = 0
  let target: unknown = null
  Object.assign(r.state().gl, { getRenderTarget: () => target, setRenderTarget: (t: unknown) => { target = t }, compile: (o: Object3D) => { compiled.push([o.name, target !== null]) } })
})
afterEach(async () => {
  await r.unmount()
  useCyberspace.setState({ identity: before.identity, walking: false, focus: before.focus, scaleExp: before.scaleExp })
  useGravityWells.setState({ owners: [] })
  useFollowView.setState({ on: false, outside: false, away: false })
  useShip.setState({ seated: null })
})

describe('the ship you sit in, beside a gravity well', () => {
  it('from its seat: the ship for the reflection alone, pointing where you look; no second you', async () => {
    await r.render(createElement(Avatar))
    expect(all('ship-outside')).toHaveLength(1)
    const ship = all('ship-outside')[0]
    expect(shownInScene(ship)).toBe(false)
    expect(all('whole')).toHaveLength(0)
    r.state().camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 1.2)
    await r.frame()
    expect(ship.quaternion.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.2))).toBeLessThan(1e-6)
  })

  it('from behind: one ship, drawn for everyone', async () => {
    await r.render(createElement(Avatar))
    await act(async () => useFollowView.setState({ outside: true }))
    expect(all('ship-outside')).toHaveLength(1)
    expect(shownInScene(all('ship-outside')[0])).toBe(true)
  })

  it('its light ship is made as you sit down, once: nothing is made as wells come and go in a flight', async () => {
    useGravityWells.setState({ owners: [] })
    useShip.setState({ seated: null })
    await r.render(createElement(Avatar))
    made.lite.length = 0
    await act(async () => useShip.setState({ seated: { id: 'another' } } as never))
    expect(made.lite).toEqual([true])
    expect(compiled).toEqual([['hull', true]])
    expect(r.state().gl.getRenderTarget()).toBe(null)
    expect(all('ship-outside')).toHaveLength(0)
    for (let i = 0; i < 3; i++) {
      await act(async () => useGravityWells.setState({ owners: [{ wells: [{}] }] as never }))
      expect(all('ship-outside')).toHaveLength(1)
      expect(all('hull')).toHaveLength(1)
      await act(async () => useGravityWells.setState({ owners: [] }))
      expect(all('ship-outside')).toHaveLength(0)
    }
    await act(async () => useShip.setState({ seated: null }))
    await act(async () => useShip.setState({ seated: { id: 'another' } } as never))
    expect(made.lite).toEqual([true])
  })

  it('from behind it is the whole ship, made as you first look and kept', async () => {
    useShip.setState({ seated: { id: 'third' } } as never)
    await r.render(createElement(Avatar))
    made.lite.length = 0
    for (let i = 0; i < 3; i++) {
      await act(async () => useFollowView.setState({ outside: true }))
      expect(all('hull')).toHaveLength(1)
      await act(async () => useFollowView.setState({ outside: false }))
    }
    expect(made.lite).toEqual([false])
  })
})

it('the cockpit is in no view but your own', async () => {
  const group = new Group()
  const cockpit = { group, layout: () => {}, update: () => {}, dispose: () => {} } as unknown as Cockpit
  await r.render(createElement(ShipCockpit, { state: {} as ShipFlightState, build: () => cockpit }))
  expect(ownOnly).toContain(group)
  await r.render(createElement('group'))
  expect(ownOnly).not.toContain(group)
})
