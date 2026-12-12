/**
 * cursor-art.mjs: draws the yellow triangle cursor (public/cursor/) from its
 * vector, the three-segment inverted triangle of ONOSENDAI v0.1.0 (first
 * commit 2cae102a, 2023-02-23), which was the app's mouse cursor in 2024
 * (src/assets/reticle-cursor-32.png, d6bb6ddd).
 *
 * 20 px (owner, 2026-12-11: "I also feel like the cursor could be 4px
 * larger"), at 1x, 2x and 4x. The shape's width fills the square, and it is
 * set up and down so that its centre (the centre of its three-fold symmetry,
 * where its three corners are equally far) falls on a whole pixel, (10, 8) of
 * 20: that is the hotspot, where it clicks, and the point MAIN's reticle
 * stands on the aim (owner, 2026-12-11: "the bottom corner is the hot pixel
 * for clicking instead of the exact center of the triangle";
 * src/hooks/virtualCursor.ts CURSOR_HOTSPOT).
 *
 * Each segment is a straight-sided polygon, so each pixel is covered by
 * counting a 16 x 16 grid of samples inside it: crisp, anti-aliased edges,
 * the same at every size.
 *
 * It also prints the reticle's two clip paths (styles.css .terrain-crosshair),
 * on a box 2 px bigger all round than the art: the three segments at 20 px,
 * and the same grown by 1 px all round for the hairline of the opposite shade
 * under them.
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
/** The art's size in CSS pixels, and where its centre falls in it. */
const SIZE = 20
const HOT = { x: 10, y: 8 }
/** The shape's centre: each segment is the next turned a third about it, so it is the mean of all their corners. */
const CORNERS = SEGMENTS.flat()
const CX = CORNERS.reduce((a, p) => a + p[0], 0) / CORNERS.length
const CY = CORNERS.reduce((a, p) => a + p[1], 0) / CORNERS.length
/** The frame: the shape's left and right edges fill it; its centre at HOT. */
const LEFT = 56.2179
const SIDE = 443.782 - LEFT
const TOP = CY - (HOT.y / SIZE) * SIDE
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

/** A point of the vector in the art's CSS pixels. */
const css = ([x, y]) => [((x - LEFT) / SIDE) * SIZE, ((y - TOP) / SIDE) * SIZE]

/** A polygon grown by `d` all round: each side moved out by d, the corners where the moved sides meet. */
function grow(poly, d) {
  const n = poly.length
  const area = poly.reduce((a, p, i) => a + p[0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * p[1], 0)
  const out = area > 0 ? 1 : -1
  const side = (i) => {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[(i + 1) % n]
    const len = Math.hypot(bx - ax, by - ay)
    const nx = (out * (by - ay)) / len
    const ny = (out * -(bx - ax)) / len
    return [[ax + nx * d, ay + ny * d], [bx + nx * d, by + ny * d]]
  }
  return poly.map((_, i) => {
    const [[p1, p2], [q1, q2]] = [side((i - 1 + n) % n), side(i)]
    const r = [p2[0] - p1[0], p2[1] - p1[1]]
    const s = [q2[0] - q1[0], q2[1] - q1[1]]
    const t = ((q1[0] - p1[0]) * s[1] - (q1[1] - p1[1]) * s[0]) / (r[0] * s[1] - r[1] * s[0])
    return [p1[0] + t * r[0], p1[1] + t * r[1]]
  })
}

/** The reticle's layers are drawn on a box PAD px bigger all round than the art (styles.css), so the hairline fits. */
const PAD = 2
const f = (v) => String(Math.round(v * 100) / 100)
const path = (polys) => polys.map((p) => `M${p.map(([x, y]) => `${f(x + PAD)} ${f(y + PAD)}`).join(' L')} Z`).join(' ')

for (const size of [SIZE, SIZE * 2, SIZE * 4]) writeFileSync(new URL(`../public/cursor/triangle-${size}.png`, import.meta.url), draw(size))
console.log(`public/cursor/triangle-{${SIZE},${SIZE * 2},${SIZE * 4}}.png written; centre (${f(css([CX, CY])[0])}, ${f(css([CX, CY])[1])}) of ${SIZE}`)
const shape = SEGMENTS.map((s) => s.map(css))
console.log(`fill:  clip-path: path('${path(shape)}');`)
console.log(`halo:  clip-path: path('${path(shape.map((s) => grow(s, 1)))}');`)
