/**
 * targetsBehind.test.tsx: the target markers, as the HUD draws them, for a
 * target behind you (hud/Targets.tsx, lib/behindMarker). Pinned to the edge
 * by the sign of the yaw, holding its side across straight behind, never on
 * the hotbar, and the plain ring or chevron again once the target is in
 * front. All of it from the markers' own animation frame: the component
 * renders once and every frame after writes the elements, never React.
 *
 * No DOM here: the markers' layer and its elements are stand-ins with the
 * few things the frame reads and writes (size, querySelector, style, dataset).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const profileReads = vi.hoisted(() => ({ n: 0 }))
const guardBoxes = vi.hoisted(() => ({ list: [] as Array<{ left: number; top: number; right: number; bottom: number }> }))

vi.mock('../../hooks/useProfile', () => ({ useProfile: () => { profileReads.n++; return null } }))
vi.mock('../ProfileBadge', () => ({ ProfilePic: () => null }))
vi.mock('../../store/useWorkshop', () => ({ useWorkshop: (sel: (s: { open: boolean }) => unknown) => sel({ open: false }) }))
vi.mock('../../hooks/useCover', () => ({
  readCovers: () => [],
  readGuards: () => guardBoxes.list,
  setCoverWatch: () => {},
}))

import { Targets, mirrorReach, reachFor } from '../Targets'
import { targetScreens, type CyberTarget, type TargetScreen } from '../../lib/targets'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { boxesOverlap, markerBox } from '../../lib/markerClear'
import { BEHIND_FLIP } from '../../lib/behindMarker'

const W = 375
const H = 812
const DEG = Math.PI / 180
/** The hotbar across a phone's foot, the pad over its left end. */
const HOTBAR = { left: 8, top: 700, right: 367, bottom: 744 }
const PAD = { left: 0, top: 540, right: 170, bottom: 700 }

interface Fake { style: Record<string, string>; dataset: Record<string, string>; textContent?: string }
interface FakeMarker extends Fake { isConnected: boolean; querySelector: (sel: string) => Fake | null }

let frames: Array<(t: number) => void> = []
let view: Mounted | null = null
const markers = new Map<string, FakeMarker>()

function fakeMarker(): FakeMarker {
  const parts = new Map<string, Fake>()
  return {
    style: {}, dataset: {}, isConnected: true,
    querySelector: (sel) => {
      if (!parts.has(sel)) parts.set(sel, { style: {}, dataset: {} })
      return parts.get(sel)!
    },
  }
}

/** The markers' layer as the frame reads it, put onto the host record the ref holds. */
function wireLayer(m: Mounted): void {
  const layer = m.all().find((h: Host) => h.props.className === 'targets')
  expect(layer).toBeDefined()
  Object.assign(layer!, {
    clientWidth: W,
    clientHeight: H,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H }),
    querySelector: (sel: string) => {
      const id = /data-target="([^"]+)"/.exec(sel)?.[1]
      if (!id) return null
      if (!markers.has(id)) markers.set(id, fakeMarker())
      return markers.get(id)!
    },
  })
}

/** Runs the markers' next animation frame. */
function frame(): void {
  const next = frames
  frames = []
  for (const f of next) f(0)
}

function place(id: string, s: Partial<TargetScreen>): void {
  targetScreens[id] = { x: 0, y: 0, onScreen: false, behind: false, yaw: 0, rise: 0, distance: 1000n, px: 0, ...s }
}

function at(id: string): { x: number; y: number } {
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\)/.exec(markers.get(id)!.style.transform ?? '')
  expect(m, `${id} transform`).not.toBeNull()
  return { x: Number(m![1]), y: Number(m![2]) }
}

const T = (id: string): CyberTarget => ({ id, label: id.toUpperCase(), color: '#fff', at: { x: 0n, y: 0n, z: 0n } })

beforeEach(async () => {
  frames = []
  markers.clear()
  profileReads.n = 0
  guardBoxes.list = [HOTBAR, PAD]
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void) => { frames.push(f); return frames.length }
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => { frames = [] }
  for (const k of Object.keys(targetScreens)) delete targetScreens[k]
  view = await mount(<Targets targets={[T('earth'), T('you')]} />)
  wireLayer(view)
})

afterEach(async () => {
  await view?.unmount()
  view = null
})

describe('a target behind you', () => {
  it('is pinned to the right edge when the yaw is plus, the left when minus, pointing out', () => {
    place('earth', { behind: true, yaw: 150 * DEG })
    place('you', { behind: true, yaw: -150 * DEG })
    frame()
    const earth = markers.get('earth')!
    const you = markers.get('you')!
    expect(earth.dataset.mode).toBe('back')
    expect(earth.dataset.side).toBe('right')
    expect(you.dataset.mode).toBe('back')
    expect(you.dataset.side).toBe('left')
    expect(at('earth').x).toBeGreaterThan(W - 40)
    expect(at('you').x).toBeLessThan(40)
    expect(earth.querySelector('.target__arrow')!.style.transform).toBe('rotate(0rad)')
    expect(you.querySelector('.target__arrow')!.style.transform).toBe(`rotate(${Math.PI}rad)`)
  })

  it('holds its side while the target wobbles across straight behind, and crosses once it is well past', () => {
    place('earth', { behind: true, yaw: 170 * DEG })
    frame()
    expect(markers.get('earth')!.dataset.side).toBe('right')
    for (const yaw of [-179, 179, -177, 178, -(180 - (BEHIND_FLIP / DEG) * 0.9)]) {
      place('earth', { behind: true, yaw: yaw * DEG })
      frame()
      expect(markers.get('earth')!.dataset.side, `yaw ${yaw}`).toBe('right')
    }
    place('earth', { behind: true, yaw: -(180 - (BEHIND_FLIP / DEG) * 1.2) * DEG })
    frame()
    expect(markers.get('earth')!.dataset.side).toBe('left')
  })

  it('never stands on the hotbar or the pad, whatever its height', () => {
    const reach = reachFor(96, 20)
    for (let rise = -5; rise <= 5; rise += 0.1) {
      for (const yaw of [120 * DEG, -120 * DEG]) {
        place('earth', { behind: true, yaw, rise })
        frame()
        const side = markers.get('earth')!.dataset.side
        const p = at('earth')
        const box = markerBox(p.x, p.y, side === 'right' ? mirrorReach(reach) : reach)
        expect(boxesOverlap(box, HOTBAR), `rise ${rise} ${side}`).toBe(false)
        expect(boxesOverlap(box, PAD), `rise ${rise} ${side}`).toBe(false)
      }
    }
  })

  it('stands clear of another marker pinned to the same edge', () => {
    place('earth', { behind: true, yaw: 175 * DEG, rise: 0 })
    place('you', { behind: true, yaw: 176 * DEG, rise: 0 })
    frame()
    const reach = mirrorReach(reachFor(96, 20))
    const a = at('earth')
    const b = at('you')
    expect(boxesOverlap(markerBox(a.x, a.y, reach), markerBox(b.x, b.y, reach))).toBe(false)
  })
})

describe('a target in front', () => {
  it('is never pinned: the ring on screen, the chevron off it', () => {
    place('earth', { behind: true, yaw: 150 * DEG })
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('back')
    // Round in front and on screen: the ring, no side.
    place('earth', { onScreen: true, behind: false, x: 0.2, y: 0.1, yaw: 10 * DEG })
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('on')
    expect(markers.get('earth')!.dataset.side).toBe('')
    // In front but out of frame: the chevron along its bearing.
    place('earth', { onScreen: false, behind: false, x: 3, y: 0.1, yaw: 70 * DEG })
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('off')
    expect(markers.get('earth')!.dataset.side).toBe('')
  })

  it('starts afresh behind: a side held before it came round in front is forgotten', () => {
    place('earth', { behind: true, yaw: 170 * DEG })
    frame()
    place('earth', { onScreen: true, x: 0, y: 0, yaw: 0 })
    frame()
    // Now behind just left of straight behind: the sign decides, not the old right.
    place('earth', { behind: true, yaw: -179 * DEG })
    frame()
    expect(markers.get('earth')!.dataset.side).toBe('left')
  })
})

describe('the frame loop', () => {
  it('moves the markers without rendering them again', () => {
    place('earth', { behind: true, yaw: 150 * DEG })
    place('you', { onScreen: true, x: 0, y: 0 })
    frame()
    const rendered = profileReads.n
    expect(rendered).toBeGreaterThan(0)
    for (let i = 0; i < 240; i++) {
      const yaw = (i * 7 % 360 - 180) * DEG
      place('earth', { behind: Math.abs(yaw) > Math.PI / 2, onScreen: Math.abs(yaw) < 20 * DEG, x: yaw, y: 0, yaw, rise: Math.sin(i / 9) })
      place('you', { behind: i % 2 === 0, yaw: i % 2 ? 179 * DEG : -179 * DEG })
      frame()
    }
    expect(profileReads.n).toBe(rendered)
    expect(frames.length).toBe(1)
  })
})
