/**
 * format.test.ts: a melody's bytes, its tag, a song read as one, and the
 * nineteen notes under a hand (DECK-0004 §3.8.7, draft). The test tunes are
 * made up for these tests.
 */
import { describe, expect, it } from 'vitest'
import { bytesToHex, hexToBytes } from '../../events'
import { HIGHEST, LOWEST, deriveMelodyKey, isMelody, melodyAskOf, melodyInputs, melodyLockOf, melodyTag, songMelody } from '../format'
import { melodyLock, newMelodyLock } from '../keyClient'
import { NO_SHARP, PADS, noteName, padNote, padOf, sharpDown, sharpOn, sharpPlayed, sharpUp, shiftUp } from '../keys'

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

  it('takes 3 to 16 whole notes from B4 to F6 and nothing else', () => {
    expect(isMelody([71, 80, 89])).toBe(true)
    expect(isMelody(Array(16).fill(80))).toBe(true)
    for (const bad of [[], [80, 80], Array(17).fill(80), [70, 80, 80], [80, 80, 90], [80, 80, 80.5], [80, 80, NaN]]) expect(isMelody(bad)).toBe(false)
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
    expect(songMelody(song(['note', '71', '1'], ['note', '89', '0.5'], ['note', '73', '4']))).toEqual([71, 89, 73])
  })
  it('is no melody with a note out of range, too few or too many', () => {
    expect(songMelody(song(['note', '71', '1'], ['note', '90', '1'], ['note', '73', '1']))).toBeNull()
    expect(songMelody(song(['note', '71', '1']))).toBeNull()
    expect(songMelody(song(...Array.from({ length: 17 }, () => ['note', '80', '1'])))).toBeNull()
    expect(songMelody({ ...song(['note', '71', '1'], ['note', '72', '1'], ['note', '73', '1']), kind: 1 })).toBeNull()
  })
})

describe('the notes under a hand', () => {
  it('reach all nineteen, each on one pad with or without the sharp', () => {
    const reached = new Set(PADS.flatMap((p) => [padNote(p, false), padNote(p, true)]).filter((n) => n !== null))
    expect([...reached].sort((a, b) => a - b)).toEqual(Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => LOWEST + i))
    for (let n = LOWEST; n <= HIGHEST; n++) { const { pad, sharp } = padOf(n); expect(padNote(PADS[pad], sharp)).toBe(n) }
    // E sharp is F, B sharp is C, and there is no F sharp 6.
    expect(padNote(PADS[3], true)).toBe(PADS[4].midi)
    expect(padNote(PADS[7], true)).toBe(PADS[8].midi)
    expect(padNote(PADS[11], true)).toBeNull()
    expect([71, 73, 89].map(noteName)).toEqual(['B4', 'C♯5', 'F6'])
  })

  it('the sharp raises one note when tapped, every note while held, and none when tapped twice', () => {
    const tapped = sharpUp(sharpDown(NO_SHARP))
    expect(sharpOn(tapped)).toBe(true)
    expect(sharpOn(sharpPlayed(tapped))).toBe(false)
    expect(sharpOn(sharpUp(sharpDown(tapped)))).toBe(false)
    const held = sharpPlayed(sharpPlayed(sharpDown(NO_SHARP)))
    expect(sharpOn(held)).toBe(true)
    expect(sharpOn(sharpUp(held))).toBe(false)
    // Shift, held and let go with nothing played, leaves nothing on.
    expect(sharpOn(shiftUp(sharpDown(NO_SHARP)))).toBe(false)
  })
})
