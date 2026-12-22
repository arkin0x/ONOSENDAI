/** tries.test.ts: what a lock hears of what is played: the end first, nothing twice, and never how near. */
import { describe, expect, it } from 'vitest'
import { Tries } from '../tries'

const TUNE = [72, 76, 74, 81]
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/** A lock whose tries answer only when told to, as a slow phone's do. */
function lock(may: () => boolean = () => true): { tries: Tries<string>; tried: string[]; said: string[]; answer: () => Promise<void>; settle: () => Promise<void> } {
  const tried: string[] = []
  const said: string[] = []
  const held: Array<() => void> = []
  const tries = new Tries<string>(TUNE.length, (n) => new Promise((resolve) => {
    tried.push(n.join(' '))
    held.push(() => resolve(n.join() === TUNE.join() ? 'open' : null))
  }), { opened: (f) => said.push(f), idle: () => said.push('idle') }, may)
  const answer = async (): Promise<void> => { held.shift()?.(); await tick() }
  return { tries, tried, said, answer, settle: async () => { while (held.length > 0) await answer() } }
}
const play = (l: { tries: Tries<string> }, notes: number[]): void => { for (const n of notes) l.tries.note(n) }

describe('playing at a lock', () => {
  it('tries nothing until there are enough notes, then the last ones', async () => {
    const l = lock()
    play(l, TUNE.slice(0, 3))
    expect(l.tried).toEqual([])
    play(l, TUNE.slice(3))
    await l.settle()
    expect(l.said).toEqual(['open'])
  })

  it('a bad start does not matter, and nor does a pause', async () => {
    const l = lock()
    play(l, [71, 71, 89, ...TUNE.slice(0, 2)])
    await l.settle()
    play(l, TUNE.slice(2))
    await l.settle()
    expect(l.said.at(-1)).toBe('open')
  })

  it('played faster than it can try, the melody it ends on is the next one tried', async () => {
    const l = lock()
    play(l, [71, 73, 75, 77, 79, 81, 83, ...TUNE])
    expect(l.tried).toHaveLength(1)
    await l.answer()
    expect(l.tried[1]).toBe(TUNE.join(' '))
    await l.answer()
    expect(l.said).toEqual(['open'])
  })

  it('a melody played right and run past still opens', async () => {
    const l = lock()
    play(l, [71, ...TUNE, 88, 86])
    await l.settle()
    expect(l.said).toEqual(['open'])
  })

  it('one note off or every note off: the same number of tries, the same word', async () => {
    const near = lock(), far = lock()
    play(near, [...TUNE.slice(0, 3), 82])
    play(far, [89, 88, 87, 86])
    await near.settle()
    await far.settle()
    expect(near.tried).toHaveLength(far.tried.length)
    expect(near.said).toEqual(far.said)
    expect(near.said).toEqual(['idle'])
  })

  it('never tries the same notes twice', async () => {
    const l = lock()
    for (let i = 0; i < 6; i++) { play(l, [80]); await l.settle() }
    expect(l.tried).toEqual(['80 80 80 80'])
  })

  it('tries nothing out of reach, and nothing once put away', async () => {
    let here = false
    const l = lock(() => here)
    play(l, TUNE)
    await l.settle()
    expect(l.tried).toEqual([])
    here = true
    play(l, TUNE)
    l.tries.close()
    await l.settle()
    expect(l.said).not.toContain('open')
  })
})
