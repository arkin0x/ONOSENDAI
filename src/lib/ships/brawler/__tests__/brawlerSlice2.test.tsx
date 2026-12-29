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
import { PAD_RAISE, padBox, padShard, padWallItem, shipLanded } from '../../workPad'
import { tapFolds } from '../../splitMenu'
import { FLUID_PAUSE_AT } from '../../../fluidWalk'
import { useShip } from '../../../../store/useShip'
import { useWeaponMenu, resetSeatWeaponForTest } from '../../../../store/useSeatWeapon'
import { beamTick, foldUtilityOnTap, holdGather, holdUltra, releaseGather, releaseUltra, resetSeatUtilityForTest, toggleUtilityMenu, toggleWorkPad, useGather, useUltra, useUtilityMenu, useWorkPad } from '../../../../store/useSeatUtility'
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
    expect(BRAWLER.utility).toEqual(['gather', 'ultrasurvey'])
    expect(BRAWLER.gather).toEqual({ deg: 30, reach: 24 })
    expect(BRAWLER.ultrasurvey).toEqual({ holdMs: 10_000, side: 3 })
    expect(BRAWLER.pad).toEqual({ side: 16 })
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
  it('is one solid box for WALK, mine, placed under its corner', () => {
    const p = padBox([10, 20, 30], down, 16)
    const w = padWallItem(p, { x: 100n, y: 200n, z: 300n }, 0)
    expect(w.mine).toBe(true)
    expect(w.at).toEqual({ x: 100n + 2n - 8n, y: 200n + 19n - 8n, z: 300n + 22n - 8n })
    expect(w.shard.faces).toHaveLength(12)
    expect(w.shard.extra).toEqual({ constrain: 'all' })
    // Its top a hair over the floor layer's face, where the glass is drawn: the feet stand on the glass.
    // (Model gibsons are cell-centred, a vertex's fine part in 120ths.)
    const tops = w.shard.vertices.map((v) => v.p[1] + (v.t?.[1] ?? 0) / 120)
    expect(Math.max(...tops)).toBeCloseTo(8 + 0.5 + PAD_RAISE, 6)
    const top = padShard([0, 0, 0], [16, 1, 16]).vertices.filter((v) => v.p[1] === 0 && v.t?.[1] === 60)
    expect(top.length).toBeGreaterThan(0)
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

describe('UTILITY splits where it stands, as WEAPON does', () => {
  const byClass = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))
  const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {}, setPointerCapture() {} } }) }

  it('a tap opens GATHER and ULTRASURVEY in its place; a tap elsewhere folds them, never on one or while one is held', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility! }))
    try {
      const all = (): string => m.all().map((h) => textOf(h)).join(' ')
      expect(all()).toContain('UTILITY')
      expect(all()).not.toContain('GATHER')
      // No plain SURVEY: the Brawler's only survey is ULTRASURVEY, and only once UTILITY is open.
      expect(all()).not.toContain('SURVEY')
      tap(byClass(m, 'terrain-act--utility')!)
      await settled()
      expect(useUtilityMenu.getState().open).toBe(true)
      expect(String(byClass(m, 'terrain-act--utility')!.props.className)).toContain('is-split')
      expect(all()).toContain('GATHER')
      expect(all()).toContain('ULTRASURVEY')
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
      expect(byClass(m, 'terrain-act--gather')).toBeUndefined()
    } finally { await m.unmount() }
  })

  it('opening UTILITY folds WEAPON, and the WORK PAD shows in the seat until it is set down', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility! }))
    try {
      tap(byClass(m, 'terrain-act--weapon')!)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(true)
      // The tap on UTILITY is a tap elsewhere for WEAPON.
      window.dispatchEvent(new Event('pointerdown'))
      toggleUtilityMenu()
      await settled()
      expect(useWeaponMenu.getState().open).toBe(false)
      expect(useUtilityMenu.getState().open).toBe(true)
      useUtilityMenu.setState({ open: false })
      await settled()
      expect(m.all().map((h) => textOf(h)).join(' ')).toContain('WORK PAD')
      // Set down, the throttle is STOW WORKPAD: no second control for it here.
      useWorkPad.setState({ placed: { kind: BRAWLER.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down: { axis: 'y', dir: -1 }, fwd: [0, 0, -1], side: 16 } })
      await settled()
      expect(m.all().map((h) => textOf(h)).join(' ')).not.toContain('WORK PAD')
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
