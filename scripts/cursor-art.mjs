/**
 * cursor-art.mjs: draws the yellow triangle cursor (public/cursor/) from its
 * vector, the three-segment inverted triangle of ONOSENDAI v0.1.0 (first
 * commit 2cae102a, 2023-02-23), which was the app's mouse cursor in 2024
 * (src/assets/reticle-cursor-32.png, d6bb6ddd). Framed as the 2024 PNG was:
 * the shape's width fills the square, centred up and down, so its point sits
 * at (8, 14) of 16 (its tip is 14.9 px down), the hotspot (src/hooks/virtualCursor.ts CURSOR_HOTSPOT).
 *
 * Each segment is a straight-sided polygon, so each pixel is covered by
 * counting a 16 x 16 grid of samples inside it: crisp, anti-aliased edges,
 * the same at 16, 32, 64 and 128 pixels.
 *
 * Usage: node scripts/cursor-art.mjs
 */
import { PNG } from 'pngjs'
import { writeFileSync } from 'node:fs'

/** The v0.1.0 vector's three segments, in its 500 x 500 viewBox. */
const SEGMENTS = [
  [[228.472, 460.823], [110.047, 255.708], [131.574, 218.414], [228.472, 386.235], [314.592, 386.235], [271.537, 460.823]],
  [[99.2851, 237.059], [142.345, 162.476], [336.132, 162.471], [314.597, 125.179], [77.7504, 125.182], [56.2179, 162.478]],
  [[282.299, 367.593], [325.361, 367.59], [443.782, 162.471], [422.25, 125.177], [336.127, 125.184], [379.187, 199.765]],
]
/** The frame: the shape's left and right edges, centred up and down. */
const LEFT = 56.2179
const SIDE = 443.782 - LEFT
const TOP = (125.177 + 460.823) / 2 - SIDE / 2
const YELLOW = [255, 255, 0]
const GRID = 16

function inside(poly, x, y) {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

function draw(size) {
  const png = new PNG({ width: size, height: size })
  const scale = SIDE / size
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let n = 0
      for (let sy = 0; sy < GRID; sy++) {
        for (let sx = 0; sx < GRID; sx++) {
          const x = LEFT + (px + (sx + 0.5) / GRID) * scale
          const y = TOP + (py + (sy + 0.5) / GRID) * scale
          if (SEGMENTS.some((s) => inside(s, x, y))) n++
        }
      }
      const i = (py * size + px) * 4
      png.data[i] = YELLOW[0]
      png.data[i + 1] = YELLOW[1]
      png.data[i + 2] = YELLOW[2]
      png.data[i + 3] = Math.round((255 * n) / (GRID * GRID))
    }
  }
  return PNG.sync.write(png)
}

for (const size of [16, 32, 64, 128]) writeFileSync(new URL(`../public/cursor/triangle-${size}.png`, import.meta.url), draw(size))
console.log('public/cursor/triangle-{16,32,64,128}.png written')
