/**
 * hornetVoice.test.ts - the Cyber Hornet's one-shots (hornetVoice.ts): which frame calls for which, and that each has
 * its file in public/audio/hornet with its credits there and its Mixkit exclusion in NOTICE.md.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AIR_MIN_S, HORNET_TURBINE, shotsFor, type HornetShot } from '../hornetVoice'

const idle = { accel: 0, fans: 0, air: false, airS: 0 }
const now = (o: Partial<{ accel: number; fans: number; air: boolean; leapt: boolean }>) => ({ accel: 0, fans: 0, air: false, leapt: false, ...o })

describe('which frame calls for which one-shot', () => {
  it('ACCEL pressed and let go; the fans opening and folding', () => {
    expect(shotsFor(idle, now({ accel: 0.6 }), 0.016).shots).toEqual(['accelPress'])
    expect(shotsFor({ ...idle, accel: 0.6 }, now({ accel: 0.4 }), 0.016).shots).toEqual(['accelRelease'])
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
    for (const n of ['2608', '1811', '2857', '2858', '2853', '2604', '201']) expect(credits).toContain(`| ${n} |`)
  })
})
