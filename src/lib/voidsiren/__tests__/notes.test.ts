import { describe, expect, it } from 'vitest'
import { HANG, KEYS, TINES, colourOf, hz, isSharp, keyName, nameOf } from '../notes'
import { TINE_ROW } from '../model'

const ALL = Array.from({ length: TINES }, (_, i) => i)
describe('the notes', () => {
  it('two octaves from C5 to C7: fifteen naturals and ten sharps', () => {
    expect(hz(0)).toBeCloseTo(523.251, 2); expect(hz(12)).toBeCloseTo(1046.502, 2); expect(hz(24)).toBeCloseTo(2093.005, 2)
    expect(ALL.filter((n) => !isSharp(n)).map(nameOf).join('')).toBe('CDEFGABCDEFGABC')
    expect(ALL.filter(isSharp)).toHaveLength(10)
    expect(new Set(ALL.map(colourOf)).size).toBe(TINES)
  })
  it('they hang as a kalimba\'s do: the lowest in the very middle, the naturals higher outward by turns, each sharp beside its own', () => {
    expect([...HANG].sort((a, b) => a - b)).toEqual(ALL)
    expect(HANG[12]).toBe(0)
    const plain = HANG.filter((n) => !isSharp(n)), up = [...plain].sort((a, b) => a - b), side = up.map((n) => Math.sign(plain.indexOf(n) - 7))
    expect(side.slice(1).every((s, i) => i === 0 || s === -side[i])).toBe(true)
    expect(up.map((n) => Math.abs(plain.indexOf(n) - 7))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7])
    for (const n of ALL.filter(isSharp)) expect(Math.abs(HANG.indexOf(n) - HANG.indexOf(n - 1))).toBe(1)
  })
  it('longer is lower among the naturals and among the sharps; a sharp ends a little short of its neighbours', () => {
    for (const some of [ALL.filter(isSharp), ALL.filter((n) => !isSharp(n))]) for (let i = 1; i < some.length; i++) expect(TINE_ROW[some[i]].len).toBeLessThan(TINE_ROW[some[i - 1]].len)
    for (const n of ALL.filter(isSharp)) { const part = TINE_ROW[n].len / TINE_ROW[n - 1].len; expect(part).toBeGreaterThan(0.88); expect(part).toBeLessThan(0.97) }
  })
  it('no two tines touch', () => {
    for (let i = 1; i < TINES; i++) { const a = TINE_ROW[HANG[i - 1]], b = TINE_ROW[HANG[i]]; expect(b.x - a.x - (a.w + b.w) / 2).toBeGreaterThan(0.008) }
  })
  it('the keys play every note, the middle C from either hand', () => {
    expect([...new Set(Object.values(KEYS))].sort((a, b) => a - b)).toEqual(ALL)
    expect(Object.keys(KEYS).filter((k) => KEYS[k] === 12).map(keyName).sort()).toEqual([',', 'Q'])
  })
})
