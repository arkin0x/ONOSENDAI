/** lift.test.ts - the LIFT between WRACKLINE and THE TIDEWAY (lib/track/lift.ts): where it takes you, when, and a clear shaft. */
import { describe, expect, it } from 'vitest'
import { hoverStack } from '../stack'
import { LIFT, freshLift, liftPads, liftStep, onPad } from '../lift'
import { freshRider } from '../follow'
import { frameAt, freshFrame } from '../surface'
import { edgeL, edgeR, sectionOf, sectionPoint, type Section } from '../pieces'

const st = hoverStack()
const pads = liftPads(st)

describe('the LIFT between WRACKLINE and THE TIDEWAY', () => {
  it('has one pad up from THE TIDEWAY\'s gate and one down from WRACKLINE\'s, straight over each other', () => {
    expect(pads.map((p) => [p.from, p.to, p.dir])).toEqual([['tideway', 'wrackline', 1], ['wrackline', 'tideway', -1]])
    const f = freshFrame(), g = freshFrame()
    frameAt(st.placed[pads[0].piece], LIFT.s0, f); frameAt(st.placed[pads[1].piece], LIFT.s0, g)
    expect(g.p[0]).toBeCloseTo(f.p[0], 6); expect(g.p[2]).toBeCloseTo(f.p[2], 6); expect(g.p[1]).toBeGreaterThan(f.p[1] + 192)
    for (let i = 0; i < 3; i++) { expect(g.R[i]).toBeCloseTo(f.R[i], 6); expect(g.T[i]).toBeCloseTo(f.T[i], 6) }
  })

  it('lies on the floor of the gate, clear of the start line and its chevrons', () => {
    const pl = st.placed[pads[0].piece]
    expect(LIFT.s0).toBeGreaterThan(120); expect(LIFT.s1).toBeLessThan(pl.L)
    const f = freshFrame(); frameAt(pl, LIFT.s0, f)
    expect(LIFT.u0).toBeGreaterThanOrEqual(-f.sec.aL)
  })

  const rise = (p: typeof pads[number]): number => st.placed[p.toPiece].p[1] - st.placed[p.piece].p[1]

  it('takes you only when you idle slowly on the pad, carries you smoothly, and sets you down on the other gate', () => {
    const r = freshRider(pads[0].piece, (LIFT.s0 + LIFT.s1) / 2)
    r.w = (LIFT.u0 + LIFT.u1) / 2
    r.at = [0, 10, 0]
    const s = freshLift()
    let arrived = -1
    r.v = 200
    expect(liftStep(s, pads, r, 0.5, rise, () => undefined)).toBe(false)
    r.v = 10
    expect(liftStep(s, pads, r, 0.2, rise, () => undefined)).toBe(false)
    expect(liftStep(s, pads, r, 0.3, rise, (p) => { arrived = p.toPiece })).toBe(true)
    const ys: number[] = []
    for (let t = 0; t < LIFT.seconds + 0.2; t += 0.05) { liftStep(s, pads, r, 0.05, rise, (p) => { arrived = p.toPiece; r.piece = p.toPiece }); ys.push(r.at[1]) }
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1] - 1e-9)
    expect(ys[ys.length - 1]).toBeCloseTo(10 + rise(pads[0]), 6)
    expect(arrived).toBe(pads[1].piece)
    // Set down on the down pad: it waits for you to leave it before it takes you again.
    expect(onPad(r, pads[1])).toBe(true)
    expect(liftStep(s, pads, r, 1, rise, () => undefined)).toBe(false)
    r.s = LIFT.s1 + 20
    liftStep(s, pads, r, 0.1, rise, () => undefined)
    r.s = (LIFT.s0 + LIFT.s1) / 2
    liftStep(s, pads, r, 0.2, rise, () => undefined)
    expect(liftStep(s, pads, r, 0.3, rise, () => undefined)).toBe(true)
  })

  it('rises through clear air: nothing of either course in the shaft but the two gates', () => {
    const f = freshFrame(); frameAt(st.placed[pads[0].piece], (LIFT.s0 + LIFT.s1) / 2, f)
    const cx = f.p[0] + f.R[0] * (LIFT.u0 + LIFT.u1) / 2, cz = f.p[2] + f.R[2] * (LIFT.u0 + LIFT.u1) / 2
    const y0 = f.p[1] + 1, y1 = f.p[1] + rise(pads[0]) - 3
    const sec: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }, sp = new Float64Array(6)
    let near = Infinity
    for (const pl of st.placed) {
      if (pl.index === pads[0].piece || pl.index === pads[1].piece) continue
      for (let i = 0; i < pl.n; i++) {
        sectionOf(pl.sec, i, sec)
        const eL = edgeL(sec), eR = edgeR(sec)
        for (let j = 0; j <= 24; j++) {
          sectionPoint(sec, eL + ((eR - eL) * j) / 24, sp)
          const o = i * 3, x = pl.p[o] + pl.R[o] * sp[0] + pl.U[o] * sp[1], y = pl.p[o + 1] + pl.R[o + 1] * sp[0] + pl.U[o + 1] * sp[1], z = pl.p[o + 2] + pl.R[o + 2] * sp[0] + pl.U[o + 2] * sp[1]
          if (y > y0 && y < y1) near = Math.min(near, Math.hypot(x - cx, z - cz))
        }
      }
    }
    expect(near).toBeGreaterThan(16)
  })
})
