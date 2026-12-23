/**
 * rhythm.test.ts: the time between a melody's notes, as it lies in what is sealed: always there, always one size,
 * read back exactly or not at all.
 */
import { describe, expect, it } from 'vitest'
import { parseChestPlaintext } from '../../chests'
import { doorSecretOf, roomEntries } from '../../doors'
import { EVEN_MS, rhythmEntry, rhythmIn, rhythmText } from '../rhythm'

const GAPS = [200, 410, 350]

describe('the rhythm', () => {
  it('is fifteen whole numbers after its name, within bounds, none past the last note', () => {
    expect(rhythmEntry(4, GAPS)).toEqual(['rhythm', 200, 410, 350, ...Array(12).fill(0)])
    expect(rhythmEntry(4, [12, 5000, 333.4])).toEqual(['rhythm', 90, 1200, 333, ...Array(12).fill(0)])
    // Nothing better known, or not that many: even steps.
    for (const none of [undefined, null, [], [200], [200, NaN, 100]]) expect(rhythmEntry(4, none)).toEqual(['rhythm', EVEN_MS, EVEN_MS, EVEN_MS, ...Array(12).fill(0)])
    expect(rhythmEntry(16, Array(15).fill(1200))).toHaveLength(16)
  })

  it('takes the same room whatever it says, and reads back beside what is inside', () => {
    const inside = [{ kind: 1, content: 'x' }]
    const texts = [rhythmEntry(3), rhythmEntry(3, [90, 1200]), rhythmEntry(16, Array(15).fill(1200)), rhythmEntry(16)].map((r) => rhythmText(inside, r))
    expect(new Set(texts.map((t) => t.length)).size).toBe(1)
    expect(rhythmIn(JSON.parse(texts[1]), 3)).toEqual([90, 1200])
    expect(JSON.parse(rhythmText(inside, rhythmEntry(4, GAPS)))).toEqual([...inside, rhythmEntry(4, GAPS)])
  })

  it('is skipped by who reads what is inside, a chest and a door', () => {
    const thing = { kind: 1, content: 'x', tags: [] }
    expect(parseChestPlaintext(rhythmText([thing], rhythmEntry(4, GAPS)))).toEqual([thing])
    const secret = 'ab'.repeat(32)
    expect(doorSecretOf(rhythmText(roomEntries(secret), rhythmEntry(4, GAPS)))).toBe(secret)
  })

  it('damaged, there twice, too short for its notes or not there at all: none', () => {
    const good = rhythmEntry(4, GAPS)
    for (const list of [null, {}, [], [good, good], [good.slice(0, -1)], [[...good, 1]], [['rhythm', '200', ...good.slice(2)]], [['rhythm', 200.5, ...good.slice(2)]], [['rhythm', -1, ...good.slice(2)]], [['rhythm', 1e9, ...good.slice(2)]]]) expect(rhythmIn(list, 4)).toBeNull()
    expect(rhythmIn([good], 5)).toBeNull()
    expect(rhythmIn([good], 4)).toEqual(GAPS)
    // Out of bounds, but numbers: played within them.
    expect(rhythmIn([['rhythm', 5, 5000, 350, ...Array(12).fill(0)]], 4)).toEqual([90, 1200, 350])
  })
})
