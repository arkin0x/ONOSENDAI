/**
 * brawlerSlice2.test.tsx - the Brawler, slice 2 (owner, 2026-12-29: "the build pad and the tractor beam";
 * onosendai/ships/SHIP-CAPABILITIES.md): UTILITY splits into GATHER and ULTRASURVEY as WEAPON does; GATHER's cone picks
 * only drops in its forward 30 degrees and 24 gibsons; ULTRASURVEY's 27 chunks queue nearest first, skipping surveyed
 * ones, held back while the walk is too far ahead of the chain; THE WAY OUT; the WORK PAD's toggle, floor and wall.
 * Nothing here sends anything.
 */

const win = Object.assign(new EventTarget(), { setInterval, clearInterval, setTimeout, clearTimeout })
;(globalThis as { window?: unknown }).window = (globalThis as { window?: unknown }).window ?? win
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import '../../../../test/materialsOn'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
const ahead = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../../store/walkAhead', async (orig) => ({ ...(await orig<object>()), eventsAhead: () => ahead.n }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../../../test/elementRoot'
import { SeatWeaponTools } from '../../../../terrain/TerrainView'
import { BRAWLER, SAILFIN } from '../../shipDef'
import { beamPulls, cosHalfOf, gatherBeam, inGatherCone } from '../../gatherBeam'
import { chargeShare, escapeThrough, freeAt, sealedIn, ultraOffsets, ultraTargets } from '../../ultrasurvey'
import { PAD_RAISE, PAD_WALL_HEIGHT, padBox, padShard, padWallItems, shipLanded } from '../../workPad'
import { FOLD_MS, UTILITY_MENU, splitWay, tapFolds } from '../../splitMenu'
import { FLUID_PAUSE_AT } from '../../../fluidWalk'
import { allStop, bandFrame, holdBurn, shipKeysReleased, throttleUp, throttleUpLet, useShip } from '../../../../store/useShip'
import { shipDrive } from '../../drive'
import { escapeSeatMenu, useWeaponMenu, resetSeatWeaponForTest } from '../../../../store/useSeatWeapon'
import { stowWorkPad, beamTick, foldUtilityOnTap, holdGather, holdUltra, releaseGather, releaseUltra, resetSeatUtilityForTest, toggleUtilityMenu, toggleWorkPad, useGather, useUltra, useUtilityMenu, useWorkPad } from '../../../../store/useSeatUtility'
import { terrainCursor } from '../../../terrain/terrainCursor'

const seat = (on: boolean): void => { useShip.setState({ seated: on ? BRAWLER : null }) }

afterEach(() => {
  seat(false)
  resetSeatUtilityForTest()
  resetSeatWeaponForTest()
  ahead.n = 0
  vi.useRealTimers()
})

describe('the Brawler\'s kind: UTILITY, GATHER, ULTRASURVEY and the WORK PAD are its fields', () => {
  it('has them; the Sailfin has none', () => {
    expect(BRAWLER.utility).toEqual(['gather', 'ultrasurvey', 'workpad', 'report'])
    expect(BRAWLER.gather).toEqual({ deg: 30, reach: 24 })
    expect(BRAWLER.ultrasurvey).toEqual({ holdMs: 10_000, side: 3, reportKey: 'KeyH' })
    expect(BRAWLER.pad).toEqual({ side: 16, hull: 3.75, holdMs: 2000 })
    expect(SAILFIN.utility).toBeUndefined()
    expect(SAILFIN.pad).toBeUndefined()
  })
})

describe('GATHER\'s cone', () => {
  const look = [0, 0, 1]
  const cos = cosHalfOf(30)
  it('takes what is ahead within 15 degrees of the aim and 24 gibsons, nothing behind, aside or past its reach', () => {
    expect(inGatherCone(0, 0, 10, look, cos, 24)).toBe(true)
    expect(inGatherCone(0, 0, 24, look, cos, 24)).toBe(true)
    expect(inGatherCone(0, 0, 24.5, look, cos, 24)).toBe(false)
    // 14 degrees off the aim: in; 16: out.
    const at = (deg: number, d: number): [number, number, number] => [Math.sin((deg * Math.PI) / 180) * d, 0, Math.cos((deg * Math.PI) / 180) * d]
    expect(inGatherCone(...at(14, 20), look, cos, 24)).toBe(true)
    expect(inGatherCone(...at(16, 20), look, cos, 24)).toBe(false)
    expect(inGatherCone(0, 0, -5, look, cos, 24)).toBe(false)
    expect(inGatherCone(5, 0, 0, look, cos, 24)).toBe(false)
  })

  it('pulls only while held from a seat with GATHER and the walk is not too far ahead of the chain', () => {
    terrainCursor.eye = [10, 5, 10]; terrainCursor.look = [0, 0, 1]
    // A drop's middle is at half gibsons: 12 ahead of the eye.
    expect(beamPulls(10.5, 5.5, 22.5)).toBe(false)
    seat(true)
    holdGather()
    expect(useGather.getState().held).toBe(true)
    expect(beamPulls(10.5, 5.5, 22.5)).toBe(true)
    expect(beamPulls(10.5, 5.5, 40.5)).toBe(false)
    expect(beamPulls(10.5, 5.5, 2.5)).toBe(false)
    ahead.n = FLUID_PAUSE_AT
    beamTick()
    expect(gatherBeam.pulling).toBe(false)
    expect(beamPulls(10.5, 5.5, 22.5)).toBe(false)
    ahead.n = 0
    beamTick()
    expect(beamPulls(10.5, 5.5, 22.5)).toBe(true)
    releaseGather()
    expect(beamPulls(10.5, 5.5, 22.5)).toBe(false)
  })

  it('never from a seat without GATHER', () => {
    useShip.setState({ seated: SAILFIN })
    holdGather()
    expect(useGather.getState().held).toBe(false)
  })
})

describe('ULTRASURVEY', () => {
  it('names the 27 chunks round the ship, its own first, then the faces, edges and corners', () => {
    const o = ultraOffsets(3)
    expect(o).toHaveLength(27)
    expect(o[0]).toEqual([0, 0, 0])
    const far = (v: number[]): number => Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])
    expect(o.slice(1, 7).every((v) => far(v) === 1)).toBe(true)
    expect(o.slice(7, 19).every((v) => far(v) === 2)).toBe(true)
    expect(o.slice(19).every((v) => far(v) === 3)).toBe(true)
  })

  it('queues only the chunks SURVEY would take: surveyed and unloaded ones are skipped, each once', () => {
    const keyAt = (x: number, y: number, z: number): string | null => (y < -20 ? null : `${Math.floor(x / 32)},${Math.floor(y / 32)},${Math.floor(z / 32)}`)
    const surveyed = new Set(['0,0,0', '1,0,0'])
    const got = ultraTargets([5, 5, 5], keyAt, (k) => !surveyed.has(k))
    expect(got).not.toContain('0,0,0')
    expect(got).not.toContain('1,0,0')
    expect(new Set(got).size).toBe(got.length)
    // The nine chunks under are not loaded: 27 less those nine and the two surveyed.
    expect(got.length).toBe(16)
  })

  it('charges over its hold: let go early, nothing; held its 10 s, it fires once', async () => {
    vi.useFakeTimers()
    seat(true)
    holdUltra(0)
    expect(useUltra.getState().since).toBe(0)
    vi.advanceTimersByTime(9_000)
    releaseUltra()
    expect(useUltra.getState().since).toBeNull()
    vi.advanceTimersByTime(5_000)
    expect(useUltra.getState().left).toBe(0)
    holdUltra(0)
    vi.advanceTimersByTime(10_000)
    // Charged: the hold is over (no field on screen here, so nothing is queued).
    expect(useUltra.getState().since).toBeNull()
    expect(chargeShare(5_000, 10_000)).toBe(0.5)
    expect(chargeShare(20_000, 10_000)).toBe(1)
  })
})

describe('THE WAY OUT', () => {
  const blocks = (cells: string[]): ((x: number, y: number, z: number) => boolean) => { const s = new Set(cells); return (x, y, z) => s.has(`${x},${y},${z}`) }
  const shell = ['1,0,0', '-1,0,0', '0,1,0', '0,-1,0', '0,0,1', '0,0,-1']
  it('sealed in where the gatling can dig: no, dig out', () => {
    const solid = blocks(shell)
    expect(sealedIn([0, 0, 0], solid)).toBe(true)
    expect(escapeThrough(false, [0, 0, 0], solid, () => true)).toBe(false)
  })
  it('sealed in with no side it can loosen: flies through, until free in an open gibson with an open side', () => {
    const solid = blocks(shell)
    expect(escapeThrough(false, [0, 0, 0], solid, () => false)).toBe(true)
    // Through the wall: inside a block, still on.
    expect(escapeThrough(true, [1, 0, 0], solid, () => false)).toBe(true)
    // Out the other side: free, off.
    expect(freeAt([2, 0, 0], solid)).toBe(true)
    expect(escapeThrough(true, [2, 0, 0], solid, () => false)).toBe(false)
  })
  it('an open side: never on', () => {
    const solid = blocks(shell.slice(1))
    expect(escapeThrough(false, [0, 0, 0], solid, () => false)).toBe(false)
  })
  // Review of 2026-12-29, note 1: a survey that fills the walker's own cell, whatever the gatling could dig round it.
  it('your own cell filled (a survey landing on you): on at once, diggable sides or not, until you are free', () => {
    for (const dig of [true, false]) {
      // Sealed in and filled, and filled with open sides round it.
      for (const solid of [blocks(['0,0,0', ...shell]), blocks(['0,0,0'])]) {
        expect(escapeThrough(false, [0, 0, 0], solid, () => dig)).toBe(true)
        // Still in the block: on.
        expect(escapeThrough(true, [0, 0, 0], solid, () => dig)).toBe(true)
      }
      // Out into an open gibson with an open side: off.
      const solid = blocks(['0,0,0', ...shell])
      expect(escapeThrough(true, [2, 0, 0], solid, () => dig)).toBe(false)
    }
  })
})

describe('the WORK PAD', () => {
  const down = { axis: 'y' as const, dir: -1 as const }
  it('is the 16 x 16 layer under the ship, square to down', () => {
    const p = padBox([10, 20, 30], down, 16)
    expect(p.lo).toEqual([2, 19, 22])
    expect(p.hi).toEqual([17, 19, 37])
    const side = padBox([0, 0, 0], { axis: 'x', dir: 1 }, 16)
    expect(side.lo[0]).toBe(1)
    expect(side.hi[1] - side.lo[1]).toBe(15)
  })
  it('is landed only when still with a solid gibson under the ship', () => {
    const under = (x: number, y: number, z: number): boolean => x === 0 && y === -1 && z === 0
    expect(shipLanded([0, 0, 0], down, 0, under)).toBe(true)
    expect(shipLanded([0, 0, 0], down, 3, under)).toBe(false)
    expect(shipLanded([0, 1, 0], down, 0, under)).toBe(false)
  })
  it('is WALK\'s walls cut at the aligned 32-cubes it reaches, each placed at its cube\'s corner, mine', () => {
    const p = padBox([10, 20, 30], down, 16)
    const items = padWallItems(p, { x: 100n, y: 200n, z: 300n }, 0)
    // The floor's gibsons: x 102..117, y 219, z 322..337. Across x = 96/128 no border; across z = 320/352 none; so one.
    expect(items).toHaveLength(1)
    const w = items[0]
    expect(w.mine).toBe(true)
    expect(w.height).toBe(PAD_WALL_HEIGHT)
    expect(w.at).toEqual({ x: 96n, y: 192n, z: 320n })
    expect(w.shard.faces).toHaveLength(12)
    expect(w.shard.extra).toEqual({ constrain: 'all' })
    // Its top a hair over the floor layer's face, where the glass is drawn: the feet stand on the glass.
    // (Model gibsons are cell-centred, a vertex's fine part in 120ths.)
    const tops = w.shard.vertices.map((v) => v.p[1] + (v.t?.[1] ?? 0) / 120)
    expect(Math.max(...tops)).toBeCloseTo(219 - 192 + 0.5 + PAD_RAISE, 6)
    const top = padShard([0, 0, 0], [16, 1, 16]).vertices.filter((v) => v.p[1] === 0 && v.t?.[1] === 60)
    expect(top.length).toBeGreaterThan(0)
  })
  it('a pad across a border is a wall each side, every one inside its own region, no faces at the seam', () => {
    const p = padBox([10, 20, 30], down, 16)
    // Origin 120: x 122..137 crosses 128; z 322..337 does not.
    const items = padWallItems(p, { x: 120n, y: 200n, z: 300n }, 0)
    expect(items).toHaveLength(2)
    for (const w of items) {
      expect(w.at.x % 32n).toBe(0n)
      expect(w.at.y % 32n).toBe(0n)
      expect(w.at.z % 32n).toBe(0n)
      // Every vertex inside the cube (cells span half a gibson either side of theirs).
      for (const v of w.shard.vertices) for (const k of [0, 1, 2]) {
        const c = v.p[k] + (v.t?.[k] ?? 0) / 120
        expect(c).toBeGreaterThanOrEqual(-0.5)
        expect(c).toBeLessThanOrEqual(31.5 + PAD_RAISE)
      }
      // Five faces each: the seam's side left out.
      expect(w.shard.faces).toHaveLength(10)
    }
  })
  it('its toggle does nothing out of a field, and stows a pad set down', () => {
    seat(true)
    expect(toggleWorkPad()).toBe(false)
    expect(useWorkPad.getState().placed).toBeNull()
    useWorkPad.setState({ placed: { kind: BRAWLER.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down, fwd: [0, 0, -1], side: 16 } })
    expect(toggleWorkPad()).toBe(true)
    expect(useWorkPad.getState().placed).toBeNull()
  })
})

describe('UTILITY is a menu as HARDPOINT is: BACK in place, its holds out round it', () => {
  const byClass = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))
  const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {}, setPointerCapture() {} } }) }
  const utilityBtn = (m: Mounted): Host => byClass(m, 'terrain-act--utility')!
  const hardpointBtn = (m: Mounted): Host => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('terrain-act--weapon') && !String(h.props.className).includes('terrain-act--utility'))!
  const icons = (m: Mounted): string[] => m.all().map((h) => h.props['data-icon']).filter((i): i is string => typeof i === 'string')

  it('its ways are data: GATHER left, ULTRASURVEY up into HARDPOINT\'s slot, the WORK PAD up and to the left', () => {
    expect(splitWay(UTILITY_MENU, 'gather')).toBe('left')
    expect(splitWay(UTILITY_MENU, 'ultrasurvey')).toBe('up')
    expect(splitWay(UTILITY_MENU, 'workpad')).toBe('up-left')
  })

  it('a tap turns UTILITY into BACK and its holds come out; HARDPOINT hides; a tap elsewhere folds them, never on one or while one is held', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons }))
    try {
      const all = (): string => m.all().map((h) => textOf(h)).join(' ')
      expect(all()).toContain('UTILITY')
      expect(all()).not.toContain('GATHER')
      // No standalone WORK PAD any more: it is one of UTILITY's holds.
      expect(all()).not.toContain('WORK PAD')
      // No plain SURVEY: the Brawler's only survey is ULTRASURVEY, and only once UTILITY is open.
      expect(all()).not.toContain('SURVEY')
      tap(utilityBtn(m))
      await settled()
      expect(useUtilityMenu.getState().open).toBe(true)
      // BACK in UTILITY's place, HARDPOINT hidden (ULTRASURVEY stands in its slot).
      expect(textOf(utilityBtn(m))).toContain('BACK')
      expect(utilityBtn(m).props['aria-label']).toBe('Back')
      expect(String(hardpointBtn(m).props.className)).toContain('is-split')
      expect(hardpointBtn(m).props['aria-hidden']).toBe(true)
      expect(icons(m)).toContain('back')
      expect(all()).toContain('GATHER')
      expect(all()).toContain('ULTRASURVEY')
      expect(all()).toContain('WORK PAD')
      expect(String(byClass(m, 'terrain-act--gather')!.props.className)).toContain('terrain-act--split-left')
      expect(String(byClass(m, 'terrain-act--ultra')!.props.className)).toContain('terrain-act--split-up')
      expect(String(byClass(m, 'terrain-act--pad')!.props.className)).toContain('terrain-act--split-up-left')
      expect(tapFolds({ closest: (sel: string) => (sel === '.terrain-act--split' ? {} : null) } as unknown as EventTarget, false)).toBe(false)
      foldUtilityOnTap({ closest: (sel: string) => (sel === '.terrain-act--split' ? {} : null) } as unknown as EventTarget)
      expect(useUtilityMenu.getState().open).toBe(true)
      holdGather()
      window.dispatchEvent(new Event('pointerdown'))
      expect(useUtilityMenu.getState().open).toBe(true)
      releaseGather()
      window.dispatchEvent(new Event('pointerdown'))
      await settled()
      expect(useUtilityMenu.getState().open).toBe(false)
      // Folding back in (round 10), then gone.
      expect(String(byClass(m, 'terrain-act--gather')!.props.className)).toContain('is-folding')
      await new Promise((r) => setTimeout(r, FOLD_MS + 30))
      await settled()
      expect(byClass(m, 'terrain-act--gather')).toBeUndefined()
      expect(textOf(utilityBtn(m))).toContain('UTILITY')
    } finally { await m.unmount() }
  })

  it('ULTRASURVEY wears lucide satellite-dish; the cluster is in the ship\'s colours', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons }))
    try {
      toggleUtilityMenu()
      await settled()
      expect(icons(m)).toContain('ultrasurvey')
      const ultraIcon = m.all().find((h) => h.props['data-icon'] === 'ultrasurvey')!
      expect(String(ultraIcon.props.className ?? '')).toContain('lucide-satellite-dish')
      const group = m.all().find((h) => h.props.role === 'group')!
      expect(String(group.props.className)).toContain('terrain-tools--themed')
      expect((group.props.style as Record<string, string>)['--seat-main']).toBe(BRAWLER.seatButtons!.main)
      expect((group.props.style as Record<string, string>)['--seat-sub']).toBe(BRAWLER.seatButtons!.sub)
    } finally { await m.unmount() }
  })

  it('BACK and Esc fold it; HARDPOINT open hides UTILITY', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility! }))
    try {
      tap(utilityBtn(m))
      await settled()
      expect(useUtilityMenu.getState().open).toBe(true)
      tap(utilityBtn(m))
      await settled()
      expect(useUtilityMenu.getState().open).toBe(false)
      toggleUtilityMenu()
      await settled()
      expect(escapeSeatMenu()).toBe(true)
      await settled()
      expect(useUtilityMenu.getState().open).toBe(false)
      expect(escapeSeatMenu()).toBe(false)
      tap(hardpointBtn(m))
      await settled()
      expect(useWeaponMenu.getState().open).toBe(true)
      expect(String(utilityBtn(m).props.className)).toContain('is-split')
      // Hidden, a tap on it opens nothing.
      tap(utilityBtn(m))
      await settled()
      expect(useUtilityMenu.getState().open).toBe(false)
      expect(escapeSeatMenu()).toBe(true)
      expect(useWeaponMenu.getState().open).toBe(false)
    } finally { await m.unmount() }
  })

  it('the WORK PAD hold sets the pad down or stows it and folds the menu; E needs no menu', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility! }))
    try {
      useWorkPad.setState({ placed: { kind: BRAWLER.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down: { axis: 'y', dir: -1 }, fwd: [0, 0, -1], side: 16 } })
      toggleUtilityMenu()
      await settled()
      const pad = byClass(m, 'terrain-act--pad')!
      expect(pad.props['aria-pressed']).toBe(true)
      tap(pad)
      await settled()
      // Out, a tap stows it (as E does), and the menu folds.
      expect(useWorkPad.getState().placed).toBeNull()
      expect(useUtilityMenu.getState().open).toBe(false)
    } finally { await m.unmount() }
  })
})

describe('ULTRASURVEY on the HUD', () => {
  it('places each of the 27 chunks in its own cell, the middle at 13', async () => {
    const { cellIndex, ultraCells, ULTRA_CELL } = await import('../../../../store/useSeatUtility')
    expect(cellIndex([0, 0, 0])).toBe(13)
    expect(cellIndex([-1, -1, -1])).toBe(0)
    expect(cellIndex([1, 1, 1])).toBe(26)
    // No field: 27 cells with nothing to do.
    expect(ultraCells(new Set(), null)).toEqual(new Array(27).fill(ULTRA_CELL.none))
  })
  it('draws 27 cubes, filled as their surveys land, the count under them', async () => {
    const { UltraHud } = await import('../../../../hud/UltraHud')
    const { ULTRA_CELL } = await import('../../../../store/useSeatUtility')
    seat(true)
    const cells = new Array(27).fill(ULTRA_CELL.queued)
    cells[13] = ULTRA_CELL.done; cells[0] = ULTRA_CELL.before
    useUltra.setState({ since: null, left: 25, cells, burstAt: performance.now() - 5000 })
    const m = await mount(createElement(UltraHud))
    try {
      const cubes = m.all().filter((h) => String(h.props.className ?? '').includes('ultra-hud__cube'))
      expect(cubes).toHaveLength(27)
      expect(cubes.filter((h) => String(h.props.className).includes('is-done'))).toHaveLength(1)
      expect(cubes.filter((h) => String(h.props.className).includes('is-before'))).toHaveLength(1)
      expect(m.all().map((h) => textOf(h)).join(' ')).toContain('25')
    } finally { await m.unmount() }
  })
  it('stays hidden in a HUD mounted after an ULTRASURVEY finished, as a change of view mounts one (owner, 2026-12-29)', async () => {
    const { UltraHud } = await import('../../../../hud/UltraHud')
    const { ULTRA_CELL } = await import('../../../../store/useSeatUtility')
    seat(true)
    const cells = new Array(27).fill(ULTRA_CELL.done)
    // A burst a minute ago, its last survey landed: the store keeps when it finished.
    useUltra.setState({ since: null, left: 0, cells, burstAt: performance.now() - 60_000 })
    expect(useUltra.getState().doneAt).not.toBeNull()
    useUltra.setState({ doneAt: performance.now() - 50_000 })
    const m = await mount(createElement(UltraHud))
    try {
      expect(m.all().filter((h) => String(h.props.className ?? '').includes('ultra-hud'))).toHaveLength(0)
    } finally { await m.unmount() }
    // A new charge clears it again.
    useUltra.setState({ since: performance.now(), burstAt: null })
    expect(useUltra.getState().doneAt).toBeNull()
  })
})

describe('the throttle with the WORK PAD out: W and Shift never stick', () => {
  const placed = { kind: BRAWLER.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down: { axis: 'y' as const, dir: -1 as const }, fwd: [0, 0, -1] as [number, number, number], side: 16 }
  const run = (from: number, to: number) => { for (let t = from; t <= to; t += 16) bandFrame(t) }
  const still = (): void => {
    const s = useShip.getState()
    expect(s.step).toBe(0); expect(s.ease).toBe(0); expect(s.burn).toBe(false); expect(s.reverse).toBe(false)
  }
  afterEach(() => { shipKeysReleased(1e7); shipDrive.seated = false; shipDrive.frozen = false; useShip.setState({ step: 0, burn: false, reverse: false, ease: 0 }) })

  it('W and Shift pressed while it is out do nothing; let go after STOW WORKPAD, nothing flies on', () => {
    seat(true); shipDrive.seated = true; shipDrive.frozen = true
    useWorkPad.setState({ placed })
    throttleUp(1000); holdBurn(true, 1100); run(1000, 1000 + BRAWLER.analog!.lockMs + 50)
    still()
    stowWorkPad()
    expect(shipDrive.frozen).toBe(false)
    run(3100, 3300)
    throttleUpLet(3300); holdBurn(false, 3400); run(3300, 3400 + BRAWLER.analog!.springMs + 50)
    still()
  })

  it('W and Shift held as it is set down (the ship frozen, everything stopped), let go after: still at rest, and after STOW WORKPAD too', () => {
    seat(true); shipDrive.seated = true
    throttleUp(1000); run(1000, 1600); holdBurn(true, 1600); run(1600, 1800)
    expect(useShip.getState().ease).toBeGreaterThan(0)
    // What setting it down and getting back in do (store/workPadStore.ts deployWorkPad, seatHooks.boarded): all stopped, frozen.
    allStop(); useWorkPad.setState({ placed }); shipDrive.frozen = true
    // W and Shift still down: their repeats do nothing.
    throttleUp(1900); holdBurn(true, 1900)
    run(1800, 1800 + BRAWLER.analog!.springMs + 50)
    still()
    // The keys come up later, out of order, then a fresh W after STOW WORKPAD ramps and springs back as ever.
    holdBurn(false, 2500); throttleUpLet(2600); run(2500, 2700)
    stowWorkPad(); still()
    throttleUp(3000); run(3000, 3300); throttleUpLet(3300); run(3300, 3300 + BRAWLER.analog!.springMs + 50)
    still()
  })
})
