/**
 * turning.test.ts - APSIS's and NOCTURNE's turn (hover/profile.ts TURN; owner, 2027-01-01, after riding both: "when I
 * try to turn, it starts out fine and then a split second later I'm hooking way too hard to the side. Smooth out these
 * turning curves a lot; we'd never need to turn that sharp"). The steering of a seat held, on the keys and a thumb, at 128
 * and 256 (turnSim.ts), and a steady driver round THE TIDEWAY and WRACKLINE's turns (lapSim.ts). UNDERTOW as it was.
 * Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { hoverTuneOf } from '../profile'
import { holdTurn } from './turnSim'
import { lapSim, TIDEWAY_DEF, WRACKLINE_TURNS } from './lapSim'

/** WRACKLINE's 256 corner at `v` g/s, degrees a second. */
const wrackDeg = (v: number): number => (v / 256) * (180 / Math.PI)
/**
 * The speed each takes that corner at: NOCTURNE flat out; APSIS, its steering 20% weaker since 2027-01-02 (hover/
 * handling.ts), lifts to about 210 with AUTO AIRBRAKE full out (lapSim.ts: 256 before, at 254 with the same airbrake).
 */
const CORNER_V: Record<string, number> = { apsis: 208, nocturne: 256 }

describe('the turn of APSIS and NOCTURNE', () => {
  for (const id of ['apsis', 'nocturne']) {
    const most = hoverTuneOf(id)!.turn!.mostDeg
    it(`${id}: never sharper than its most, yet enough for WRACKLINE's tightest corner at the speed it takes it`, () => {
      for (const v of [128, 256]) for (const input of ['keys', 'thumb'] as const) {
        const r = holdTurn(id, input, 1, v)
        expect(Math.max(...r.yaw.map(Math.abs)), `${input} ${v}`).toBeLessThanOrEqual(most + 1e-6)
      }
      for (const v of [128, CORNER_V[id]]) for (const input of ['keys', 'thumb'] as const) {
        const end = Math.abs(holdTurn(id, input, 1, v).yaw.at(-1)!)
        expect(end, `${input} ${v}`).toBeGreaterThan(0.9 * wrackDeg(v))
      }
    })
    it(`${id}: turns in smoothly and never hooks: it only grows, never past where it settles, and never jumps`, () => {
      for (const v of [128, 256]) for (const [input, share] of [['keys', 1], ['thumb', 1], ['thumb', 0.5]] as const) {
        const r = holdTurn(id, input, share, v)
        const end = Math.abs(r.yaw[r.yaw.length - 1])
        let was = 0, mostStep = 0
        for (const y of r.yaw.map(Math.abs)) {
          expect(y, `${input} ${share} ${v}`).toBeGreaterThanOrEqual(was - 1e-9)
          expect(y, `${input} ${share} ${v}`).toBeLessThanOrEqual(end * 1.001 + 1e-9)
          mostStep = Math.max(mostStep, y - was)
          was = y
        }
        // The steepest a frame adds: no late kick (the airbrake the steering opens, the slide catching up).
        expect(mostStep * 60, `${input} ${share} ${v}`).toBeLessThan(300)
      }
    })
    it(`${id}: the last of the stick adds a little, never a lurch (full against half under two to one)`, () => {
      for (const v of [128, 256]) {
        const full = Math.abs(holdTurn(id, 'thumb', 1, v).yaw.at(-1)!), half = Math.abs(holdTurn(id, 'thumb', 0.5, v).yaw.at(-1)!)
        expect(full / half, `${v}`).toBeLessThan(2.2)
      }
    })
  }
  it('leaves UNDERTOW as it was', () => {
    expect(hoverTuneOf('undertow')!.turn).toBeUndefined()
  })
})

describe('a steady driver round the courses', () => {
  for (const [name, def] of [['THE TIDEWAY', TIDEWAY_DEF], ['WRACKLINE', WRACKLINE_TURNS]] as const) for (const id of ['apsis', 'nocturne']) for (const airbrake of ['auto', 'keys'] as const) {
    // Walls ride free now (undertow/tune.ts scrape, owner 2027-01-01): a steady line never touches a piece's edge, and
    // never lives on the curl either (the sim's driver aims for the middle; this catches a turn that runs it wide).
    // With AUTO AIRBRAKE (a touch screen's default) and with the airbrakes by hand on Q and E (a desktop's).
    it(`${id} finishes ${name}, never lost, never on an edge (${airbrake} airbrakes)`, () => {
      const lap = lapSim(id, def, { airbrake })
      expect(lap.finished).toBe(true)
      expect(lap.lost).toBe(0)
      expect(lap.air).toBe(0)
      expect(lap.edgeShare).toBe(0)
      expect(lap.curlShare).toBeLessThan(0.2)
      expect(lap.mostYaw).toBeLessThanOrEqual(hoverTuneOf(id)!.turn!.mostDeg + 1e-6)
    })
  }
})
