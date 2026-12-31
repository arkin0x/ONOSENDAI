/** savedMelodies.test.ts: the record of melodies saved from playing the Voidsiren for fun (lib/melody/savedMelodies.ts). */

import { describe, expect, it } from 'vitest'
import {
  MAX_GAP_KEPT_MS, MAX_RECORD_CHARS, MAX_TITLE_CHARS, cleanTitle, knownMelody, MAX_SAVED_MELODIES, MAX_SAVED_NOTES, MAX_TOMBSTONES, decodeRecord, emptyRecord, encodeRecord, fitRecord,
  melodiesOf, melodyFromPlay, melodyTimes, mergeRecords, newMelodyId, readRecord, sameRecord, validMelody, type SavedMelodiesRecord, type SavedMelody,
} from '../savedMelodies'
import { HIGHEST, LOWEST, MAX_NOTES, isMelody } from '../format'

const id = (n: number): string => n.toString(16).padStart(16, '0')
const melody = (n: number, notes = [72, 76, 79], at = 1_000 + n): SavedMelody => ({ id: id(n), notes, gaps: notes.slice(1).map(() => 300), at })
const rec = (ms: SavedMelody[], gone: Record<string, number> = {}): SavedMelodiesRecord => ({ melodies: Object.fromEntries(ms.map((m) => [m.id, m])), gone })

describe('one melody', () => {
  it('is its notes, the time between them as played and when it was saved; no more notes than a melody lock takes', () => {
    const played = [72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89, 91, 93, 95, 96, 72, 74, 76].map((midi, i) => ({ midi, ms: 1000 + i * 250 }))
    const m = melodyFromPlay(played, 1_766_620_800, id(1))!
    expect(m).toEqual({ id: id(1), notes: played.slice(0, MAX_SAVED_NOTES).map((p) => p.midi), gaps: new Array(MAX_SAVED_NOTES - 1).fill(250), at: 1_766_620_800 })
    expect(MAX_SAVED_NOTES).toBe(MAX_NOTES)
    expect(isMelody(m.notes)).toBe(true)
    expect(Object.keys(m).sort()).toEqual(['at', 'gaps', 'id', 'notes'])
  })
  it('keeps a strum\'s few ms and a long pause as the longest kept; one note is a melody too, none is not', () => {
    const m = melodyFromPlay([{ midi: 72, ms: 0 }, { midi: 76, ms: 12.6 }, { midi: 79, ms: 9_000 }], 5)!
    expect(m.gaps).toEqual([13, MAX_GAP_KEPT_MS])
    expect(melodyTimes(m)).toEqual([0, 13, 13 + MAX_GAP_KEPT_MS])
    expect(melodyFromPlay([{ midi: 90, ms: 0 }], 5)!.notes).toEqual([90])
    expect(melodyFromPlay([], 5)).toBeNull()
  })
  it('is dropped as read when anything in it is off, alone', () => {
    expect(validMelody(melody(1))).toEqual(melody(1))
    for (const bad of [
      { ...melody(1), id: 'xyz' }, { ...melody(1), notes: [] }, { ...melody(1), notes: [LOWEST - 1, 76, 79] }, { ...melody(1), notes: [72, 76, HIGHEST + 1] },
      { ...melody(1), gaps: [300] }, { ...melody(1), gaps: [300, MAX_GAP_KEPT_MS + 1] }, { ...melody(1), gaps: [300, 1.5] }, { ...melody(1), at: -1 },
      { ...melody(1), notes: new Array(MAX_SAVED_NOTES + 1).fill(72), gaps: new Array(MAX_SAVED_NOTES).fill(1) },
    ]) expect(validMelody(bad)).toBeNull()
    const read = readRecord({ melodies: [melody(1), { ...melody(2), notes: [1] }], gone: [[id(3), 9], ['no', 9]] })
    expect(Object.keys(read.melodies)).toEqual([id(1)])
    expect(read.gone).toEqual({ [id(3)]: 9 })
  })
  it('a fresh id each time', () => {
    const ids = new Set(Array.from({ length: 50 }, newMelodyId))
    expect(ids.size).toBe(50)
    for (const x of ids) expect(x).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('its title', () => {
  it('is kept on one line, spaces run together, no longer than its most; a title that does not read is left off, the melody kept', () => {
    expect(cleanTitle('  Night\n  Drive\t ')).toBe('Night Drive')
    expect(cleanTitle('')).toBe('')
    expect(Array.from(cleanTitle('🎵'.repeat(60)))).toHaveLength(MAX_TITLE_CHARS)
    expect(validMelody({ ...melody(1), title: 'Wind Chest', titledAt: 5 })).toEqual({ ...melody(1), title: 'Wind Chest', titledAt: 5 })
    expect(validMelody({ ...melody(1), title: 'two\nlines' })).toEqual(melody(1))
    expect(validMelody({ ...melody(1), title: 'x'.repeat(MAX_TITLE_CHARS + 1) })).toEqual(melody(1))
  })
  it('titled on two devices, the last title wins on both', () => {
    const a = rec([{ ...melody(1), title: 'First', titledAt: 10 }])
    const b = rec([{ ...melody(1), title: 'Second', titledAt: 20 }])
    expect(mergeRecords(a, b).melodies[id(1)].title).toBe('Second')
    expect(mergeRecords(b, a).melodies[id(1)].title).toBe('Second')
    const off = rec([{ ...melody(1), titledAt: 30 }])
    expect(mergeRecords(b, off).melodies[id(1)].title).toBeUndefined()
  })
})

describe('a melody played again', () => {
  const list = [melody(1, [72, 76, 79], 10), { ...melody(2, [72, 76, 79], 5), title: 'Wind Chest' }, melody(3, [72, 76], 20)]
  it('is the saved one with all of its notes in order, nothing more; a titled one first', () => {
    expect(knownMelody(list, [72, 76, 79])?.id).toBe(id(2))
    expect(knownMelody(list, [72, 76])?.id).toBe(id(3))
    expect(knownMelody(list, [72])).toBeNull()
    expect(knownMelody(list, [72, 76, 79, 81])).toBeNull()
    expect(knownMelody(list, [72, 79, 76])).toBeNull()
    expect(knownMelody([melody(1, [72, 76, 79], 10), melody(4, [72, 76, 79], 30)], [72, 76, 79])?.id).toBe(id(4))
  })
})

describe('two copies', () => {
  it('merge by taking both; a deleted one stays deleted whatever the other copy says, in any order', () => {
    const a = rec([melody(1), melody(2)])
    const b = rec([melody(3)], { [id(2)]: 2_000 })
    const ab = mergeRecords(a, b)
    expect(melodiesOf(ab).map((m) => m.id)).toEqual([id(3), id(1)])
    expect(ab.gone).toEqual({ [id(2)]: 2_000 })
    expect(sameRecord(ab, mergeRecords(b, a))).toBe(true)
    expect(sameRecord(mergeRecords(ab, a), ab)).toBe(true)
    expect(sameRecord(mergeRecords(mergeRecords(a, b), rec([melody(4)])), mergeRecords(a, mergeRecords(b, rec([melody(4)]))))).toBe(true)
  })
  it('keep the newest tombstones, and none past their age', () => {
    const gone = Object.fromEntries(Array.from({ length: MAX_TOMBSTONES + 20 }, (_, i) => [id(i), 10_000 + i]))
    const out = mergeRecords(rec([], gone), emptyRecord())
    expect(Object.keys(out.gone)).toHaveLength(MAX_TOMBSTONES)
    expect(out.gone[id(0)]).toBeUndefined()
    expect(mergeRecords(rec([], { [id(1)]: 1 }), emptyRecord(), 1 + 401 * 86_400).gone).toEqual({})
  })
})

describe('the record on the relay', () => {
  it('reads back as written', () => {
    const r = rec([melody(1), melody(2, [96, 72])], { [id(9)]: 77 })
    expect(sameRecord(decodeRecord(encodeRecord(r)), r)).toBe(true)
    expect(() => decodeRecord(encodeRecord(r).replace(/^./, 'A'))).toThrow()
  })
  it('the most melodies of the most notes, every pause different, each with the longest title, and the most tombstones fit one event whole', () => {
    let seed = 7
    const rand = (n: number): number => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % n }
    const full = rec(
      Array.from({ length: MAX_SAVED_MELODIES }, (_, i) => ({ id: newMelodyId(), notes: Array.from({ length: MAX_SAVED_NOTES }, () => LOWEST + rand(25)), gaps: Array.from({ length: MAX_SAVED_NOTES - 1 }, () => rand(MAX_GAP_KEPT_MS + 1)), at: 1_766_000_000 + i, title: Array.from({ length: MAX_TITLE_CHARS }, () => String.fromCodePoint(0x1f300 + rand(700))).join(''), titledAt: 1_766_100_000 + rand(1e6) })),
      Object.fromEntries(Array.from({ length: MAX_TOMBSTONES }, () => [newMelodyId(), 1_766_000_000 + rand(1e6)])),
    )
    const f = fitRecord(full)
    expect(f.text.length).toBeLessThanOrEqual(MAX_RECORD_CHARS)
    expect([f.dropped, f.tombstones]).toEqual([0, 0])
  })
  it('a list too long for one event leaves out its oldest tombstones, then its oldest melodies, and says so', () => {
    const many = rec(Array.from({ length: 1200 }, (_, i) => ({ id: newMelodyId(), notes: Array.from({ length: 16 }, (_, k) => LOWEST + ((i * 7 + k * 5) % 25)), gaps: Array.from({ length: 15 }, (_, k) => (i * 31 + k * 977) % 4001), at: 1_000 + i })), { [id(1)]: 5 })
    const f = fitRecord(many)
    expect(f.text.length).toBeLessThanOrEqual(MAX_RECORD_CHARS)
    expect(f.tombstones).toBe(1)
    expect(f.dropped).toBeGreaterThan(0)
    const kept = decodeRecord(f.text)
    expect(Math.min(...Object.values(kept.melodies).map((m) => m.at))).toBe(1_000 + f.dropped)
  })
})
