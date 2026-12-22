/** Which ships are made ready ahead (scene/ships/ShipsAhead.tsx): yours, in the hotbar; none for a player with none. */
import { afterEach, describe, expect, it } from 'vitest'
import { SKIFF } from '../../lib/ships/shipDef'
import { useTerrain } from '../../store/useTerrain'
import { buildsInBackground, shipsInHotbar } from '../ships/ShipsAhead'
import { busyNow, makeStillness, STILL_MS } from '../ships/still'
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { shipFlight } from '../../lib/ships/flight'
import { setWalkMenuCovering } from '../../store/walkInput'
import { holdReleaseAll, holdStart } from '../../store/walkHold'

const was = useTerrain.getState().inventory
const put = (hotbar: number[], ships?: Record<string, 'made'>): void => useTerrain.setState({ inventory: { ...was, hotbar, ships } as typeof was })
afterEach(() => useTerrain.setState({ inventory: was }))

describe('shipsInHotbar', () => {
  it('is empty with no ship, with one in the bag only, and with one that is not yours', () => {
    put([1, 2, 0]); expect(shipsInHotbar()).toBe('')
    put([1, 2, 0], { [SKIFF.id]: 'made' }); expect(shipsInHotbar()).toBe('')
    put([1, SKIFF.itemId, 0]); expect(shipsInHotbar()).toBe('')
  })
  it('names yours in the hotbar', () => { put([1, SKIFF.itemId, 0], { [SKIFF.id]: 'made' }); expect(shipsInHotbar()).toBe(SKIFF.id) })
})

describe('truly still', () => {
  const rig = () => { const at = { now: 0, busy: false }; return { at, you: makeStillness(() => at.now, () => at.busy) } }
  it('is so only after two seconds with nothing touched', () => {
    const { at, you } = rig()
    at.now = STILL_MS - 1; expect(you.still()).toBe(false)
    at.now = STILL_MS; expect(you.still()).toBe(true)
    you.touch(); expect(you.still()).toBe(false)
    at.now += STILL_MS; expect(you.still()).toBe(true)
  })
  it('a finger resting on the glass is touching, however long it does not move', () => {
    const { at, you } = rig()
    you.down(1); you.down(2); at.now = 60_000; expect(you.still()).toBe(false)
    you.up(1); at.now = 120_000; expect(you.still()).toBe(false)
    you.up(2); expect(you.still()).toBe(false)
    at.now += STILL_MS; expect(you.still()).toBe(true)
  })
  it('counts two seconds from the end of a walk or a fall, not from the last touch', () => {
    const { at, you } = rig()
    at.busy = true; at.now = 10_000; expect(you.still()).toBe(false)
    at.busy = false; expect(you.still()).toBe(false)
    at.now += STILL_MS; expect(you.still()).toBe(true)
  })
  it('walking, falling, flying and a menu over the world are all busy; standing is not', () => {
    useCyberspace.setState({ walking: true })
    try {
      expect(busyNow()).toBe(false)
      useWalk.setState({ falling: true }); expect(busyNow()).toBe(true); useWalk.setState({ falling: false })
      setWalkMenuCovering(true); expect(busyNow()).toBe(true); setWalkMenuCovering(false)
      shipFlight.seated = true; expect(busyNow()).toBe(false); shipFlight.speed = 5; expect(busyNow()).toBe(true); shipFlight.seated = false; shipFlight.speed = 0
      holdStart('test', { fwd: 1, strafe: 0, vert: 0 }); expect(busyNow()).toBe(true); holdReleaseAll()
      expect(busyNow()).toBe(false)
    } finally { useCyberspace.setState({ walking: false }) }
  })
})

it('asks the browser whether it builds shaders in the background: without that, nothing is made ahead', () => {
  const gl = (...has: string[]) => ({ extensions: { has: (n: string) => has.includes(n) } }) as unknown as Parameters<typeof buildsInBackground>[0]
  expect(buildsInBackground(gl('KHR_parallel_shader_compile'))).toBe(true)
  expect(buildsInBackground(gl('OES_texture_float_linear'))).toBe(false)
})
