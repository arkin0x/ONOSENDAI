/**
 * hornetVoice.test.ts - the Cyber Hornet's one-shots (hornetVoice.ts): which frame calls for which, and that each has
 * its file in public/audio/hornet with its credits there and its Mixkit exclusion in NOTICE.md.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AIR_MIN_S, HORNET_TURBINE, shotsFor, spoolStep, type HornetShot } from '../hornetVoice'
import { groundAir } from '../../flight'

const idle = { accel: 0, fans: 0, air: false, airS: 0 }
const now = (o: Partial<{ accel: number; fans: number; air: boolean; leapt: boolean }>) => ({ accel: 0, fans: 0, air: false, leapt: false, ...o })

describe('which frame calls for which one-shot', () => {
  it('ACCEL pressed and let go; the fans opening and folding', () => {
    expect(shotsFor(idle, now({ accel: 0.6 }), 0.016).shots).toEqual(['accelPress'])
    expect(shotsFor({ ...idle, accel: 0.6 }, now({ accel: 0.4 }), 0.016).shots).toEqual([])
    expect(shotsFor(idle, now({ fans: 0.01 }), 0.016).shots).toEqual(['fansOpen'])
    expect(shotsFor({ ...idle, fans: 0.3 }, now({ fans: 0 }), 0.016).shots).toEqual(['fansFold'])
    expect(shotsFor({ ...idle, accel: 0.6, fans: 0.3 }, now({ accel: 0.7, fans: 0.4 }), 0.016).shots).toEqual([])
  })

  it('a jump is heard as it leaves; off a ledge, no jump; the landing only after time enough in the air', () => {
    expect(shotsFor(idle, now({ air: true, leapt: true }), 0.016).shots).toEqual(['jump'])
    expect(shotsFor(idle, now({ air: true }), 0.016).shots).toEqual([])
    let was = idle
    let heard: HornetShot[] = []
    for (let t = 0; t < 0.5; t += 0.016) { const r = shotsFor(was, now({ air: true, leapt: true }), 0.016); heard.push(...r.shots); was = r.next }
    heard.push(...shotsFor(was, now({}), 0.016).shots)
    expect(heard).toEqual(['jump', 'land'])
    // A step down: a moment off the ground, no landing.
    was = idle
    heard = []
    for (let t = 0; t < AIR_MIN_S / 2; t += 0.016) { const r = shotsFor(was, now({ air: true }), 0.016); heard.push(...r.shots); was = r.next }
    heard.push(...shotsFor(was, now({}), 0.016).shots)
    expect(heard).toEqual([])
  })
})

describe('the files', () => {
  const credits = readFileSync('public/audio/hornet/CREDITS.md', 'utf8')
  const notice = readFileSync('NOTICE.md', 'utf8')
  it('every one-shot has its file, is credited, and the folder is excluded in NOTICE.md', () => {
    const shots = Object.values(HORNET_TURBINE.shots)
    expect(shots).toHaveLength(6)
    for (const s of shots) {
      const name = s!.file.split('/').pop()!
      expect(existsSync(`public${s!.file}`)).toBe(true)
      expect(credits).toContain(name)
    }
    expect(notice).toContain('`public/audio/hornet/`')
    expect(notice).toContain('public/audio/hornet/CREDITS.md')
    for (const n of ['2608', '1811', '2857', '2858', '2853', '2604', '201', '818298', '668118', '524908', '491407']) expect(credits).toContain(`| ${n} |`)
  })
})

describe('one takeoff, one jump sound (owner, 2026-12-31: holding JUMP up a ramp played it again mid-air)', () => {
  it('the bike leaps off the course while the walker under it hops, lands and hops again on a held JUMP: one jump, one landing', () => {
    // The walker's own falls, frame by frame: up 0.4 s, down 0.1 s on the deck, up again (the held JUMP), and so on.
    const walker = (t: number) => (t % 0.5 < 0.4 ? { rose: true, v0: 5 } : null)
    const carrier = { on: true, air: false, leapt: false }
    const heard: HornetShot[] = []
    let was = { ...idle }
    for (let t = 0; t < 3; t += 0.016) {
      // The bike: on the ramp till 0.2 s, JUMP at its top, in the air to 2.2 s, then down.
      carrier.air = t >= 0.2 && t < 2.2
      carrier.leapt = carrier.air
      const a = groundAir(walker(t), carrier)
      const r = shotsFor(was, now({ air: a.air, leapt: a.leapt }), 0.016)
      heard.push(...r.shots); was = r.next
    }
    expect(heard).toEqual(['jump', 'land'])
  })

  it('with no carrier the walk fall is the air, as before', () => {
    const off = { on: false, air: false, leapt: false }
    expect(groundAir(null, off)).toEqual({ air: false, leapt: false })
    expect(groundAir({ rose: true, v0: 5 }, off)).toEqual({ air: true, leapt: true })
    expect(groundAir({ v0: -1 }, off)).toEqual({ air: true, leapt: false })
    // A carrier off the ground by a lip, not a jump: no jump sound.
    expect(groundAir({ rose: true, v0: 5 }, { on: true, air: true, leapt: false })).toEqual({ air: true, leapt: false })
  })
})

describe('ACCEL (owner, 2026-12-31: "maybe remove that sound for now")', () => {
  it('its press one-shot is off, its file kept', () => {
    expect(HORNET_TURBINE.shots.accelPress?.off).toBe(true)
    expect(existsSync(`public${HORNET_TURBINE.shots.accelPress!.file}`)).toBe(true)
  })
  it('the loop spools up while it is held and back down when let go', () => {
    let a = 0
    for (let i = 0; i < 30; i++) a = spoolStep(a, true, 0.016, HORNET_TURBINE)
    expect(a).toBeGreaterThan(0.95)
    for (let i = 0; i < 60; i++) a = spoolStep(a, false, 0.016, HORNET_TURBINE)
    expect(a).toBeLessThan(0.1)
    expect(HORNET_TURBINE.spool!.cutoff).toBeGreaterThan(0.5)
  })
})

describe('the start on getting on (owner, 2026-12-31)', () => {
  it('is its own one-shot, played on entering the seat only: no frame of the ride ever calls for it', () => {
    expect(HORNET_TURBINE.shots.start?.file).toBe('/audio/hornet/engine-start.mp3')
    let was = { ...idle }
    const heard: HornetShot[] = []
    for (let t = 0; t < 3; t += 0.016) { const r = shotsFor(was, now({ accel: t > 1 ? 1 : 0, fans: t > 2 ? 0.5 : 0, air: t > 1.5 && t < 1.8, leapt: true }), 0.016); heard.push(...r.shots); was = r.next }
    expect(heard).not.toContain('start')
  })
})
