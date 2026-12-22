/** Where the pieces lie in one buffer (terrain/room.ts). */
import { expect, it } from 'vitest'
import { Room } from '../room'

it('no two pieces ever overlap, whatever comes and goes, and gaps are filled again', () => {
  let seed = 5
  const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
  const room = new Room()
  const held: Array<{ start: number; count: number }> = []
  let most = 0, sum = 0
  for (let i = 0; i < 4000; i++) {
    if (held.length > 60 || (held.length && rnd() < 0.45)) { const [p] = held.splice(Math.floor(rnd() * held.length), 1); room.give(p.start, p.count); sum -= p.count }
    else { const count = 1 + Math.floor(rnd() * 400); held.push({ start: room.take(count), count }); sum += count }
    most = Math.max(most, sum)
    expect(room.used - room.dead).toBe(sum)
    const by = [...held, ...room.gaps].sort((a, b) => a.start - b.start)
    let at = 0, whole = true
    for (const p of by) { whole &&= p.start === at; at += p.count }
    expect([whole, at]).toEqual([true, room.used])
  }
  // It never grows to much more than it held at its fullest.
  expect(room.used).toBeLessThan(2 * most)
})

it('a copy changes nothing of the first', () => {
  const room = new Room()
  room.take(10); room.take(10); room.give(0, 10)
  const c = room.copy()
  c.take(4)
  expect(room.gaps).toEqual([{ start: 0, count: 10 }])
  expect(c.gaps).toEqual([{ start: 4, count: 6 }])
})

it('says whether a piece fits before the end, as taking it then shows', () => {
  let seed = 9
  const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
  const room = new Room(), held: Array<{ start: number; count: number }> = []
  let refused = 0
  for (let i = 0; i < 3000; i++) {
    if (held.length && rnd() < 0.4) { const [p] = held.splice(Math.floor(rnd() * held.length), 1); room.give(p.start, p.count); continue }
    const count = 1 + Math.floor(rnd() * 400), fits = room.fits(count, 5000), start = room.copy().take(count)
    expect(start + count <= 5000).toBe(fits)
    if (fits) held.push({ start: room.take(count), count }); else refused++
    expect(room.used).toBeLessThanOrEqual(5000)
  }
  expect(refused).toBeGreaterThan(50)
})
