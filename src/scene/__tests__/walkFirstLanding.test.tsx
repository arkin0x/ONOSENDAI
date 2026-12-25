/**
 * walkFirstLanding.test.tsx - the view stays with a new walker as their first moves land.
 *
 * Someone with no chain yet walks (or flies a ship) for ten seconds; then those moves land. Two things change at once: a
 * chain of their own begins, and the anchor moves to where the moves end. The rig re-framed the view for the first and so
 * lost the frame it carries the camera from for the second: the eye stood as far off as they had walked (85 gibsons on
 * foot, 219 in a ship) and eased back for over a second, and for one frame the camera faced straight ahead, whichever way
 * they looked. What does need framing is framed as before: the page's first look, somebody else's chain, a far place.
 *
 * The real rig (Scene.tsx Rig) in an R3F root with no WebGL.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

// The rig and the controls listen on the window and the canvas's document; the stores keep settings in localStorage.
// Hoisted, so they are there before the modules below load.
const quiet = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  for (const k of ['addEventListener', 'removeEventListener']) g[k] ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
    }
  }
  return { addEventListener: () => {}, removeEventListener: () => {} }
})

import { act } from '@react-three/fiber'
import { createElement } from 'react'
import { Vector3 } from 'three'
import { Rig } from '../Scene'
import { faceWalkToward } from '../../lib/walkLook'
import { walkFall } from '../../lib/walkEye'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

const START: Position = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }
const at = (z: number): Position => ({ ...START, z: START.z + BigInt(z) })
const kept = useCyberspace.getState()

let root: R3fRoot | null = null
afterEach(async () => { await root?.unmount(); root = null; useCyberspace.setState(kept, true) })

const branch = (): string | undefined => (window as unknown as { __rigLast?: { branch: string } }).__rigLast?.branch
/** Where the camera is in gibsons from START, whatever the scene is anchored on (render z runs against the world's). */
function eye(): Vector3 {
  const a = useCyberspace.getState().anchor, p = root!.state().camera.position
  return new Vector3(p.x + Number(a.x - START.x), p.y + Number(a.y - START.y), Number(a.z - START.z) - p.z)
}
const facing = (): Vector3 => new Vector3(0, 0, -1).applyQuaternion(root!.state().camera.quaternion)

/**
 * A page opened by someone with no chain, who then walks `far` gibsons, nothing of it landed yet. The scene's clocks run
 * with the frames (r3fRoot frameClock): the camera's ease reads performance.now, and a busy machine's pause between two
 * frames must not count as time the view moved in.
 */
async function walked(far: number, walking = true): Promise<void> {
  root = await r3fRoot({ width: 390, height: 844 }, { frameClock: true })
  await root.render(createElement('group'))
  ;(root.state().gl.domElement as unknown as { ownerDocument: unknown }).ownerDocument = quiet
  useCyberspace.setState({ walking, genesisId: '', scaleExp: 0, anchor: START, position: START, cursor: START })
  await root.render(createElement(Rig))
  expect(branch()).toBe('reframe')
  for (let i = 0; i < 90; i++) await root.frame()
  if (walking) faceWalkToward({ x: 1, y: 0, z: 0 })
  for (let i = 0; i < 10; i++) await root.frame()
  for (let z = 1; z <= far; z++) {
    await act(async () => { useCyberspace.setState({ cursor: at(z) }) })
    await root.frame()
  }
  // The camera follows by the walk's own clock, which is real time: it catches up, as it does in play, however slow the machine.
  const last = new Vector3(0, 0, Infinity)
  for (let i = 0; i < 500 && eye().distanceTo(last) > 0.002; i++) {
    last.copy(eye())
    await new Promise((go) => setTimeout(go, 16))
    await root.frame()
  }
  if (walking) expect(Math.abs(eye().z - far)).toBeLessThan(1)
}

describe('the first moves of a new chain landing', () => {
  it('the camera goes on from where it was, facing the way you look', async () => {
    await walked(100)
    const before = eye(), look = facing()
    expect(look.x).toBeGreaterThan(0.99)
    await act(async () => { useCyberspace.setState({ genesisId: 'mine', anchor: at(100), position: at(100) }) })
    // Before a frame is drawn as well: what is read off the camera meanwhile is the way you look.
    expect(facing().distanceTo(look)).toBeLessThan(0.01)
    for (let i = 0; i < 5; i++) {
      await root!.frame()
      expect(eye().distanceTo(before)).toBeLessThan(3)
      expect(facing().distanceTo(look)).toBeLessThan(0.01)
    }
  })

  it('and so does it with the anchor landing right after the chain, no frame drawn between, as in play', async () => {
    await walked(100)
    const before = eye()
    await act(async () => { useCyberspace.setState({ genesisId: 'mine' }) })
    await act(async () => { useCyberspace.setState({ anchor: at(100), position: at(100) }) })
    let off = 0
    for (let i = 0; i < 5; i++) { await root!.frame(); off = Math.max(off, eye().distanceTo(before)) }
    // Without the carry: the hundred gibsons walked.
    expect(off).toBeLessThan(3)
  })

  it.each([5, 8, -40])('and so does it in the air, a jump or a fall holding you %i gibsons from where it began', async (up) => {
    await walked(100)
    // Held at a height, as a jump holds it: the frame loop settles these itself when no fall runs.
    const fall = Object.getOwnPropertyDescriptors(walkFall)
    Object.defineProperties(walkFall, { active: { get: () => true, set: () => {}, configurable: true }, offset: { get: () => up, set: () => {}, configurable: true } })
    try {
      for (let i = 0; i < 40; i++) { await new Promise((go) => setTimeout(go, 8)); await root!.frame() }
      const before = eye(), look = facing()
      await act(async () => { useCyberspace.setState({ genesisId: 'mine' }) })
      expect(facing().distanceTo(look)).toBeLessThan(0.01)
      await act(async () => { useCyberspace.setState({ anchor: at(100), position: at(100) }) })
      let off = 0
      for (let i = 0; i < 5; i++) { await root!.frame(); off = Math.max(off, eye().distanceTo(before)) }
      expect(off).toBeLessThan(0.5)
    } finally { Object.defineProperties(walkFall, fall) }
  })

  it('and so does it with the anchor landing a frame after the chain', async () => {
    await walked(100)
    const before = eye()
    await act(async () => { useCyberspace.setState({ genesisId: 'mine' }) })
    await root!.frame()
    await act(async () => { useCyberspace.setState({ anchor: at(100), position: at(100) }) })
    await root!.frame()
    expect(eye().distanceTo(before)).toBeLessThan(3)
  })
})

describe('later moves landing', () => {
  /** Walks `far` at a gibson a frame and lands there, still walking: how far the view goes in the frame of the landing. */
  async function landing(far: number, to = far): Promise<number> {
    await walked(1)
    await act(async () => { useCyberspace.setState({ genesisId: 'mine' }) })
    for (let z = 2; z <= far; z++) {
      await act(async () => { useCyberspace.setState({ cursor: at(z) }) })
      await root!.frame()
    }
    const before = eye()
    await act(async () => { useCyberspace.setState({ anchor: at(to), position: at(to), cursor: at(to) }) })
    await root!.frame()
    return eye().distanceTo(before)
  }

  it.each([200, 400])('%i gibsons after the last one: the view goes on, trailing as far behind as it did', async (far) => {
    expect(await landing(far)).toBeLessThan(1.5)
  })

  it('put 5,000 away by them: a cut, there at once', async () => {
    await landing(200, 5200)
    expect(Math.abs(eye().z - 5200)).toBeLessThan(3)
  })
})

describe('what is framed as before', () => {
  it('a chain that begins far from where you were drawn', async () => {
    await walked(20)
    await act(async () => { useCyberspace.setState({ genesisId: 'mine', anchor: at(5000), position: at(5000), cursor: at(5000) }) })
    expect(branch()).toBe('reframe')
    await root!.frame()
    expect(eye().distanceTo(new Vector3(0, 0, 5000))).toBeLessThan(3)
  })

  it('a respawn a few steps from where you stand', async () => {
    await walked(20)
    await act(async () => { useCyberspace.setState({ genesisId: 'again', anchor: START, position: START, cursor: START }) })
    expect(branch()).toBe('reframe')
    await root!.frame()
    expect(Math.abs(eye().z)).toBeLessThan(3)
  })

  it('another identity, even where you stand', async () => {
    await walked(20)
    await act(async () => { useCyberspace.setState({ genesisId: 'theirs', identity: { ...useCyberspace.getState().identity, pubkey: 'b'.repeat(64) } } as never) })
    expect(branch()).toBe('reframe')
  })

  it('a chain that begins while you are not walking', async () => {
    await walked(20, false)
    await act(async () => { useCyberspace.setState({ genesisId: 'mine', anchor: at(20), position: at(20) }) })
    expect(branch()).toBe('reframe')
  })
})
