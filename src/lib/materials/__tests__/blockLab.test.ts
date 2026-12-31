/**
 * blockLab.test.ts - the preview-only blocks lab (lib/materials/blockLab.ts): a station for every material and the
 * Brawler built of them, laid within the blocks a page holds, and never on production.
 */

import { describe, expect, it } from 'vitest'
import { blockLabBack, blockLabOn, blockLabShift, blockLabStation, LAB_BOX, labCells, layBlockLab, labStands, STATIONS } from '../blockLab'
import { BRAWLER_BUILD } from '../../ships/brawlerRecipe'

describe('the blocks lab', () => {
  it('has a station for each of the eight materials and the Brawler, whole and its widest layer', () => {
    const ids = new Set(labCells().map((c) => c[3]))
    for (let id = 64; id <= 71; id++) expect(ids.has(id), `${id}`).toBe(true)
    expect(STATIONS.map((s) => s.name)).toEqual(['hullplate', 'chromeblade', 'darkglass', 'strut', 'coil', 'thruster', 'lens', 'mossweave', 'brawler', 'brawler-layer2'])
    const whole = STATIONS.find((s) => s.name === 'brawler')!.cells()
    expect(whole.length).toBe(BRAWLER_BUILD.cells.filter(Boolean).length)
  })

  it('lies within 32 blocks of where you stand, from any station, and stands once laid', () => {
    for (let start = 0; start < STATIONS.length; start++) {
      for (const [x, y, z] of labCells(start)) expect(Math.max(Math.abs(x), Math.abs(y), Math.abs(z))).toBeLessThanOrEqual(32)
      const m = new Map<string, number>(), world = { setCs: (x: number, y: number, z: number, id: number) => { const k = `${x},${y},${z}`, was = m.get(k) ?? 0; m.set(k, id); return was !== id }, blockCs: (x: number, y: number, z: number) => m.get(`${x},${y},${z}`) ?? 0 }
      expect(layBlockLab(world, [100, 50, -20], start)).toBeGreaterThan(0)
      expect(labStands(world, [100, 50, -20], start)).toBe(true)
      expect(world.blockCs(100 + LAB_BOX.x0, 49, -20 + LAB_BOX.z0)).toBe(1)
    }
  })

  it('starts at the station asked for, the first for none or an unknown one; off without the switch on a preview', () => {
    expect(blockLabStation('?blocklab=1&blockrow=lens')).toBe(6)
    expect(blockLabStation('?blocklab=1&blockrow=nope')).toBe(0)
    expect(blockLabStation('')).toBe(0)
    expect(blockLabOn()).toBe(false)
    expect([blockLabBack(''), blockLabBack('?blockback=6'), blockLabBack('?blockback=99'), blockLabBack('?blockback=x'), blockLabBack('?blockback=-9')]).toEqual([0, 6, 8, 0, -3])
    expect([blockLabShift('?blockshift=5'), blockLabShift('?blockshift=-3'), blockLabShift('?blockshift=-40')]).toEqual([5, -3, -6])
  })
})
