/**
 * format.test.ts: a melody's bytes, its tag, a song read as one, and its
 * notes' names (DECK-0004 §3.8.7, draft). The test tunes are
 * made up for these tests.
 */
import { describe, expect, it } from 'vitest'
import { bytesToHex, hexToBytes } from '../../events'
import { HIGHEST, LOWEST, deriveMelodyKey, isMelody, makesKey, melodyAskOf, melodyInputs, melodyLockOf, melodyTag, songMelody } from '../format'
import { melodyLock, newMelodyLock } from '../keyClient'
import { noteColour, noteName } from '../keys'
import { LOWEST as TINE, TINES, colourOf } from '../../voidsiren/notes'

const LOCK = 'a'.repeat(64)
const SALT = '22'.repeat(16)
const PLACE = hexToBytes('11'.repeat(32))

describe('the melody key', () => {
  it('is the plan’s first value: the lowest note, the highest and two sharps', async () => {
    const { password, salt } = melodyInputs([71, 74, 78, 81, 89, 80, 83, 77], PLACE, SALT)
    expect(bytesToHex(password)).toBe('474a4e515950534d')
    expect(salt).toHaveLength(19 + 32 + 16)
    const key = await deriveMelodyKey(password, salt)
    expect(bytesToHex(key)).toBe('f16bfe5962519ada11fe3320e37290f51048dd963851b06717c5726f48c26455')
    expect(melodyLockOf(key)).toMatchObject({ secretHex: '271d5e12912ffa7f302d0f801c2617e70ee9c23f367ddc3750f2b656499bec29', pubkey: 'a419ea586fae224f6363397c6d43750acadfe24375fc296c959ed2f156598f68' })
  })

  it('is the spec draft’s other values, made with none of this code: another salt, another place, the shortest and the longest', async () => {
    const A = [71, 74, 78, 81, 89, 80, 83, 77]
    const long = [72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89, 85, 82, 80, 75, 71]
    for (const [notes, place, salt, lock] of [
      [A, '11', '23', 'a7ae885f0e02ae2fb5ca8bb4afeebf1799ed2f1da31945a92e0652041e9023d4'],
      [A, '12', '22', '611ecb5e5d926dc021218105feae10786ea1dd90bccd5ff79bbd1807650cfb55'],
      [[72, 79, 84], '11', '22', '8702080a72156739971e1accf590d1f0850cde99d3e0943f448a12e9ca473325'],
      [long, '11', '22', '8e8181779fcdf568129ebc76a3c41005adb979de9d2f9ed25424178c06e9881d'],
    ] as const) expect((await melodyLock(notes, hexToBytes(place.repeat(32)), salt.repeat(16)))!.lock.pubkey).toBe(lock)
  })

  it('is another at another place, with another salt, in another order, or one note off', async () => {
    const tune = [72, 76, 73]
    const base = (await melodyLock(tune, PLACE, SALT))!.lock.pubkey
    expect((await melodyLock([...tune], PLACE, SALT))!.lock.pubkey).toBe(base)
    for (const [notes, place, salt] of [[tune, hexToBytes('12'.repeat(32)), SALT], [tune, PLACE, '23'.repeat(16)], [[76, 72, 73], PLACE, SALT], [[72, 76, 74], PLACE, SALT]] as const) {
      expect((await melodyLock(notes, place, salt))!.lock.pubkey).not.toBe(base)
    }
    const [a, b] = [await newMelodyLock(tune, PLACE), await newMelodyLock(tune, PLACE)]
    expect(a.salt).not.toBe(b.salt)
    expect(a.lock.pubkey).not.toBe(b.lock.pubkey)
  })

  it('takes 3 to 16 whole notes from C5 to C7 and nothing else', () => {
    expect(isMelody([72, 80, 96])).toBe(true)
    expect(isMelody(Array(16).fill(80))).toBe(true)
    for (const bad of [[], [80, 80], Array(17).fill(80), [71, 80, 80], [80, 80, 97], [80, 80, 80.5], [80, 80, NaN]]) expect(isMelody(bad)).toBe(false)
    // A lock made before with the note below it keeps its key.
    expect(makesKey([71, 80, 80])).toBe(true)
    expect(makesKey([70, 80, 80])).toBe(false)
    expect(() => melodyInputs([80, 80], PLACE, SALT)).toThrow()
  })
})

describe('the tag', () => {
  it('says how many notes and the salt, and reads back beside its lock', () => {
    const tag = melodyTag({ count: 8, salt: SALT })
    expect(tag).toEqual(['melody', '1', '8', SALT])
    expect(melodyAskOf([['lock', LOCK], tag], LOCK)).toEqual({ count: 8, salt: SALT, lock: LOCK })
  })

  it('asks for nothing when malformed, of another version, or written twice', () => {
    for (const bad of [['melody'], ['melody', '2', '8', SALT], ['melody', '1', '2', SALT], ['melody', '1', '17', SALT], ['melody', '1', '08', SALT], ['melody', '1', '8', SALT.slice(2)], ['melody', '1', '8', SALT.replace(/2/g, 'G')], ['melody', '1', '8', 'AB'.repeat(16)]]) expect(melodyAskOf([bad], LOCK)).toBeNull()
    expect(melodyAskOf([melodyTag({ count: 8, salt: SALT }), melodyTag({ count: 8, salt: SALT })], LOCK)).toBeNull()
  })
})

describe('a song', () => {
  const song = (...notes: string[][]): { kind: number; tags: string[][] } => ({ kind: 1853, tags: [...notes, ['bpm', '100'], ['title', 'a made up one']] })
  it('is its pitches in order, whatever its rhythm', () => {
    expect(songMelody(song(['note', '72', '1'], ['note', '96', '0.5'], ['note', '73', '4']))).toEqual([72, 96, 73])
  })
  it('is no melody with a note out of range, too few or too many', () => {
    expect(songMelody(song(['note', '71', '1'], ['note', '80', '1'], ['note', '73', '1']))).toBeNull()
    expect(songMelody(song(['note', '72', '1'], ['note', '97', '1'], ['note', '73', '1']))).toBeNull()
    expect(songMelody(song(['note', '72', '1']))).toBeNull()
    expect(songMelody(song(...Array.from({ length: 17 }, () => ['note', '80', '1'])))).toBeNull()
    expect(songMelody({ ...song(['note', '74', '1'], ['note', '72', '1'], ['note', '73', '1']), kind: 1 })).toBeNull()
  })
})

describe('its notes', () => {
  it('are the Voidsiren’s twenty-five, named and coloured as they are there', () => {
    expect([LOWEST, HIGHEST]).toEqual([TINE, TINE + TINES - 1])
    expect([72, 73, 96].map(noteName)).toEqual(['C5', 'C♯5', 'C7'])
    for (let n = LOWEST; n <= HIGHEST; n++) expect(noteColour(n)).toBe(colourOf(n - TINE))
  })
})
