/**
 * One outline round plots that touch (owner, 2026-12-10, item #52): only the
 * outer edges of a group of developed chunks are drawn; the edges they share
 * are hidden. terrain/plotOutline.ts has the rule, scene/PlotOutline.tsx draws it.
 */
import { describe, expect, it } from 'vitest'
import { PLOT_OUTLINES_MAX, edgeShown, nearestPlots, outlinePositions, outlineRuns, plotEdges, plotWalls, type Cell } from '../plotOutline'
import { makePlotFaceGeometry, makePlotOutline } from '../../scene/PlotOutline'

const edges = (cells: Cell[]) => plotEdges(cells)
const runs = (cells: Cell[]) => outlineRuns(plotEdges(cells))
const has_ = (cells: Cell[]) => {
  const s = new Set(cells.map((c) => c.join(',')))
  return (x: number, y: number, z: number) => s.has(`${x},${y},${z}`)
}
const slots = (cells: Cell[]) => cells.map((off, i) => ({ key: `k${off.join(',')}-${i}`, off, blocks: {} }))

describe('the merged plot outline', () => {
  it('the edge rule: drawn with one or three plots round it, or two across; hidden with none, four, or two side by side', () => {
    expect(edgeShown(0)).toBe(false)
    for (const m of [0b0001, 0b0010, 0b0100, 0b1000]) expect(edgeShown(m)).toBe(true)
    for (const m of [0b0111, 0b1011, 0b1101, 0b1110]) expect(edgeShown(m)).toBe(true)
    expect(edgeShown(0b1001)).toBe(true)
    expect(edgeShown(0b0110)).toBe(true)
    for (const m of [0b0011, 0b1100, 0b0101, 0b1010]) expect(edgeShown(m)).toBe(false)
    expect(edgeShown(0b1111)).toBe(false)
  })

  it('a lone plot keeps its 12 edges', () => {
    expect(edges([[0, 0, 0]])).toHaveLength(12)
    expect(runs([[0, 0, 0]])).toHaveLength(12)
  })

  it('two side by side: of their 20 distinct edges the 4 on the face they share are hidden, the 16 left joined into 12 straight stretches', () => {
    const e = edges([[0, 0, 0], [1, 0, 0]])
    expect(e).toHaveLength(16)
    // The shared face is the plane x = 1: none of its four edges (y or z running, at x = 1) is drawn.
    expect(e.filter((u) => u.axis !== 0 && u.p[0] === 1)).toHaveLength(0)
    const r = runs([[0, 0, 0], [1, 0, 0]])
    expect(r).toHaveLength(12)
    expect(r.filter((x) => x.len === 2)).toHaveLength(4)
  })

  it('a flat 2 by 2 plate: a box outline 2 by 1 by 2, no line across its top or bottom', () => {
    const plate: Cell[] = [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]]
    expect(edges(plate)).toHaveLength(20)
    const r = runs(plate)
    expect(r).toHaveLength(12)
    expect(r.filter((x) => x.axis === 1).every((x) => x.len === 1)).toBe(true)
    expect(r.filter((x) => x.axis !== 1).every((x) => x.len === 2)).toBe(true)
  })

  it('an L keeps its inner corner', () => {
    const l: Cell[] = [[0, 0, 0], [1, 0, 0], [0, 0, 1]]
    // 8 round the top, 8 round the bottom, 6 corners up (the inner one too).
    expect(edges(l)).toHaveLength(22)
    expect(edges(l).some((u) => u.axis === 1 && u.p[0] === 1 && u.p[2] === 1)).toBe(true)
    // The inner corner's line leans into the empty chunk, outside the plots.
    const inner = edges(l).find((u) => u.axis === 1 && u.p[0] === 1 && u.p[2] === 1)!
    expect(inner.out).toEqual([1, 1])
  })

  it('a 2 by 2 by 2 block: only its 12 outer edges, each two chunks long', () => {
    const block: Cell[] = []
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) block.push([x, y, z])
    expect(edges(block)).toHaveLength(24)
    const r = runs(block)
    expect(r).toHaveLength(12)
    expect(r.every((x) => x.len === 2)).toBe(true)
  })

  it('a stacked pair: one tall box, no line where they meet', () => {
    const r = runs([[0, 0, 0], [0, 1, 0]])
    expect(r).toHaveLength(12)
    expect(r.filter((x) => x.axis === 1 && x.len === 2)).toHaveLength(4)
  })

  it('plots touching only along an edge or at a corner keep all their edges (the shared edge once)', () => {
    expect(edges([[0, 0, 0], [1, 1, 0]])).toHaveLength(23)
    expect(edges([[0, 0, 0], [1, 1, 1]])).toHaveLength(24)
  })

  it('a lone plot\'s merged outline is the chunk\'s own box a hair outside it, as before', () => {
    const pos = outlinePositions(runs([[0, 0, 0]]), 32, 0.02)
    const vals = new Set(Array.from(pos, (v) => Math.round(v * 100) / 100))
    expect([...vals].sort((a, b) => a - b)).toEqual([-0.02, 32.02])
  })

  it('a big plate past the nearest 27: no false edge where the drawn ones end, as you walk across it', () => {
    const plate: Cell[] = []
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) plate.push([x, 0, z])
    const all = slots(plate)
    // Top and bottom faces are y = 0 and y = 1: an edge running along x or z there that is not on the plate's rim is an inner edge.
    const inside = (v: number): boolean => v > -3 && v < 4
    const inner = (e: { axis: number; p: Cell }): boolean => (e.axis === 0 && inside(e.p[2])) || (e.axis === 2 && inside(e.p[0]))
    for (const centre of [[0, 0, 0], [1, 0, 2], [-2, 0, -1], [3, 0, 3]] as Cell[]) {
      const near = nearestPlots(all, centre)
      expect(near.length).toBeLessThanOrEqual(PLOT_OUTLINES_MAX)
      const has = has_(plate)
      const e = plotEdges(near.map((p) => p.off), has)
      // No vertical edge inside the plate, and none across its top or bottom.
      expect(e.filter((u) => u.axis === 1 && u.p[0] > -3 && u.p[0] < 4 && u.p[2] > -3 && u.p[2] < 4)).toHaveLength(0)
      expect(e.filter(inner)).toHaveLength(0)
      // Only the drawn plots' share of the plate's rim is left.
      expect(e.every((u) => u.axis === 1 || u.p[1] === 0 || u.p[1] === 1)).toBe(true)
    }
    // Through the model too: the drawn geometry's lines all lie on the plate's rim.
    const o = makePlotOutline()
    for (const centre of [[0, 0, 0], [2, 0, 1]] as Cell[]) {
      o.update(nearestPlots(all, centre), centre, all)
      const pos = o.line.geometry.getAttribute('instanceStart').array as Float32Array
      const ox = o.line.position.x, oz = o.line.position.z
      for (let i = 0; i < pos.length; i += 6) {
        const x0 = pos[i] + ox, z0 = pos[i + 2] + oz, x1 = pos[i + 3] + ox, z1 = pos[i + 5] + oz
        const onRim = (v: number): boolean => Math.abs(v - -96) < 0.1 || Math.abs(v - 128) < 0.1
        // A segment along x keeps its z on the rim, along z its x; a vertical one both.
        expect(onRim(z0) && onRim(z1) || onRim(x0) && onRim(x1)).toBe(true)
      }
    }
    o.dispose()
  })

  it('vertex positions: offsets taken from the origin, away from zero and below it', () => {
    // A lone plot at (-3, 2, -5), drawn from an origin of (-4, 1, -6): its box is chunk (1, 1, 1) of the origin's frame, a hair outside.
    const pos = outlinePositions(runs([[-3, 2, -5]]), 32, 0.02, [-4, 1, -6])
    const vals = [...new Set(Array.from(pos, (v) => Math.round(v * 100) / 100))].sort((a, b) => a - b)
    expect(vals).toEqual([31.98, 64.02])
    // A pair along x at negative offsets, from its own lowest corner: one stretch from x -0.02 to 64.02 along each long edge.
    const pair = outlinePositions(runs([[-2, -1, -1], [-1, -1, -1]]), 32, 0.02, [-2, -1, -1])
    const segs = Array.from({ length: pair.length / 6 }, (_, i) => Array.from(pair.slice(i * 6, i * 6 + 6), (v) => Math.round(v * 100) / 100))
    const along = segs.filter((s) => s[0] !== s[3])
    expect(along).toHaveLength(4)
    for (const s of along) {
      expect([s[0], s[3]]).toEqual([-0.02, 64.02])
      expect([-0.02, 32.02]).toContain(s[1])
      expect([-0.02, 32.02]).toContain(s[2])
    }
    // The model puts the line at the origin's chunk, so the frame position is the same however the plots sit.
    const o = makePlotOutline()
    o.update(slots([[-2, -1, -1], [-1, -1, -1]]), null)
    expect([o.line.position.x, o.line.position.y, o.line.position.z]).toEqual([-64, -32, -32])
    o.dispose()
  })

  it('the walls of the plot you are in: a wall shared with another plot has no glow, and its border glows only where the outline runs', () => {
    const lone = plotWalls(has_([[0, 0, 0]]), [0, 0, 0])
    for (let a = 0; a < 3; a++) for (let s = 0; s < 2; s++) expect(lone.face(a, s)).toBe(true)
    const pair = plotWalls(has_([[0, 0, 0], [1, 0, 0]]), [0, 0, 0])
    expect(pair.face(0, 1)).toBe(false)
    expect(pair.face(0, 0)).toBe(true)
    expect(pair.face(1, 1)).toBe(true)
    // The top wall's border on the shared side (an edge running along z at x high, y high) does not glow; its far side does.
    expect(pair.border(2, 1, 1)).toBe(false)
    expect(pair.border(2, 0, 1)).toBe(true)
    // In the geometry: a lone plot has six walls, the pair's plot five, every border of the lone plot glowing.
    const g1 = makePlotFaceGeometry(lone)
    expect(g1.index!.count).toBe(36)
    expect(Array.from(g1.getAttribute('aBorder').array).every((v) => v === 1)).toBe(true)
    const g2 = makePlotFaceGeometry(pair)
    expect(g2.index!.count).toBe(30)
    // Of the five walls' twenty borders, the four along the shared wall are dark.
    const b = g2.getAttribute('aBorder')
    const used = [...new Set(Array.from(g2.index!.array))]
    const dark = used.reduce((n, v) => n + [b.getX(v), b.getY(v), b.getZ(v), b.getW(v)].filter((f) => f === 0).length, 0)
    expect(dark / 4).toBe(4)
    g1.dispose(); g2.dispose()
  })

  it('the geometry is made again only when the plots change, never per look; the field moving only moves it', () => {
    const o = makePlotOutline()
    const three = slots([[0, 0, 0], [1, 0, 0], [1, 0, 1]])
    for (let i = 0; i < 50; i++) o.update(three, [0, 0, 0])
    expect(o.builds.outline).toBe(1)
    expect(o.builds.faces).toBe(1)
    const g = o.line.geometry
    // The field recentred: the same plots one chunk over move the line, nothing is made.
    o.update(slots([[1, 0, 0], [2, 0, 0], [2, 0, 1]]), [1, 0, 0])
    expect(o.line.geometry).toBe(g)
    expect(o.builds.outline).toBe(1)
    expect(o.line.position.x).toBe(32)
    // A new plot: made once more.
    o.update(slots([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 1, 0]]), [0, 0, 0])
    o.update(slots([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 1, 0]]), [0, 0, 0])
    expect(o.builds.outline).toBe(2)
    // Standing outside every plot: no walls, and nothing made for them.
    o.update(slots([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 1, 0]]), [5, 5, 5])
    expect(o.faceMesh.visible).toBe(false)
    o.update([], null)
    expect(o.line.visible).toBe(false)
    o.dispose()
  })
})
