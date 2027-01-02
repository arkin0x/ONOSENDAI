/**
 * stack.test.ts - THE GLASSWORKS over THE MERIDIAN over THE GAUNTLET (lib/track/stack.ts, showoff.ts): each course
 * closes, the levels keep 128 g clear of each other, the Braid's tubes keep riders apart, the lanes say where there is
 * no edge (DECK-0003 §1.22), a whole roll round the Barrel and the Bore, every way off the Drop lands on its catch road,
 * the bike rights itself in the air, and simulated laps on all three at 128. Plain numbers: nothing is drawn or sent.
 */
import { describe, expect, it } from 'vitest'
import { GAUNTLET, GLASSWORKS, GLASSWORKS_IN, MERIDIAN, layCourse, type Course, type Placed } from '../course'
import { CLEAR_G, GATE_ARCH_G, HOVER_CLEAR_G, courseBox, hoverStack, stackGate, trackStack } from '../stack'
import { BR, BRV, RB, RP, kitPiece, strand } from '../showoff'
import { glassAt, pieceDef } from '../pieces'
import { pieceLane, pieceLanes, readLane, readLanes, type Lane } from '../laneData'
import { freshRider, placeRider, stepRider, type RideInput, type Rider } from '../follow'
import { CourseIndex } from '../surface'
import { steerRate } from '../../ships/ground/ride'
import { HORNET } from '../../ships/shipDef'

const st = trackStack()
const index = new CourseIndex(st.placed)
const DT = 1 / 30
const DEG = Math.PI / 180
const g = HORNET.ground!
const on = (course: string, id: string, nth = 0): Placed => st.placed.filter((q) => q.course === course && q.def.id === id)[nth]
const course = (id: string): Course => st.courses.find((c) => c.def.id === id)!
const angle = (a: readonly number[], b: readonly number[]): number => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
const input = (o: Partial<RideInput> = {}): RideInput => ({ target: 128, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: false, laneStrength: 0, jump: 0, airRight: g.airRight, ...o })
/** The Hornet hands off: its lane and guard rail on, no steering. */
const hornet = { laneOn: true, laneStrength: g.lane!.strength, top: 128, rail: g.lane!.rail }

describe('the courses close', () => {
  for (const [def, shards, length] of [[MERIDIAN, 30, 9040], [GLASSWORKS, 13, 6225], [GLASSWORKS_IN, 13, 6225], [GAUNTLET, 44, 10319]] as const) {
    it(`${def.name}: ${shards} pieces, about ${length} g, back where it started`, () => {
      const c = layCourse(def)
      expect(c.closed).toBe(true)
      expect(c.miss).toBeLessThan(0.05)
      expect(c.shards.length).toBe(shards)
      expect(Math.abs(c.length - length)).toBeLessThan(length * 0.01)
    })
  }

  it('lays THE BRAID (INSIDE) one for one in place of the outside Braid: the same length, the same ends', () => {
    const a = layCourse(GLASSWORKS), b = layCourse(GLASSWORKS_IN)
    expect(b.length).toBeCloseTo(a.length, 6)
    expect(kitPiece('BRAID-IN').len).toBe(kitPiece('BRAID').len)
  })
})

describe('the stack', () => {
  const top = (c: Course): number => Math.max(courseBox(c).hi[1], c.placed[c.gate].p[1] + GATE_ARCH_G)
  it('keeps THE GLASSWORKS at least 128 g over THE MERIDIAN and THE GAUNTLET at least 128 g under it, everything counted', () => {
    const gw = course('glassworks'), mer = course('meridian'), ga = course('gauntlet')
    expect(st.courses.map((c) => c.def.id)).toEqual(['glassworks', 'meridian', 'gauntlet'])
    expect(courseBox(gw).lo[1] - top(mer)).toBeGreaterThanOrEqual(CLEAR_G)
    expect(courseBox(mer).lo[1] - top(ga)).toBeGreaterThanOrEqual(CLEAR_G)
  })

  it('stands the three start gates one over another, on whole 32 g steps, with room for more levels', () => {
    const [gw, mer, ga] = st.courses.map((c) => st.placed[stackGate(st, c)])
    for (const q of [gw, ga]) { expect(q.p[0]).toBeCloseTo(mer.p[0], 6); expect(q.p[2]).toBeCloseTo(mer.p[2], 6) }
    for (const q of [gw, ga]) expect(Math.abs(q.p[1] / 32 - Math.round(q.p[1] / 32))).toBeLessThan(1e-9)
  })

  it('puts each course\'s pieces in the one list under its own name, every joint inside its own course', () => {
    for (const q of st.placed) for (const j of [q.next, q.prev]) if (j !== null) expect(st.placed[j].course).toBe(q.course)
  })
})

describe('UNDERTOW\'s stack: WRACKLINE over THE TIDEWAY', () => {
  const hs = hoverStack()
  const [wr, tw] = hs.courses

  it('lays WRACKLINE over THE TIDEWAY, both closed, each with its own gate', () => {
    expect(hs.courses.map((c) => c.def.id)).toEqual(['wrackline', 'tideway'])
    for (const c of hs.courses) { expect(c.closed).toBe(true); expect(c.placed[c.gate].def.id).toBe('HV-GATE') }
  })

  it('keeps every part of WRACKLINE (walls, kicker, the fallaway\'s foot) clear over every part of THE TIDEWAY, the gate arch counted', () => {
    const top = Math.max(courseBox(tw).hi[1], tw.placed[tw.gate].p[1] + GATE_ARCH_G)
    expect(courseBox(wr).lo[1] - top).toBeGreaterThanOrEqual(HOVER_CLEAR_G)
  })

  it('stands WRACKLINE\'s gate straight over THE TIDEWAY\'s, on a whole 32 g', () => {
    const a = hs.placed[stackGate(hs, wr)], b = hs.placed[stackGate(hs, tw)]
    expect(a.p[0]).toBeCloseTo(b.p[0], 6); expect(a.p[2]).toBeCloseTo(b.p[2], 6)
    expect(Math.abs(a.p[1] / 32 - Math.round(a.p[1] / 32))).toBeLessThan(1e-9)
  })

  it('keeps every joint inside its own course', () => {
    for (const q of hs.placed) for (const j of [q.next, q.prev]) if (j !== null) expect(hs.placed[j].course).toBe(q.course)
  })
})

describe('THE BRAID\'s tubes', () => {
  /** The nearest two closed tubes' walls come anywhere along the weave: the middles apart less both radii. */
  function nearest(v: 'out' | 'in'): number {
    let min = Infinity
    for (let z = BR.z1; z <= BR.z4; z += 0.5) {
      const t = [0, 1, 2].map((k) => strand(k, z, v))
      if (t[0].p < 1) continue
      for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) min = Math.min(min, Math.hypot(t[a].c[0] - t[b].c[0], t[a].c[1] - t[b].c[1]) - t[a].r - t[b].r)
    }
    return min
  }
  it('outside: riders on facing sides of two tubes never come nearer than 18.8 g (four bikes between them)', () => {
    expect(BRV.out.rs).toBe(12)
    expect(nearest('out')).toBeGreaterThanOrEqual(18.75)
  })
  it('inside: the tube walls never nearer than 5.6 g', () => {
    expect(nearest('in')).toBeGreaterThanOrEqual(5.55)
  })
})

describe('lanes with no edge (DECK-0003 §1.22: a null half-width, the surface carries on, no lip, no rail)', () => {
  const nulls = (l: Lane, from: number, to: number): Array<[number | null, number | null]> => l.halfWidths.slice(Math.floor(l.halfWidths.length * from), Math.ceil(l.halfWidths.length * to))
  it('a tube is [null, null] where it closes: the Barrel, the Bore, the tunnel\'s roof', () => {
    for (const id of ['BARREL', 'BORE']) for (const h of nulls(pieceLane(pieceDef(id)), 0.4, 0.6)) expect(h, id).toEqual([null, null])
    expect(pieceLane(pieceDef('TUN')).halfWidths.some((h) => h[0] === null && h[1] === null)).toBe(true)
    // Where the road comes in flat, real edges.
    expect(pieceLane(pieceDef('BARREL')).halfWidths[0]).toEqual([1320, 1320])
  })
  it('the Brink has one side with no edge: off its right you go over the edge', () => {
    const l = pieceLane(pieceDef('BRINK'))
    for (const h of l.halfWidths) { expect(h[1]).toBeNull(); expect(h[0]).not.toBeNull() }
    expect(l.strength).toBe(2)
  })
  it('each face of the Pane is its own lane, ups opposite, neither with an edge', () => {
    const [a, b] = pieceLanes(pieceDef('PANE'))
    expect(a.up[0][1]).toBeGreaterThan(0.99)
    expect(b.up[0][1]).toBeLessThan(-0.99)
    for (const l of [a, b]) for (const h of l.halfWidths) expect(h).toEqual([null, null])
  })
  it('the Braid publishes 5 lanes, its open petals with real widths and its closed tubes with none', () => {
    const lanes = kitPiece('BRAID').parts.map((id) => pieceLane(pieceDef(id)))
    expect(lanes.length).toBe(5)
    expect(readLanes({ v: 2, lanes }).lanes.length).toBe(5)
    for (const l of lanes.slice(1, 4)) {
      expect(l.halfWidths[0][0]).not.toBeNull()
      expect(l.halfWidths[0][1]).not.toBeNull()
      expect(l.halfWidths[Math.floor(l.halfWidths.length / 2)]).toEqual([null, null])
    }
  })
  it('every lane of every piece on the three courses reads as a shard publishes it', () => {
    const seen = new Set<string>()
    for (const q of st.placed) {
      if (seen.has(q.def.id)) continue
      seen.add(q.def.id)
      for (const l of pieceLanes(q.def)) expect(readLane(l).error, q.def.id).toBeUndefined()
    }
    expect(seen.size).toBeGreaterThan(40)
  })
})

/** Ride from `s` on a piece with this input; what happened, frame by frame. */
function ride(pl: Placed, s: number, w: number, v: number, psi: number, seconds: number, inp: (r: Rider, i: number) => Partial<RideInput> = () => ({}), stop: (r: Rider) => boolean = () => false) {
  const r = freshRider()
  placeRider(st, r, pl.index, s)
  r.w = w; r.v = v; r.psi = psi
  stepRider(st, index, r, DT, input({ target: v, ...inp(r, -1) }))
  const out = { r, faces: new Set<string>(), pieces: new Set<string>(), turned: 0, maxTurn: 0, maxStep: 0, air: 0, events: [] as Array<{ kind: string; piece?: number }>, airUps: [] as number[][], airFwds: [] as number[][], landUp: null as number[] | null }
  let up = [...r.up], at = [...r.at]
  for (let i = 0; i < seconds / DT; i++) {
    const ev = stepRider(st, index, r, DT, input({ target: v, ...inp(r, i) }))
    for (const e of ev) out.events.push({ kind: e.kind, piece: 'piece' in e ? e.piece : undefined })
    if (ev.some((e) => e.kind === 'land')) out.landUp = [...r.up]
    if (r.mode === 'road') { out.faces.add(r.face); out.pieces.add(st.placed[r.piece].def.id) } else { out.air++; out.airUps.push([...r.up]); out.airFwds.push([...r.fwd]) }
    const a = angle(up, r.up)
    out.turned += a; out.maxTurn = Math.max(out.maxTurn, a)
    out.maxStep = Math.max(out.maxStep, Math.hypot(r.at[0] - at[0], r.at[1] - at[1], r.at[2] - at[2]))
    up = [...r.up]; at = [...r.at]
    if (ev.some((e) => e.kind === 'lost') || stop(r)) break
  }
  return out
}

describe('a whole roll round a tube, no wrap at the weld, no step in up', () => {
  for (const [id, R, s0] of [['BARREL', RB, 150], ['BORE', RP, 110]] as const) {
    for (const v of [32, 64, 128]) for (const dir of [1, -1]) {
      it(`${id} (${id === 'BARREL' ? 'outside' : 'inside'}) at ${v} g/s, rolling ${dir > 0 ? 'right' : 'left'}`, () => {
        const pl = on('glassworks', id), psi = 70 * DEG
        // Ride until 360 degrees have turned under the bike.
        const r2 = ride(pl, s0, 0, v, dir * psi, 8, () => ({}), (() => { let t = 0, up: number[] | null = null; return (r: Rider) => { if (up) t += angle(up, r.up); up = [...r.up]; return t >= 2 * Math.PI } })())
        expect(r2.turned).toBeGreaterThanOrEqual(2 * Math.PI - 1e-6)
        expect([...r2.faces]).toEqual(['top'])
        expect([...r2.pieces]).toEqual([id])
        expect(r2.air).toBe(0)
        expect(r2.events.map((e) => e.kind)).toEqual([])
        // Each frame the up turns by the way across over the radius, never more: no step at the weld.
        expect(r2.maxTurn).toBeLessThan(((v * DT * Math.sin(psi)) / R) * 1.15)
        expect(r2.maxStep).toBeLessThan(v * DT * 1.02)
      })
    }
  }
})

describe('steering hard across in every tube: on the face you are on, round it with no step, never onto the outside', () => {
  const stIn = trackStack(true), indexIn = new CourseIndex(stIn.placed)
  const cases: Array<[string, string, number]> = [
    ['glassworks', 'BORE', 120], ['glassworks', 'BORE', 60], ['glassworks', 'BARREL', 200], ['glassworks', 'BARREL', 120],
    ['glassworks', 'BARREL-BEND', 200], ['glassworks', 'BARREL-BEND', 90], ['glassworks', 'BRAID/0', 120], ['glassworks', 'BRAID/1', 300],
    ['glassworks', 'BRAID/2', 600], ['glassworks', 'BRAID/3', 900], ['glassworks-in', 'BRAID-IN/1', 300], ['glassworks-in', 'BRAID-IN/2', 600], ['glassworks-in', 'BRAID-IN/0', 120],
  ]
  for (const [c, id, s0] of cases) for (const v of [32, 64, 128]) for (const push of [1, -1]) {
    it(`${id} from ${s0} at ${v} g/s, steered hard ${push > 0 ? 'right' : 'left'}`, () => {
      const S = c === 'glassworks-in' ? stIn : st, I = c === 'glassworks-in' ? indexIn : index
      const pl = S.placed.find((q) => q.course === c && q.def.id === id)!
      const r = freshRider()
      placeRider(S, r, pl.index, s0)
      r.v = v
      let was = [...r.at], up = [...r.up], wasRoad = true, round = 0, on = true
      for (let i = 0; i < 4 / DT; i++) {
        const ev = stepRider(S, I, r, DT, input({ ...hornet, target: v, push, yawRate: r.mode === 'road' ? steerRate(push, r.v, g) : 0 }))
        expect(ev.map((e) => e.kind)).not.toContain('lost')
        if (r.mode === 'road') {
          const q = S.placed[r.piece]
          // On a tube's glass, the face you are on: never round an edge onto its other face.
          if (glassAt(q.def, q.rev ? q.L - r.s : r.s, q.L)) expect(r.face, `${q.def.id} at ${r.s.toFixed(1)}`).toBe('top')
          if (wasRoad && !ev.some((e) => e.kind === 'land')) {
            // Frame to frame: about the speed's distance (riding a tip as a tube opens can sweep you a little faster),
            // never a jump across the weld, to the other wall or onto the outside, and the up turning smoothly.
            expect(Math.hypot(r.at[0] - was[0], r.at[1] - was[1], r.at[2] - was[2]), `${q.def.id} at ${r.s.toFixed(1)}`).toBeLessThan(v * DT * 1.6 + 0.05)
            const a = angle(up, r.up)
            expect(a).toBeLessThan(0.5)
            round += a
          }
        } else wasRoad = false
        if (r.mode === 'road') wasRoad = true
        if (r.mode === 'road' && r.piece !== pl.index && round < Math.PI / 2) on = false
        was = [...r.at]; up = [...r.up]
        if (r.mode === 'air') break
      }
      // Round the tube, not held at its foot: it turned the bike well over (or rode on out of it first).
      if (on) expect(round).toBeGreaterThan(Math.PI / 2)
    })
  }
})

describe('THE DROP', () => {
  const d0 = on('glassworks', 'DROP/0'), d1 = on('glassworks', 'DROP/1')
  const round = Math.PI * RB
  for (const w of [0, 0.4 * round, -0.4 * round, 0.6 * round, -0.6 * round, 0.97 * round, -0.97 * round]) for (const jump of [0, 25.8]) {
    const where = Math.abs(w) < 1 ? 'the top' : Math.abs(w) > 0.9 * round ? 'underneath' : Math.abs(w) < 0.5 * round ? 'high on the flank' : 'low on the flank'
    it(`off ${where} (${w.toFixed(0)} g round)${jump ? ', jumping at the lip' : ''}: lands on the catch road, the right way up`, () => {
      const o = ride(d0, 150, w, 128, 0, 10, (r) => ({ ...hornet, jump: jump && r.mode === 'road' && st.placed[r.piece] === d0 && d0.L - r.s < 6 ? jump : 0 }), (r) => r.mode === 'road' && r.piece !== d0.index && r.piece !== d1.index)
      const lands = o.events.filter((e) => e.kind === 'land')
      expect(o.events.map((e) => e.kind)).not.toContain('lost')
      expect(lands.length).toBe(1)
      expect(lands[0].piece).toBe(d1.index)
      // Righted in the air: upright on landing.
      expect(o.landUp![1]).toBeGreaterThan(Math.cos(15 * DEG))
      // And rides the catch road on round into THE BARREL, hands off, the guard rail holding it on the funnel.
      expect(o.faces.has('under')).toBe(false)
      expect(o.pieces.has('BARREL')).toBe(true)
    })
  }
})

describe('air righting (the Hornet: after 0.2 s, at most 180 degrees a second, eased)', () => {
  const d0 = on('glassworks', 'DROP/0')
  /** How far the up rolled about the nose between two frames in the air (the nose pitching with the flight is not a roll). */
  function rolls(o: { airUps: number[][]; airFwds: number[][] }): number[] {
    const out: number[] = []
    for (let i = 1; i < o.airUps.length; i++) {
      const f = o.airFwds[i], u = o.airUps[i - 1], d = u[0] * f[0] + u[1] * f[1] + u[2] * f[2]
      const p = [u[0] - f[0] * d, u[1] - f[1] * d, u[2] - f[2] * d], l = Math.hypot(p[0], p[1], p[2])
      out.push(angle([p[0] / l, p[1] / l, p[2] / l], o.airUps[i]))
    }
    return out
  }
  const under = 0.97 * Math.PI * RB
  it('holds the up it left with for the first 0.2 s, then rolls toward the road below no faster than 180 degrees a second', () => {
    const o = ride(d0, 150, under, 128, 0, 6, () => ({ ...hornet }), (r) => r.mode === 'road' && r.piece !== d0.index)
    const roll = rolls(o)
    expect(roll.length).toBeGreaterThan(20)
    roll.forEach((a, i) => {
      expect(a).toBeLessThanOrEqual(180 * DEG * DT * 1.001)
      if (i < 0.2 / DT - 1) expect(a).toBeLessThan(1e-6)
    })
    // Eased: it slows as it comes upright (the last frames roll less than the fastest).
    expect(roll[roll.length - 1]).toBeLessThan(Math.max(...roll) * 0.5)
    // Upside down when it left; coming upright all the way down (about 1.2 s in the air from under the barrel: at the
    // ruled 180 degrees a second, eased, some 145 degrees round before it lands, the landing taking the rest).
    expect(o.airUps[0][1]).toBeLessThan(-0.9)
    for (let i = Math.ceil(0.25 / DT); i < o.airUps.length; i++) expect(o.airUps[i][1]).toBeGreaterThan(o.airUps[i - 1][1] - 1e-9)
    expect(o.airUps[o.airUps.length - 1][1]).toBeGreaterThan(0.7)
  })
  it('with none set (any other vehicle), keeps the roll it left with all the way down', () => {
    const o = ride(d0, 150, under, 128, 0, 6, () => ({ ...hornet, airRight: undefined }), (r) => r.mode === 'road' && r.piece !== d0.index)
    const roll = rolls(o)
    expect(roll.length).toBeGreaterThan(20)
    for (const a of roll) expect(a).toBeLessThan(1e-6)
  })
})

describe('simulated laps at 128, hands off and steered, on all three', () => {
  function lap(c: Course, how: 'off' | 'middle'): { t: number | null; lost: string } {
    const r = freshRider(), top = 128
    placeRider(st, r, stackGate(st, c), c.def.startS)
    r.v = top
    let t = 0, start: number | null = null
    for (let i = 0; i < 30 * 200; i++) {
      let push = 0
      if (how === 'middle' && r.mode === 'road') push = Math.max(-1, Math.min(1, -8 * (r.psi - Math.max(-0.35, Math.min(0.35, -0.05 * r.w)))))
      const ev = stepRider(st, index, r, DT, { target: top, accel: (HORNET.accel * top) / HORNET.burn, decel: (HORNET.decel * top) / HORNET.burn, yawRate: steerRate(push, r.v, g), push, laneOn: true, laneStrength: g.lane!.strength, top, rail: g.lane!.rail, jump: 0, airRight: g.airRight }, t)
      t += DT
      for (const e of ev) {
        if (e.kind === 'lost') return { t: null, lost: `${st.placed[r.piece].def.id} at ${Math.round(r.s)} g` }
        if (e.kind === 'line' && e.line === 'start' && e.forward && st.placed[e.piece].course === c.def.id) { if (start === null) start = e.at; else return { t: e.at - start, lost: '' } }
      }
    }
    return { t: null, lost: 'no lap' }
  }
  for (const id of ['glassworks', 'meridian', 'gauntlet']) {
    it(`${id}: a steered lap at full speed, near its length over 128, and hands off never faster`, () => {
      const c = course(id), m = lap(c, 'middle'), o = lap(c, 'off')
      console.log(`[lap] ${id}: steered ${m.t?.toFixed(2) ?? m.lost}, hands off ${o.t?.toFixed(2) ?? o.lost}`)
      expect(m.t, m.lost).not.toBeNull()
      expect(m.t!).toBeGreaterThan(c.length / 128 - 0.1)
      expect(m.t!).toBeLessThan(c.length / 128 + 2.5)
      // THE MERIDIAN's hands-off rider goes off at the kicker, as before. THE GLASSWORKS' drifts round the Barrel
      // Bend to its foot, is carried up the tip as the tube opens and comes out across the bank (a tube is never
      // left round its edge onto its other face): it may not come round. THE GAUNTLET's comes round hands off.
      if (id !== 'gauntlet') { if (o.t !== null) expect(o.t).toBeGreaterThan(m.t!) } else {
        expect(o.t, o.lost).not.toBeNull()
        expect(o.t!).toBeGreaterThanOrEqual(m.t! - 0.05)
      }
    })
  }
})
