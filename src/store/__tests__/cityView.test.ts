/**
 * cityView.test.ts: block 500,000 opens as the Cyber City, whole, from every way to open it (launch, 2026-12-30: outside
 * the tutorial it was a yellow cube in an empty box), and a zoom made by hand is never changed. Every other block keeps
 * its own framing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const look = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  return { row: -1, stop: null as unknown }
})
vi.mock('../../lib/hyperspace/compactIndex', async (orig) => ({
  ...(await orig<typeof import('../../lib/hyperspace/compactIndex')>()),
  rowByRootOrHash: () => look.row,
  rowByLandfallCoord: () => -1,
  stopAt: () => look.stop,
}))

import { selectStopInScene, viewStation, viewStop } from '../../hud/HyperspacePanel'
import { CITY_COORD, CITY_FROM, CITY_HEIGHT, CITY_LABEL, CITY_SCALE_EXP, cityPlace, isCityPort } from '../../lib/hyperspace/city'
import { placeHex } from '../../lib/coordRoute'
import { insertStop } from '../../lib/hyperspace/station'
import type { Stop } from '../../lib/hyperspace/stops'
import { cityDistance, cityViewUp, viewCity } from '../cityView'
import { startCityRoute } from '../cityRoute'
import { useTutorial } from '../useTutorial'
import { startCoordRoute } from '../useCoordRoute'
import { useCyberspace } from '../useCyberspace'
import { getStopIndex, useHyperspace } from '../useHyperspace'
import { useToast } from '../useToast'
import { setTutorialZoom, useTutorialCam } from '../useTutorialCam'

const HASH = '00000000000000000024fb37364cbf81fd49cc2d51c09c75c35433c3a1945d04'
const port = (height: number, root: string): Stop => ({ height, kind: 'port', merkleRoot: root, blockHash: null, coordExact: BigInt('0x' + root), coordApprox: BigInt('0x' + root) }) as Stop
const CITY = port(CITY_HEIGHT, CITY_COORD)
const OTHER = port(971_270, '6edfc6badd201e338a5003ac86485f273838406c7825caae704e71824c985e93')

const cs = () => useCyberspace.getState()
const visit = (hex: string, search = ''): (() => void) => startCoordRoute({ pathname: `/C/${hex}`, search, hash: '' }, { replaceState: vi.fn() })
/** The block list coming in. */
const listIn = async (stop: Stop): Promise<void> => {
  look.row = 0; look.stop = stop
  useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
  await vi.advanceTimersByTimeAsync(2_500)
}
const showsCity = (): void => {
  expect(cs().focus?.position).toEqual(cityPlace().position)
  expect(cs().focus?.plane).toBe(1)
  expect(cs().scaleExp).toBe(CITY_SCALE_EXP)
  expect(cityViewUp()).toBe(true)
  expect(useTutorialCam.getState().zoom).toBe(cityDistance())
  expect(useTutorialCam.getState().from).toEqual(CITY_FROM)
}

beforeEach(() => {
  vi.useFakeTimers()
  cs().clearFocus()
  setTutorialZoom(null)
  useToast.getState().dismiss()
  useCyberspace.setState({ scaleExp: 0 })
  look.row = -1; look.stop = null
})

describe('a /C/ link to the city', () => {
  it('shows the city at once, before the block list, with ?mode=view too, and the list coming in moves nothing', async () => {
    for (const search of ['', '?mode=view']) {
      cs().clearFocus()
      const stop = visit(CITY_COORD, search)
      showsCity()
      const before = cs().focus
      await listIn(CITY)
      expect(cs().focus).toBe(before)
      showsCity()
      expect(useToast.getState().toast?.label).toBe('Block 500,000 · port')
      stop()
      look.row = -1
    }
  })

  it('from the spot the view looks at, as a link copied off it once was, shows the city and gets its toast', async () => {
    const { position, plane } = cityPlace()
    const stop = visit(placeHex(position, plane))
    showsCity()
    await listIn(CITY)
    showsCity()
    expect(useToast.getState().toast?.label).toBe('Block 500,000 · port')
    stop()
    // One gibson off it is its own place.
    cs().clearFocus()
    look.row = -1
    visit(placeHex({ ...position, x: position.x + 1n }, plane))()
    expect(cityViewUp()).toBe(false)
  })

  it('keeps a zoom made by hand before the list came in', async () => {
    const stop = visit(CITY_COORD)
    useCyberspace.setState({ scaleExp: 6 })
    // The camera is the player's with it.
    expect(useTutorialCam.getState().zoom).toBeNull()
    await listIn(CITY)
    expect(cs().scaleExp).toBe(6)
    expect(useTutorialCam.getState().zoom).toBeNull()
    stop()
  })

  it("by the block's hash goes to the city once the list has it, at the player's own zoom if there is one", async () => {
    let stop = visit(HASH)
    expect(cityViewUp()).toBe(false)
    await listIn(CITY)
    showsCity()
    expect(cs().focus?.label).toBe(CITY_LABEL)
    stop()
    cs().clearFocus()
    look.row = -1
    stop = visit(HASH)
    useCyberspace.setState({ scaleExp: 9 })
    await listIn(CITY)
    expect(cs().scaleExp).toBe(9)
    expect(useHyperspace.getState().viewedStop).toBe(CITY_HEIGHT)
    stop()
  })

  it('any other port still lands at 2^34 with no camera asked for', async () => {
    const stop = visit(OTHER.merkleRoot)
    await listIn(OTHER)
    expect(cs().scaleExp).toBe(34)
    expect(useTutorialCam.getState().zoom).toBeNull()
    stop()
  })
})

describe('a block viewed from a list or a number', () => {
  it('the city for 500,000, its own 2^34 for any other, and the camera ask never follows to the next block', () => {
    viewStop(CITY)
    showsCity()
    viewStop(OTHER)
    expect(cs().scaleExp).toBe(34)
    expect(useTutorialCam.getState().zoom).toBeNull()
    expect(cityViewUp()).toBe(false)
  })

  it('VIEW STATION on it is the city too', () => {
    viewStation(CITY)
    showsCity()
    viewStation(OTHER)
    expect(cs().scaleExp).toBe(34)
  })

  it("a tap on the block in the scene keeps the player's zoom", () => {
    insertStop(getStopIndex(), CITY)
    useCyberspace.setState({ scaleExp: 12 })
    selectStopInScene(CITY_HEIGHT)
    expect(cs().scaleExp).toBe(12)
    expect(useHyperspace.getState().viewedStop).toBe(CITY_HEIGHT)
    expect(useTutorialCam.getState().zoom).toBeNull()
  })
})

describe('the camera', () => {
  it('is asked for again when your chain comes in under the view, unless the zoom is the player\'s by then', () => {
    viewCity()
    // The rig eased there.
    setTutorialZoom(null)
    useCyberspace.setState({ genesisId: 'a'.repeat(64) })
    showsCity()
    useCyberspace.setState({ scaleExp: 5 })
    useCyberspace.setState({ genesisId: 'b'.repeat(64) })
    expect(useTutorialCam.getState().zoom).toBeNull()
  })

  it("leaving the view never drops somebody else's ask", () => {
    viewCity()
    setTutorialZoom(12)
    cs().clearFocus()
    expect(useTutorialCam.getState().zoom).toBe(12)
  })
})

it('a phone held upright is framed for its own wide angle from the first moment, before the lens has set it', () => {
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915 })
  try {
    viewCity()
    // 76 degrees across: 18 cells each way fill it from 23 out. Taken for the wide screen's 55 upright, it was 76 out.
    expect(useTutorialCam.getState().zoom).toBeGreaterThan(20)
    expect(useTutorialCam.getState().zoom).toBeLessThan(26)
  } finally { vi.unstubAllGlobals() }
})

it("the city's port is only that gibson in ideaspace", () => {
  const { x, y, z } = cityPlace().position
  expect(isCityPort({ x, y: y - 32n, z }, 1)).toBe(true)
  expect(isCityPort({ x, y: y - 32n, z }, 0)).toBe(false)
  expect(isCityPort({ x, y, z }, 1)).toBe(false)
})

it('/city opens on the city, on arrival and on Back onto it; no other address does', () => {
  const pop: Array<() => void> = []
  const at = { pathname: '/city' }
  const history = { state: null, replaceState: vi.fn() }
  vi.stubGlobal('window', { location: at, history, innerWidth: 412, innerHeight: 915, addEventListener: (_: string, l: () => void) => pop.push(l), removeEventListener: () => {} })
  try {
    const stop = startCityRoute()
    showsCity()
    cs().clearFocus()
    at.pathname = '/cityscape'
    pop[0]()
    expect(cityViewUp()).toBe(false)
    // A run started anywhere else leaves the address alone; one started here makes it the app's own, so a reload resumes it.
    useTutorial.setState({ active: true })
    expect(history.replaceState).not.toHaveBeenCalled()
    useTutorial.setState({ active: false })
    at.pathname = '/City/'
    pop[0]()
    showsCity()
    useTutorial.setState({ active: true })
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/')
    useTutorial.setState({ active: false })
    stop()
  } finally { vi.unstubAllGlobals() }
})
