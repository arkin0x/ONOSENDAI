/**
 * shipThrottleMarkers.test.tsx: a target marker at the screen's left edge while you sit in a ship: the marker and its
 * name stand clear of the throttle and the refuel plate over it, on a 360 px wide phone too (hud/ShipThrottle.tsx,
 * hud/ShipRefuel.tsx, hooks/useCover). On foot, with no
 * throttle there, it stands on the edge as ever.
 *
 * No DOM here: the lever and the markers' layer are stand-ins with the boxes they have on such a phone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  g.innerWidth = 360
  g.innerHeight = 800
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  const m = new Map<string, string>()
  g.localStorage = { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) } }
})
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../ProfileBadge', () => ({ ProfilePic: () => null }))

import { Targets, reachFor } from '../Targets'
import { ShipThrottle, heightFor } from '../ShipThrottle'
import { ShipRefuel } from '../ShipRefuel'
import { remeasureCovers, setCoverWatch } from '../../hooks/useCover'
import { useShip } from '../../store/useShip'
import { useFuelPlate } from '../../store/shipFuel'
import { SAILFIN } from '../../lib/ships/shipDef'
import { targetScreens, viewLens, type CyberTarget } from '../../lib/targets'
import { mount, settled, type Mounted } from '../../test/elementRoot'
import { boxesOverlap, markerBox } from '../../lib/markerClear'
import { mirrorReach } from '../../lib/behindMarker'

const EARTH: CyberTarget = { id: 'earth', label: 'EARTH', color: '#fff', at: { x: 0n, y: 0n, z: 0n } }
let frames: Array<() => void> = []
const open: Mounted[] = []

interface Part { style: Record<string, string>; dataset: Record<string, string>; isConnected: boolean; querySelector: () => Part }
const part = (): Part => { const p: Part = { style: {}, dataset: {}, isConnected: true, querySelector: () => part() }; return p }

const rect = (left: number, top: number, right: number, bottom: number): object => ({ left, top, right, bottom, width: right - left, height: bottom - top })

/** Where EARTH's marker, its name with it, the throttle and the refuel plate stand on a `w` by `h` phone, with EARTH `s` on the screen. */
async function stand(w: number, h: number, seated: boolean, s: object): Promise<{ marker: ReturnType<typeof markerBox>; lever: ReturnType<typeof markerBox>; plate: ReturnType<typeof markerBox>; mode: string }> {
  // The lever stands at the walk pad's place, 8 px in, over the hotbar.
  const lever = { left: 8, top: h - 104 - heightFor(SAILFIN.steps.length), right: 130, bottom: h - 104 }
  const plate = { left: 22, top: lever.top - 52, right: 116, bottom: lever.top - 8 }
  useShip.setState({ seated: seated ? SAILFIN : null })
  useFuelPlate.setState({ on: seated, cores: 3, ready: true })
  const throttle = await mount(<><ShipThrottle finger terrain /><ShipRefuel /></>)
  open.push(throttle)
  for (const e of throttle.all()) {
    const b = /^ship-throttle /.test(String(e.props.className)) ? lever : /^ship-refuel /.test(String(e.props.className)) ? plate : null
    if (b) Object.assign(e, { getBoundingClientRect: () => rect(b.left, b.top, b.right, b.bottom) })
  }
  const view = await mount(<Targets targets={[EARTH]} />)
  open.push(view)
  const el = part()
  Object.assign(view.all().find((e) => e.props.className === 'targets')!, { clientWidth: w, clientHeight: h, getBoundingClientRect: () => rect(0, 0, w, h), querySelector: () => el })
  viewLens.y = 1 / Math.tan((27.5 * Math.PI) / 180)
  viewLens.x = viewLens.y / (w / h)
  targetScreens.earth = { x: 0, y: 0, onScreen: false, behind: false, vx: 0, vy: 0, vz: -1, distance: 1000n, px: 0, ...s }
  remeasureCovers()
  for (let i = 0; i < 2; i++) { const now = frames; frames = []; for (const f of now) f() }
  const [, x, y] = /translate\(([-\d.e]+)px, ([-\d.e]+)px\)/.exec(el.style.transform)!
  const reach = reachFor(96, 20)
  return { marker: markerBox(+x, +y, el.dataset.flip === 'yes' ? mirrorReach(reach) : reach), lever, plate, mode: el.dataset.mode }
}

beforeEach(() => {
  frames = []
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: () => void) => { frames.push(f); return frames.length }
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => { frames = [] }
})
afterEach(async () => {
  while (open.length) await open.pop()!.unmount()
  for (const w of ['targets', 'guards']) setCoverWatch(false, w)
  useShip.setState({ seated: null })
  useFuelPlate.setState({ on: false })
  delete targetScreens.earth
  await settled()
})

/** Out of sight to the left and low, and behind you to the left. */
const LOW_LEFT = { x: -5, y: -2.6, vx: -0.8, vy: -0.3, vz: -0.2 }
const BEHIND_LEFT = { behind: true, vx: -0.6, vy: -0.45, vz: 0.6 }

describe.each([[360, 800], [412, 915]])('a marker at the left edge on a %i by %i phone', (w, h) => {
  it.each([['ahead', LOW_LEFT, 'off'], ['behind', BEHIND_LEFT, 'back']] as const)('stands clear of the throttle and the refuel plate, its name too, inside the screen: a target %s', async (_, s, mode) => {
    const on = await stand(w, h, true, s)
    expect(on.mode).toBe(mode)
    expect(boxesOverlap(on.marker, on.lever)).toBe(false)
    expect(boxesOverlap(on.marker, on.plate)).toBe(false)
    expect(on.marker.left).toBeGreaterThanOrEqual(0)
    expect(on.marker.right).toBeLessThanOrEqual(w)
  })
  it('stands on the edge as ever on foot, where the throttle would be', async () => {
    const foot = await stand(w, h, false, LOW_LEFT)
    expect(foot.marker.left).toBeCloseTo(16, 6)
    expect(boxesOverlap(foot.marker, foot.lever)).toBe(true)
  })
})
