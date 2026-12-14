/**
 * tvTrailPinned.test.tsx: Cyberspace TV draws the tape's trails whatever the
 * viewer's Chain trail switch says (owner's ruling, 2026-11-30), on the site
 * and on the stream; outside TV, your own chain's trail still follows it.
 *
 * Mounted for real (elementRoot.ts). TvLayer's own pieces other than the
 * trail are stubs, so what is counted is the trail TvLayer asks for.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@react-three/fiber', async (real) => ({
  ...(await real<object>()),
  useFrame: () => undefined,
  useThree: (pick: (s: unknown) => unknown) => pick({ gl: {}, size: { width: 1280, height: 720 }, controls: null, invalidate: () => undefined }),
}))
vi.mock('../TvTrail', async () => {
  const { createElement } = await import('react')
  return { TvTrail: (props: object) => createElement('tvtrail', props) }
})
vi.mock('../OtherAvatar', () => ({ OtherAvatar: () => null }))
vi.mock('../SpawnMarker', () => ({ SpawnMarker: () => null }))
vi.mock('../TvBoxes', () => ({ TvBoxes: () => null }))
vi.mock('../TvJump', () => ({ TvJump: () => null }))
vi.mock('../TvFinds', () => ({ TvFinds: () => null }))
vi.mock('../TvTerrain', () => ({ TvTerrain: () => null }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { createElement } from 'react'
import { mount, settled, type Mounted } from '../../test/elementRoot'
import type { Position, ViewAxes } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { useTv } from '../../store/useTv'
import { setBroadcastForTest } from '../../lib/tv/broadcast'
import { TvLayer } from '../TvLayer'
import { PathTrail } from '../PathTrail'
import { chainTrail, chainTrailRecent } from '../../store/trailSwitch'

/** The trail switches as Settings sets them: the whole trail, or none at all (store/trailSwitch.ts). */
function setShowTrail(on: boolean): void {
  chainTrail.set(on)
  chainTrailRecent.set(on)
}

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const BASE = 1n << 84n
const at = (x: bigint, z: bigint): Position => ({ x: BASE + x, y: BASE, z: BASE + z })
const PK = 'b'.repeat(64)

let m: Mounted | null = null
afterEach(async () => {
  await m?.unmount()
  m = null
  setBroadcastForTest(null)
  useTv.setState({ avatars: {}, shot: null, tapeTime: null })
  setShowTrail(true)
})

/** One avatar on tape, right by the anchor, that has been shown going three places. */
function tapeWithATrail(): void {
  const path = [at(0n, 0n), at(3n, 0n), at(3n, 3n)]
  useCyberspace.setState({ anchor: at(3n, 3n), anchorPlane: 0, scaleExp: 0 })
  useTv.setState({
    shot: null,
    tapeTime: null,
    avatars: { [PK]: { position: path[2], plane: 0, at: 1_800_000_000, path } as never },
  })
}

const trails = (mm: Mounted): number => mm.all().filter((h) => h.type === 'tvtrail').length
const lines = (mm: Mounted): number => mm.all().filter((h) => h.type === 'lineSegments').length

describe('Cyberspace TV and the Chain trail switch', () => {
  it('draws the tape\'s trails with the switch off, on the site', async () => {
    setShowTrail(false)
    tapeWithATrail()
    m = await mount(createElement(TvLayer, { axes: AXES }))
    await settled()
    expect(trails(m)).toBe(1)
  })

  it('and on the stream', async () => {
    setBroadcastForTest(true)
    setShowTrail(false)
    tapeWithATrail()
    m = await mount(createElement(TvLayer, { axes: AXES }))
    await settled()
    expect(trails(m)).toBe(1)
  })

  it('draws them with the switch on too', async () => {
    setShowTrail(true)
    tapeWithATrail()
    m = await mount(createElement(TvLayer, { axes: AXES }))
    await settled()
    expect(trails(m)).toBe(1)
  })
})

describe('outside TV, your own trail', () => {
  /** A chain of three places of yours, the head where the anchor is. */
  function ownChain(): void {
    const history = [at(0n, 0n), at(3n, 0n), at(3n, 3n)]
    useCyberspace.setState({ positionHistory: history, position: history[2], anchor: history[2], anchorPlane: 0, scaleExp: 0, focus: null, spectate: null })
  }

  it('is drawn with the switch on', async () => {
    setShowTrail(true)
    ownChain()
    m = await mount(createElement(PathTrail, { axes: AXES, scaleExp: 0 }))
    await settled()
    expect(lines(m)).toBeGreaterThan(0)
  })

  it('is not drawn with the switch off', async () => {
    setShowTrail(false)
    ownChain()
    m = await mount(createElement(PathTrail, { axes: AXES, scaleExp: 0 }))
    await settled()
    expect(lines(m)).toBe(0)
  })
})
