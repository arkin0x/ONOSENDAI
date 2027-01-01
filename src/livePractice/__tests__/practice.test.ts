/**
 * practice.test.ts - the practice page's own promises: the course is one
 * whole minute that joins up, both networks play it through the real writer
 * and viewer within the three standing checks, and nothing leaves the page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Position } from '../../lib/space'
import { turnBetween, type Quat } from '../../lib/live/turn'
import { LOOP_MS, PAUSE_FROM_MS, PAUSE_TO_MS, RESPAWN_MS, courseAt, stageClear, type Doing } from '../course'
import { livePracticeAsked } from '../gate'
import { PracticeLink } from '../link'
import { Practice } from '../practice'

const FRAME = 1_000 / 60

describe('the address', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('opens the practice where previews are, and never on the live site', () => {
    const at = (hostname: string, search: string): boolean => { vi.stubGlobal('location', { hostname, search }); return livePracticeAsked() }
    expect(at('localhost', '?live=practice')).toBe(true)
    expect(at('localhost', '?live=1')).toBe(false)
    expect(at('localhost', '')).toBe(false)
    expect(at('www.onosendai.tech', '?live=practice')).toBe(false)
    expect(at('onosendai.tech', '?live=practice')).toBe(false)
  })
})

describe('the course', () => {
  it('is a whole minute with everything in it, and ends where it begins', () => {
    const seen = new Map<Doing, number>()
    let top = 0
    let was = courseAt(0)
    for (let ms = FRAME; ms < LOOP_MS; ms += FRAME) {
      const c = courseAt(ms)
      if (!seen.has(c.doing)) seen.set(c.doing, Math.round(ms))
      const step = Math.hypot(c.x - was.x, c.y - was.y, c.z - was.z)
      if (Math.abs(ms - RESPAWN_MS) > 2 * FRAME) {
        expect(stageClear({ x: (1n << 40n) + 2_048n, y: (1n << 40n) + 64n, z: (1n << 40n) + 4_072n }, was.x, was.y, was.z, c.x, c.y, c.z), `wall at ${ms} ${c.doing} ${[was.x, was.y, was.z, c.x, c.y, c.z].map((v) => v.toFixed(1))}`).toBe(true)
        top = Math.max(top, (step * 1_000) / FRAME)
      }
      was = c
    }
    if (process.env.COURSE) for (let ms = 0; ms < LOOP_MS; ms += 500) { const c = courseAt(ms); console.log(ms, c.doing, c.mode, [c.x, c.y, c.z].map((v) => v.toFixed(1)).join(' '), c.item, JSON.stringify(c.ship)) }
    expect([...seen.keys()].sort()).toEqual(['afterburner', 'changing tools', 'connection paused', 'flying', 'getting in', 'getting out', 'in the air', 'respawn', 'running', 'standing', 'walking'])
    expect(top).toBeGreaterThan(60)
    expect(top).toBeLessThan(66)
    const a = courseAt(LOOP_MS - 1), b = courseAt(0)
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.01)
  })
})

describe('the pretend network', () => {
  it('is the same run for the same seed, and never loses what a relay keeps', () => {
    const run = (): string[] => {
      const l = new PracticeLink<number>(5), out: string[] = []
      l.quality = 'bad'
      for (let i = 0; i < 400; i++) { l.send(i * 1_000, i); l.send(i * 1_000, 1_000 + i, true); l.deliver(i * 1_000, (w, at) => out.push(`${w}@${at.toFixed(1)}`)) }
      l.deliver(1e9, (w, at) => out.push(`${w}@${at.toFixed(1)}`))
      return out
    }
    const got = run()
    expect(run()).toEqual(got)
    const live = got.map((s) => Number(s.split('@')[0])).filter((n) => n < 1_000), kept = got.length - live.length
    expect(kept).toBe(400)
    expect(live.length).toBeGreaterThan(360)
    expect(live.length).toBeLessThan(395)
    expect(live.filter((n, i) => i > 0 && n < live[i - 1]).length).toBeGreaterThan(15)
  })
})

/** Two loops of the practice, held to the three checks for both people. `silences`: how long each stretch lasted in which they were slowed or held still because their connection was paused, ms. */
function through(practice: Practice, ms: number): { shots: number; problems: string[]; slow: number; silences: number[]; off: number[] } {
  const problems: string[] = [], off: number[] = []
  let shots = 0, slow = 0
  const silences: number[] = [], silence = [-1, -1]
  const was = practice.people.map((p) => ({ ...p.viewer.drawn, turn: [...p.viewer.drawn.turn] as Quat }))
  for (let t = 0; t < ms; t += FRAME) {
    practice.step(FRAME)
    practice.people.forEach((p, n) => {
      const a = was[n], b = p.viewer.drawn
      shots++
      const step = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
      const pace = p.viewer.playing.speed
      // How fast they truly went round the moment on show.
      const clock = n ? 1_798_000_041_300 : 1_798_000_000_000
      const at = b.source === 'chain' ? practice.time : p.viewer.playing.time - clock
      let top = 13
      for (let k = -700; k <= 700; k += 20) { const c = p.person.now(at + k), d = p.person.now(at + k + 16); const v = (Math.hypot(d.x - c.x, d.y - c.y, d.z - c.z) / 16) * 1_000; if (v < 200) top = Math.max(top, v) }
      const most = (2 * top * FRAME) / 1_000 + (a.blending || b.blending || b.source === 'chain' ? 1 : 0) + 0.05
      const say = (what: string): void => { problems.push(`${what} at ${(practice.time / 1_000).toFixed(2)} person ${n} ${p.person.now(at).doing} ${b.source}`) }
      if (!b.cut && step > most) say(`pop ${step.toFixed(2)} > ${most.toFixed(2)}`)
      if (!b.cut && turnBetween(a.turn, b.turn) > 30) say(`spun ${turnBetween(a.turn, b.turn).toFixed(0)}`)
      if (!b.cut && !stageClear(b.origin as Position, a.x, a.y, a.z, b.x, b.y, b.z)) say('wall')
      const stands = b.source === 'held' || (b.source === 'live' && pace < 0.5)
      if (!stands) silence[n] = -1
      else if (silence[n] < 0 && p.person.now(practice.time).doing === 'connection paused') silence[n] = silences.push(0) - 1
      if (silence[n] >= 0) silences[silence[n]] += FRAME
      else if (stands) slow++
      if (b.source === 'live') { const c = p.person.now(at); off.push(b.blending ? 0 : Math.hypot(b.x + Number(b.origin.x - (1n << 40n) - 2_048n) - c.x, b.y + Number(b.origin.y - (1n << 40n) - 64n) - c.y, b.z + Number(b.origin.z - (1n << 40n) - 4_072n) - c.z)) }
      Object.assign(a, b, { turn: [...b.turn] })
    })
  }
  return { shots, problems, slow, silences, off }
}

describe('the practice', () => {
  it('on a good network never slows down, and is where they truly were', () => {
    const r = through(new Practice({ seed: 3 }), 2 * LOOP_MS)
    expect(r.problems.slice(0, 10)).toEqual([])
    const sorted = [...r.off].sort((a, b) => a - b)
    if (process.env.COURSE) console.log('good: off by', sorted[Math.floor(sorted.length * 0.5)], sorted[Math.floor(sorted.length * 0.99)], sorted[sorted.length - 1], 'slow frames', r.slow)
    expect(r.slow).toBeLessThan(90)
    // Two people, two loops: four silences of four seconds. In each they stop, stand, and are live again within a second of the next message.
    expect(r.silences).toHaveLength(4)
    for (const ms of r.silences) { expect(ms).toBeGreaterThan(PAUSE_TO_MS - PAUSE_FROM_MS); expect(ms).toBeLessThan(PAUSE_TO_MS - PAUSE_FROM_MS + 1_000) }
    // Rounded pace and chosen points together.
    expect(sorted[Math.floor(sorted.length * 0.99)]).toBeLessThan(1.2)
  })

  it('on a bad one holds to the same checks, on 20 seeds', () => {
    const all: string[] = []
    let slow = 0, shots = 0
    for (let seed = 1; seed <= 20; seed++) {
      const r = through(new Practice({ seed, quality: 'bad' }), LOOP_MS)
      all.push(...r.problems.map((p) => `seed ${seed}: ${p}`))
      slow += r.slow; shots += r.shots
    }
    if (process.env.COURSE) console.log('bad: slowed', slow, 'of', shots)
    expect(all.slice(0, 20)).toEqual([])
  }, 120_000)

  it('37: a whole loop opens no socket and signs nothing', () => {
    // noNetwork.ts fails any test that opens one; the messages are plain text with no signature in them.
    const p = new Practice({ seed: 1 })
    for (let t = 0; t < LOOP_MS; t += FRAME) p.step(FRAME)
    for (const one of p.people) { expect(one.link.sent).toBeGreaterThan(40); expect(one.viewer.drawn.source).toBeDefined() }
  })
})
