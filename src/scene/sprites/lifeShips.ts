/**
 * lifeShips.ts - the Lifeship's generations (ideation/sprite-designs DESIGNS.md, Lifeship): Conway's Life run here, on
 * the CPU and exactly, so the ships drawn are the real ones: the glider and the light, middle and heavy spaceships,
 * four generations each, in a LIFE_W x LIFE_H window, flipped to head along +x. The shader (bodyDesigns.ts life) reads
 * them from one small texture and eases between generations.
 *
 * Look only (DECK-0011 §6).
 */

/** Which ship, from a genome byte: the glider (3) is common, then the light (0), middle (1) and heavy (2) ships. */
export function lifeShip(byte: number): 0 | 1 | 2 | 3 {
  const b = byte & 255
  return b < 160 ? 3 : b < 208 ? 0 : b < 240 ? 1 : 2
}

/** Conway's Life, run here so the ships are the real ones: 4 patterns, 4 generations each, in a 12 by 7 window. */
export const LIFE_W = 12, LIFE_H = 7
export function lifeTexture(): { data: Uint8Array; width: number; height: number; shift: number[][] } {
  const ships = [
    ['.O..O', 'O....', 'O...O', 'OOOO.'],
    ['...O..', '.O...O', 'O.....', 'O....O', 'OOOOO.'],
    ['...OO..', '.O....O', 'O......', 'O.....O', 'OOOOOO.'],
    ['.O.', '..O', 'OOO'],
  ]
  const W = 40, H = 40
  const data = new Uint8Array(LIFE_W * 4 * LIFE_H * 4), shift: number[][] = []
  ships.forEach((rows, pat) => {
    let cells = new Set<string>()
    rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === 'O') cells.add(`${x + 15},${y + 15}`) }))
    const gens: Set<string>[] = [cells]
    for (let g = 0; g < 4; g++) {
      const next = new Set<string>()
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        let n = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && cells.has(`${x + dx},${y + dy}`)) n++
        if (n === 3 || (n === 2 && cells.has(`${x},${y}`))) next.add(`${x},${y}`)
      }
      cells = next; gens.push(cells)
    }
    const box = (s: Set<string>): number[] => { const p = [...s].map((k) => k.split(',').map(Number)); return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] }
    const b0 = box(gens[0]), b4 = box(gens[4])
    const dx = b4[0] - b0[0], dy = b4[1] - b0[1]
    for (const k of gens[0]) { const [x, y] = k.split(',').map(Number); if (!gens[4].has(`${x + dx},${y + dy}`)) throw new Error('not a spaceship: ' + pat) }
    if (gens[0].size !== gens[4].size) throw new Error('not a spaceship: ' + pat)
    shift.push([dx, dy])
    // The window holds generations 0 to 3 where they are; the ship is flipped to head toward +x (and +y for the glider).
    const all = gens.slice(0, 4).map(box)
    const x0 = Math.min(...all.map((b) => b[0])), x1 = Math.max(...all.map((b) => b[2])), y0 = Math.min(...all.map((b) => b[1])), y1 = Math.max(...all.map((b) => b[3]))
    if (x1 - x0 + 1 > LIFE_W || y1 - y0 + 1 > LIFE_H) throw new Error('window too small: ' + pat)
    const ox = Math.floor((LIFE_W - (x1 - x0 + 1)) / 2), oy = Math.floor((LIFE_H - (y1 - y0 + 1)) / 2)
    for (let g = 0; g < 4; g++) for (const k of gens[g]) {
      const [x, y] = k.split(',').map(Number)
      let wx = x - x0 + ox, wy = y - y0 + oy
      if (dx < 0) wx = LIFE_W - 1 - wx
      if (dy < 0) wy = LIFE_H - 1 - wy
      data[(wy + LIFE_H * pat) * LIFE_W * 4 + wx + LIFE_W * g] = 255
    }
  })
  return { data, width: LIFE_W * 4, height: LIFE_H * 4, shift: shift.map(([x, y]) => [Math.abs(x), Math.abs(y)]) }
}
