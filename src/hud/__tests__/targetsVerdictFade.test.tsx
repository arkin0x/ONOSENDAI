/**
 * targetsVerdictFade.test.tsx: a marker carrying a proven break's fade (lib/targets.ts `fade`) is drawn at that share
 * each frame, from the markers' own animation frame (hud/Targets.tsx). Harness from targetsBehind.test.tsx:
 *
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

import { Targets } from '../Targets'
import { VERDICT_FADE_MS, verdictFadeAt } from '../../lib/verdictFade'
import { targetScreens, viewLens, type CyberTarget, type TargetScreen } from '../../lib/targets'
import { mount, type Host, type Mounted } from '../../test/elementRoot'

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

function place(id: string, s: Partial<TargetScreen>): void {
  targetScreens[id] = { x: 0, y: 0, onScreen: false, behind: false, vx: 0, vy: 0, vz: -1, distance: 1000n, px: 0, ...s }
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
})

afterEach(async () => {
  await view?.unmount()
  view = null
  vi.restoreAllMocks()
})


describe('a marker fading with a proven break', () => {
  it("is drawn at the fade's share each frame, and whole once it is done or has none", async () => {
    const V = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => V + clock)
    view = await mount(<Targets targets={[{ ...T('fading:a'), presence: true, pubkey: 'a'.repeat(64), fade: { mode: 'out', at: V } }, { ...T('b'), presence: true, fade: { mode: 'in', at: V } }, T('earth')]} />)
    wireLayer(view)
    place('fading:a', { onScreen: true })
    place('b', { onScreen: true, x: 0.5 })
    place('earth', { onScreen: true, x: -0.5 })
    frame()
    expect(Number(markers.get('fading:a')!.style.opacity)).toBeCloseTo(verdictFadeAt('out', V, V + clock), 6)
    expect(Number(markers.get('b')!.style.opacity)).toBe(0)
    expect(markers.get('earth')!.style.opacity ?? '').toBe('')
    while (clock < VERDICT_FADE_MS * 1.5) frame()
    expect(Number(markers.get('fading:a')!.style.opacity)).toBe(0)
    expect(Number(markers.get('b')!.style.opacity)).toBeCloseTo(verdictFadeAt('in', V, V + clock), 6)
    expect(Number(markers.get('b')!.style.opacity)).toBeGreaterThan(0)
    while (clock < VERDICT_FADE_MS * 2 + 32) frame()
    expect(Number(markers.get('b')!.style.opacity)).toBe(1)
  })
})
