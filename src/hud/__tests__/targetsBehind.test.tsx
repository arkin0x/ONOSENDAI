/**
 * targetsBehind.test.tsx: the target markers as the HUD draws them for a
 * target behind you, and on the screen's edge (hud/Targets.tsx,
 * lib/behindMarker). Behind and level: the left or the right edge by its
 * side, held across straight behind. Behind is itself held across the
 * camera's side. Straight over the camera, it holds still on the top. Never
 * on the hotbar or the unfolded pad, stacked in order with the other markers
 * on the edge (chevrons included), its name on the screen near the right
 * side. A chevron for a target in front is placed exactly as v2 placed it:
 * no HUD moves it, the pad and the deploy bar (#903) included.
 * The HUD it keeps clear of is measured only while a marker is on the edge.
 * All of it from the markers' own animation frame: the component renders
 * once and every frame after writes the elements, never React.
 *
 * No DOM here: the markers' layer and its elements are stand-ins with the
 * few things the frame reads and writes (size, querySelector, style, dataset).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const profileReads = vi.hoisted(() => ({ n: 0 }))
const guardBoxes = vi.hoisted(() => ({ list: [] as Array<{ box: { left: number; top: number; right: number; bottom: number }; folds: boolean }> }))
const watches = vi.hoisted(() => ({ calls: [] as Array<[boolean, string | undefined]> }))

vi.mock('../../hooks/useProfile', () => ({ useProfile: () => { profileReads.n++; return null } }))
vi.mock('../ProfileBadge', () => ({ ProfilePic: () => null }))
vi.mock('../../store/useWorkshop', () => ({ useWorkshop: (sel: (s: { open: boolean }) => unknown) => sel({ open: false }) }))
vi.mock('../../hooks/useCover', () => ({
  readCovers: () => [],
  readGuards: () => guardBoxes.list,
  setCoverWatch: (on: boolean, who?: string) => { watches.calls.push([on, who]) },
}))

import { Targets, reachFor } from '../Targets'
import { targetScreens, viewLens, type CyberTarget, type TargetScreen } from '../../lib/targets'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { boxesOverlap, edgePlace, markerBox, type Reach } from '../../lib/markerClear'
import { BEHIND_BAND, SIDE_DEAD, mirrorReach } from '../../lib/behindMarker'

const W = 375
const H = 812
/** The hotbar across a phone's foot, the pad (unfolded, kept so while folded: hooks/useCover) over its right end. */
const HOTBAR = { left: 8, top: 700, right: 367, bottom: 744 }
const PAD = { left: 230, top: 520, right: 375, bottom: 700 }

interface Fake { style: Record<string, string>; dataset: Record<string, string>; textContent?: string }
interface FakeMarker extends Fake { isConnected: boolean; querySelector: (sel: string) => Fake | null }

let frames: Array<(t: number) => void> = []
let view: Mounted | null = null
let clock = 0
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

/** Runs the markers' next animation frame, 16 ms on. */
function frame(): void {
  clock += 16
  const next = frames
  frames = []
  for (const f of next) f(0)
}

/** A unit vector toward the target in the camera's frame, from rough parts. */
function dir(x: number, y: number, z: number): { vx: number; vy: number; vz: number } {
  const l = Math.hypot(x, y, z) || 1
  return { vx: x / l, vy: y / l, vz: z / l }
}

function place(id: string, s: Partial<TargetScreen>): void {
  targetScreens[id] = { x: 0, y: 0, onScreen: false, behind: false, vx: 0, vy: 0, vz: -1, distance: 1000n, px: 0, ...s }
}

/** Behind you along (x, y, z) in the camera's frame, z plus behind. */
function behind(id: string, x: number, y: number, z: number): void {
  place(id, { behind: z > 0, ...dir(x, y, z) })
}

function at(id: string): { x: number; y: number } {
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\)/.exec(markers.get(id)!.style.transform ?? '')
  expect(m, `${id} transform`).not.toBeNull()
  return { x: Number(m![1]), y: Number(m![2]) }
}

const REACH: Reach = reachFor(96, 20)
function boxOf(id: string): ReturnType<typeof markerBox> {
  const p = at(id)
  return markerBox(p.x, p.y, markers.get(id)!.dataset.flip === 'yes' ? mirrorReach(REACH) : REACH)
}

const T = (id: string): CyberTarget => ({ id, label: id.toUpperCase(), color: '#fff', at: { x: 0n, y: 0n, z: 0n } })

beforeEach(async () => {
  frames = []
  markers.clear()
  profileReads.n = 0
  watches.calls = []
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  guardBoxes.list = [{ box: HOTBAR, folds: false }, { box: PAD, folds: true }]
  // A phone's portrait lens (55 degrees up the screen).
  viewLens.y = 1 / Math.tan((27.5 * Math.PI) / 180)
  viewLens.x = viewLens.y / (W / H)
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void) => { frames.push(f); return frames.length }
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => { frames = [] }
  for (const k of Object.keys(targetScreens)) delete targetScreens[k]
  view = await mount(<Targets targets={[T('earth'), T('you')]} />)
  wireLayer(view)
})

afterEach(async () => {
  await view?.unmount()
  view = null
  vi.restoreAllMocks()
})

describe('a target behind you', () => {
  it('stands on the right edge when it is to the right, the left when to the left, pointing out', () => {
    behind('earth', 0.4, 0, 1)
    behind('you', -0.4, 0, 1)
    frame()
    const earth = markers.get('earth')!
    const you = markers.get('you')!
    expect(earth.dataset.mode).toBe('back')
    expect(earth.dataset.side).toBe('right')
    expect(you.dataset.side).toBe('left')
    expect(at('earth').x).toBeCloseTo(W - 26, 6)
    expect(at('you').x).toBeCloseTo(26, 6)
    expect(earth.querySelector('.target__arrow')!.style.transform).toBe('rotate(0rad)')
    expect(you.querySelector('.target__arrow')!.style.transform).toBe(`rotate(${Math.PI}rad)`)
    // On the right edge its name is left of the chevron, on the screen.
    expect(earth.dataset.flip).toBe('yes')
    expect(you.dataset.flip).toBe('no')
  })

  it('holds its side while the target wobbles across straight behind, and crosses once well past', () => {
    behind('earth', 0.5, 0, 1)
    frame()
    expect(markers.get('earth')!.dataset.side).toBe('right')
    for (const x of [-0.05, 0.03, -0.2, 0.1, -SIDE_DEAD * 0.9]) {
      place('earth', { behind: true, vx: x, vy: 0, vz: Math.sqrt(1 - x * x) })
      frame()
      expect(markers.get('earth')!.dataset.side, `x ${x}`).toBe('right')
    }
    const x = -SIDE_DEAD * 1.2
    place('earth', { behind: true, vx: x, vy: 0, vz: Math.sqrt(1 - x * x) })
    frame()
    expect(markers.get('earth')!.dataset.side).toBe('left')
  })

  it('counts as behind only once past the camera\'s side, and stays so until as far in front again', () => {
    const at = (vz: number): void => place('earth', { behind: vz >= 0, vx: Math.sqrt(1 - vz * vz), vy: 0, vz, x: 5, y: 0 })
    at(-0.3)
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('off')
    at(BEHIND_BAND / 2)
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('off')
    at(BEHIND_BAND * 1.5)
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('back')
    at(-BEHIND_BAND / 2)
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('back')
    at(-BEHIND_BAND * 1.5)
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('off')
  })

  it('holds still on the top for a target hovering straight over the camera', () => {
    let prev: { x: number; y: number } | null = null
    let mode: string | undefined
    for (let i = 0; i < 120; i++) {
      const x = Math.sin(i * 1.7) * 0.02, z = Math.cos(i * 2.3) * 0.02
      // The projection of a point that close to the eye: huge, its sign flipping with z (mirrored back by the projector).
      place('earth', { behind: z >= 0, ...dir(x, 1, z), x: x / Math.max(Math.abs(z), 1e-3), y: 1 / Math.max(Math.abs(z), 1e-3) })
      frame()
      const m = markers.get('earth')!
      if (mode) expect(m.dataset.mode, `frame ${i}`).toBe(mode)
      mode = m.dataset.mode
      const p = at('earth')
      expect(p.y, `frame ${i}`).toBeCloseTo(26, 6)
      if (prev) expect(Math.abs(p.x - prev.x), `frame ${i}`).toBeLessThan(40)
      prev = p
    }
  })

  it('stands on the top or the foot for a target mostly above or below, not a side', () => {
    behind('earth', 0.2, 3, 0.5)
    behind('you', -0.2, -3, 0.5)
    frame()
    expect(at('earth').y).toBeCloseTo(26, 6)
    expect(at('earth').x).toBeGreaterThan(26)
    expect(at('earth').x).toBeLessThan(W - 26)
    expect(at('you').y).toBeGreaterThan(H / 2)
  })

  it('never stands on the hotbar or the pad, whatever its height, on either side', () => {
    for (let y = -4; y <= 4; y += 0.1) {
      for (const x of [0.5, -0.5]) {
        behind('earth', x, y, 1)
        frame()
        const box = boxOf('earth')
        expect(boxesOverlap(box, HOTBAR), `y ${y} x ${x}`).toBe(false)
        expect(boxesOverlap(box, PAD), `y ${y} x ${x}`).toBe(false)
      }
    }
  })
})

describe('markers on the same edge', () => {
  it('stack in their order round the edge, and trade places as they pass', () => {
    // Both level-ish on the left; Earth a little higher than you.
    behind('earth', -0.5, 0.02, 1)
    behind('you', -0.5, 0, 1)
    frame()
    expect(boxesOverlap(boxOf('earth'), boxOf('you'))).toBe(false)
    // Up the left side is round the edge's end: the higher one is further round.
    expect(at('earth').y).toBeLessThan(at('you').y)
    behind('earth', -0.5, -0.02, 1)
    frame()
    expect(boxesOverlap(boxOf('earth'), boxOf('you'))).toBe(false)
    expect(at('earth').y).toBeGreaterThan(at('you').y)
  })

  it('keeps a marker behind you clear of a chevron on the same edge', () => {
    behind('earth', 0.5, 0, 1)
    // You, in front and off to the right at the same height: a chevron on the right edge.
    place('you', { behind: false, ...dir(1, 0, -0.2), x: 5, y: 0 })
    frame()
    expect(markers.get('you')!.dataset.mode).toBe('off')
    expect(markers.get('earth')!.dataset.mode).toBe('back')
    expect(boxesOverlap(boxOf('earth'), boxOf('you'))).toBe(false)
  })
})

describe('the pad, which folds with every tap on the scene', () => {
  // You, in front and off to the right, low: its chevron lands on the right edge in the pad's rows.
  const lowRight = (): void => place('you', { ...dir(1, -0.6, -0.2), x: 5, y: -2.8 })

  it('never moves a chevron: it does not dodge the pad, folded or not', () => {
    lowRight()
    frame()
    expect(markers.get('you')!.dataset.mode).toBe('off')
    const unfolded = at('you')
    expect(unfolded.y).toBeGreaterThan(PAD.top)
    expect(unfolded.y).toBeLessThan(PAD.bottom)
    // The pad as a guard or not at all: the chevron stands in the same place.
    guardBoxes.list = [{ box: HOTBAR, folds: false }]
    frame()
    expect(at('you')).toEqual(unfolded)
  })

  it('never moves a marker behind you either: it keeps clear of the unfolded pad, which stays while folded', () => {
    // Low and behind to the right: unmoved, it would stand in the pad's rows on the right edge.
    behind('earth', 0.5, -1.2, 1)
    frame()
    const before = at('earth')
    expect(boxesOverlap(boxOf('earth'), PAD)).toBe(false)
    // Folded: hooks/useCover still reports the unfolded box, so nothing changes.
    guardBoxes.list = [{ box: HOTBAR, folds: false }, { box: { ...PAD }, folds: true }]
    frame()
    expect(at('earth')).toEqual(before)
  })
})

describe('a target in front', () => {
  it('is never pinned: the ring on screen, the chevron off it, its name on the screen', () => {
    behind('earth', 0.5, 0, 1)
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('back')
    place('earth', { onScreen: true, x: 0.2, y: 0.1, ...dir(0.1, 0, -1) })
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('on')
    expect(markers.get('earth')!.dataset.side).toBe('')
    expect(markers.get('earth')!.dataset.flip).toBe('no')
    // Out of frame to the right: the chevron, its name left of it, on the screen (owner, 2026-12-27: a target is always
    // visible; release review of #1657: the name ran off the right side on a phone).
    place('earth', { x: 3, y: 0.1, ...dir(1, 0, -1) })
    frame()
    expect(markers.get('earth')!.dataset.mode).toBe('off')
    expect(markers.get('earth')!.dataset.side).toBe('')
    expect(markers.get('earth')!.dataset.flip).toBe('yes')
    // Out to the left: its name to its right, as always.
    place('earth', { x: -3, y: 0.1, ...dir(-1, 0, -1) })
    frame()
    expect(markers.get('earth')!.dataset.flip).toBe('no')
  })

  it('stands exactly where v2 put its chevron, whatever the chips, the chat or the hotbar do', () => {
    // Up and to the left: its chevron lands on the top edge, over where the chip stack stands.
    place('earth', { x: -0.6, y: 3, ...dir(-0.3, 1, -0.2) })
    // And one low on the left, beside where the open chat and the hotbar stand.
    place('you', { x: -4, y: -1.5, ...dir(-1, -0.4, -0.2) })
    guardBoxes.list = [{ box: HOTBAR, folds: false }, { box: PAD, folds: true }]
    frame()
    const earth = at('earth'), you = at('you')
    // v2's placement (lib/markerClear edgePlace, no covers here), exactly.
    const v2 = (x: number, y: number) => edgePlace(W, H, W / 2, H / 2, ((x + 1) / 2) * W, ((1 - y) / 2) * H, 26, [], REACH, { left: -10, top: -10, right: 10, bottom: 10 })
    expect(earth).toEqual({ x: v2(-0.6, 3).x, y: v2(-0.6, 3).y })
    expect(you).toEqual({ x: v2(-4, -1.5).x, y: v2(-4, -1.5).y })
    // A toast grows the chip stack down the left; the chat opens across the foot; the hotbar goes.
    guardBoxes.list = [
      { box: { left: 8, top: 12, right: 220, bottom: 420 }, folds: false },
      { box: { left: 0, top: 380, right: 375, bottom: 812 }, folds: false },
    ]
    frame()
    expect(at('earth')).toEqual(earth)
    expect(at('you')).toEqual(you)
  })
})

describe('the HUD the edge markers keep clear of', () => {
  const guardWatch = (): Array<boolean> => watches.calls.filter(([, who]) => who === 'guards').map(([on]) => on)

  it('is measured only while a marker stands on the edge, and a little after', () => {
    place('earth', { onScreen: true, x: 0, y: 0, ...dir(0, 0, -1) })
    place('you', { onScreen: true, x: 0.1, y: 0, ...dir(0, 0, -1) })
    frame()
    expect(guardWatch()).toEqual([])
    behind('earth', 0.5, 0, 1)
    frame()
    frame()
    expect(guardWatch()).toEqual([true])
    place('earth', { onScreen: true, x: 0, y: 0, ...dir(0, 0, -1) })
    for (let i = 0; i < 60; i++) frame()
    expect(guardWatch()).toEqual([true])
    for (let i = 0; i < 100; i++) frame()
    expect(guardWatch()).toEqual([true, false])
  })
})

describe('the frame loop', () => {
  it('moves the markers without rendering them again', () => {
    behind('earth', 0.5, 0, 1)
    place('you', { onScreen: true, x: 0, y: 0 })
    frame()
    const rendered = profileReads.n
    expect(rendered).toBeGreaterThan(0)
    for (let i = 0; i < 240; i++) {
      const a = (i * 7 % 360) * Math.PI / 180
      behind('earth', Math.sin(a), Math.sin(i / 9), -Math.cos(a))
      place('you', { behind: i % 2 === 0, ...dir(i % 2 ? 0.01 : -0.01, 0, 1) })
      frame()
    }
    expect(profileReads.n).toBe(rendered)
    expect(frames.length).toBe(1)
  })
})
