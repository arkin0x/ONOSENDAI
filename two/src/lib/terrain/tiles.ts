/**
 * tiles.ts - the blocks' pictures: a 16 by 16 tile for each kind's top,
 * sides and bottom, drawn by code, ported from the 3D previews
 * (craft-design/previews/terrain-viewer.html, makeTile, 2026-11-24). Our own
 * art: no texture from any other block game. Alpha carries the glow (255 is
 * none, 0 glows fully), as the previews' atlas does.
 *
 * The atlas is 16 by 16 cells of 32 pixels, each tile in the middle of its
 * cell with its edge pixels repeated outward, so a mipmap never bleeds one
 * tile into the next. Tile `kind * 3 + face`, face 0 top (cyberspace +Y), 1
 * side, 2 bottom.
 */

import { KINDS, UNKNOWN_KIND, type BlockKind } from './blocks'
import { materialPicture, materialTile } from '../materials/materialPictures'

type Px = [number, number, number, number]
type Rgb = [number, number, number]

export const ATLAS = 512
export const CELL = 32
export const TILE = 16
/** Atlas cells a row. */
export const PER_ROW = 16

function hex(h: string): Rgb { return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)] }
function H(x: number, y: number, s: number): number { let h = Math.imul((x * 374761393 + y * 668265263 + s * 1442695041) | 0, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
const sh = (c: readonly number[], k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]
const mix = (a: readonly number[], b: readonly number[], t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const WHITE: Rgb = [255, 255, 255]
function mulberry32(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

/** One tile: 256 pixels, row by row, [r, g, b, glow 0..1]. */
export function makeTile(kind: BlockKind, face: number): Px[] {
  // The previews key their art by id, which is the DECK's: an unknown kind gets the plain tile.
  const art = kind === UNKNOWN_KIND ? 0 : kind.id
  // A material's is its own, the same on every side (lib/materials/materialPictures.ts).
  const made = materialTile(art)
  if (made) return made
  const base = hex(kind.color), acc = hex(kind.edge), s = art * 7 + face * 131
  const out: Px[] = new Array(256)
  const put = (x: number, y: number, c: readonly number[], e = 0): void => { out[y * 16 + x] = [c[0], c[1], c[2], e] }
  const bevel = (k: number): void => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const p = out[y * 16 + x]; if (p[3] > 0.5) continue
      const hi = y === 0 || x === 0, lo = y === 15 || x === 15
      if (hi && !lo) { const c = sh(mix(p, WHITE, 0.1 * k), 1 + 0.12 * k); out[y * 16 + x] = [c[0], c[1], c[2], p[3]] }
      else if (lo) { const c = sh(p, 1 - 0.3 * k); out[y * 16 + x] = [c[0], c[1], c[2], p[3]] }
    }
  }
  const gridstone = (b: Rgb, a: Rgb): void => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let c = sh(b, 0.86 + 0.18 * H(x >> 2, y >> 2, s + 5) + 0.1 * H(x, y, s)); const r = H(x, y, s + 1)
      if (r < 0.1) c = mix(b, a, 0.75); else if (r < 0.17) c = sh(b, 0.66)
      put(x, y, c)
    }
  }
  const silt = (b: Rgb, a: Rgb): void => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const blot = H(x >> 1, y >> 1, s + 3) * 0.55 + H(x >> 2, y >> 2, s + 4) * 0.45
      let c = mix(sh(b, 0.8), a, blot * 0.42)
      if (H(x, y, s + 9) < 0.05) c = sh(b, 0.58)
      put(x, y, c)
    }
  }
  const slate = (b: Rgb, a: Rgb): void => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let c = sh(b, 0.9 + 0.16 * H(x >> 1, y, s))
      const line = face === 1 ? (y + (x >> 3)) % 4 === 1 : x % 5 === 2 && (y + x) % 3 !== 0
      if (line) c = mix(c, a, 0.38)
      put(x, y, c)
    }
  }
  const kindArt = (name: string): [Rgb, Rgb] => { const k = KINDS.find((q) => q.name === name)!; return [hex(k.color), hex(k.edge)] }
  switch (art) {
    case 1: gridstone(base, acc); bevel(1); break
    case 2: slate(base, acc); bevel(1); break
    case 3: silt(base, acc); for (let i = 0; i < 16; i++) { const p = out[15 * 16 + i]; out[15 * 16 + i] = [p[0] * 0.9, p[1] * 0.9, p[2] * 0.9, 0] } break
    case 4:
      if (face === 0) {
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { let c = sh(base, 0.66 + 0.22 * H(x >> 1, y, s) + 0.08 * H(x, y, s + 3)); const r = H(x, y, s + 1); if (r < 0.1) c = sh(acc, 0.8); else if (r > 0.92) c = sh(base, 0.45); put(x, y, c) }
        bevel(0.6)
      } else {
        const [sb, sa] = kindArt('Driftsilt'); silt(sb, sa)
        if (face === 1) for (let x = 0; x < 16; x++) {
          const L = 3 + Math.floor(H(x, 0, s + 2) * 4) + (x % 3 === 0 ? 1 : 0)
          for (let y = 0; y < L; y++) { let c = sh(base, 0.8 + 0.25 * H(x, y, s + 6)); if (y === 0 && H(x, 1, s) < 0.5) c = sh(acc, 0.9); if (y === L - 1) c = sh(base, 0.62); put(x, y, c) }
        }
      }
      break
    case 5:
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const t = face === 1 ? (x + y) % 6 : (x - y + 48) % 6
        put(x, y, t < 2 ? mix(base, acc, 0.5 + 0.12 * H(x, y, s)) : sh(base, 0.84 + 0.2 * H(x, y, s + 1)))
      }
      bevel(1); break
    case 6: {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) put(x, y, sh(base, 0.84 + 0.12 * H(x >> 1, y >> 1, s)))
      const rnd = mulberry32(s + 77)
      for (let w = 0; w < 2; w++) {
        let cx = Math.floor(rnd() * 16), cy = 0
        const dy = w === 0 ? 1 : 0
        if (w === 1) { cx = 0; cy = Math.floor(rnd() * 16) }
        for (let st = 0; st < 22; st++) {
          if (cx < 0 || cy < 0 || cx > 15 || cy > 15) break
          put(cx, cy, mix(base, acc, 0.78))
          if (cx + 1 < 16) { const q = out[cy * 16 + cx + 1]; out[cy * 16 + cx + 1] = [Math.min(255, q[0] * 1.06), Math.min(255, q[1] * 1.06), Math.min(255, q[2] * 1.06), 0] }
          const rr = rnd()
          if (dy) { cy += 1; if (rr < 0.3) cx -= 1; else if (rr > 0.7) cx += 1 } else { cx += 1; if (rr < 0.3) cy -= 1; else if (rr > 0.7) cy += 1 }
        }
      }
      bevel(1.3); break
    }
    case 7:
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let c = sh(base, 0.75 + 0.6 * H(x >> 1, y >> 1, s)); const r = H(x, y, s + 1); let e = 0
        if (r < 0.03) { c = acc; e = 0.45 } else if (r < 0.06) { c = mix(base, acc, 0.35); e = 0.12 }
        put(x, y, c, e)
      }
      for (let i = 0; i < 16; i++) {
        const a0 = out[i], a1 = out[i * 16]
        if (a0[3] < 0.5) { const m = mix(a0, [80, 60, 110], 0.5); out[i] = [m[0], m[1], m[2], 0] }
        if (a1[3] < 0.5) { const m = mix(a1, [80, 60, 110], 0.5); out[i * 16] = [m[0], m[1], m[2], 0] }
      }
      break
    case 8:
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const f = (x >= y ? 1 : 0) + (x + y >= 15 ? 2 : 0)
        let c = sh(base, [1.0, 1.28, 0.62, 0.86][f] * (0.9 + 0.08 * H(x, y, s))); let e = 0.08
        if (x === y || x + y === 15) { c = mix(base, acc, 0.6); e = 0.22 }
        if (x === 0 || y === 0 || x === 15 || y === 15) { c = mix(acc, base, 0.55); e = 0.12 }
        put(x, y, c, e)
      }
      break
    case 40: case 41: {
      if (art === 40) { const [b, a] = kindArt('Gridstone'); gridstone(b, a) } else { const [b, a] = kindArt('Umberslate'); slate(b, a) }
      bevel(1)
      const rn = mulberry32(s + 991), n = art === 40 ? 5 : 4
      for (let i = 0; i < n; i++) {
        let nx = 1 + Math.floor(rn() * 12), ny = 1 + Math.floor(rn() * 12)
        if (art === 40) {
          const wv = 2 + Math.floor(rn() * 2), hv = 2
          for (let y = 0; y < hv; y++) for (let x = 0; x < wv; x++) put(nx + x, ny + y, sh(acc, 0.8 + 0.15 * H(x, y, s + i)), 0.08)
          put(nx, ny, mix(acc, WHITE, 0.55), 0.3); put(nx + wv - 1, ny + hv - 1, sh(acc, 0.55), 0)
        } else {
          nx = Math.min(13, Math.max(2, nx)); ny = Math.min(13, Math.max(2, ny))
          for (const d of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) put(nx + d[0], ny + d[1], sh(acc, 0.9), 0.3)
          put(nx, ny, mix(acc, WHITE, 0.6), 0.6); put(nx + 1, ny + 1, sh(acc, 0.5), 0.1)
        }
      }
      break
    }
    case 42:
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const dd = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5))
        let c = sh(base, 0.9 + 0.3 * H(x, y, s)); let e = 0
        if (dd < 1.6) { c = mix(acc, WHITE, 0.65); e = 1 } else if (dd < 3.6) { c = acc; e = 1 } else if (dd < 4.6) { c = mix(base, acc, 0.45); e = 0.5 }
        if ((x === 1 || x === 14) && (y === 1 || y === 14)) { c = acc; e = 0.7 }
        put(x, y, c, e)
      }
      bevel(0.8); break
    case 43:
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let c = sh(base, 0.85 + 0.25 * H(x, y, s)); let e = 0
        if ((x + y) % 4 === 1 || (x - y + 48) % 4 === 1) { c = mix(base, acc, 0.6); e = 0.3 }
        if ((x + y) % 4 === 1 && (x - y + 48) % 4 === 1) { c = mix(acc, WHITE, 0.3); e = 0.7 }
        if (x === 0 || y === 0 || x === 15 || y === 15) { c = acc; e = 0.75 }
        put(x, y, c, e)
      }
      break
    case 192:
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const ddx = x - 7.5, ddy = y - 7.5, rad = Math.sqrt(ddx * ddx + ddy * ddy)
        let c = sh(base, 0.8 + 0.4 * H(x, y, s)); let e = 0
        const ray = Math.abs(ddx) < 0.6 || Math.abs(ddy) < 0.6 || Math.abs(Math.abs(ddx) - Math.abs(ddy)) < 0.7
        if (ray && rad < 7.2) { c = mix(acc, base, rad / 9); e = 1 - rad / 10 }
        if (rad < 1.8) { c = mix(acc, WHITE, 0.7); e = 1 }
        if (x === 0 || y === 0 || x === 15 || y === 15) { c = mix(base, acc, 0.45); e = 0.4 }
        put(x, y, c, e)
      }
      break
    case 9: // Basaltine: dark columns, light seams between them
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const col = face === 0 ? (Math.abs(((x + y) % 6) - 3) < 1 || Math.abs(((x - y + 48) % 6) - 3) < 1) : x % 4 === 0
        put(x, y, col ? mix(base, acc, 0.55) : sh(base, 0.85 + 0.25 * H(x >> 2, y >> 3, s)))
      }
      bevel(1); break
    case 10: // Rimeglass: pale ice, frosted, with fine cracks; partly clear (alpha in the material)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let c = sh(base, 0.9 + 0.12 * H(x >> 1, y >> 1, s))
        if (H(x, y, s + 4) < 0.08) c = mix(base, WHITE, 0.7)
        if ((x * 3 + y * 5) % 17 === 0) c = mix(base, acc, 0.8)
        put(x, y, c)
      }
      bevel(1.2); break
    case 11: // Tidewater: deep blue with drifting light lines
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const wave = Math.sin((x + 2 * Math.sin(y / 2.5)) * 0.9 + y * 0.35) > 0.82
        put(x, y, wave ? mix(base, acc, 0.75) : sh(base, 0.8 + 0.2 * H(x >> 2, y >> 1, s)))
      }
      break
    case 12: // Magmaflow: glowing orange under a cracked dark crust
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const crust = H(x >> 1, y >> 1, s + 2) > 0.62
        put(x, y, crust ? sh(base, 0.28) : mix(base, acc, 0.35 + 0.4 * H(x, y, s)), crust ? 0 : 0.9)
      }
      break
    case 13: // Lumenwood: dark bark with glowing grain; rings on the top
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        if (face === 0) {
          const r = Math.hypot(x - 7.5, y - 7.5)
          const ring = Math.abs((r % 3) - 1.5) < 0.45
          put(x, y, ring ? mix(base, acc, 0.6) : sh(base, 1.1), ring ? 0.45 : 0)
        } else {
          const grain = (x + Math.round(2 * Math.sin(y / 3 + x))) % 5 === 0
          put(x, y, grain ? mix(base, acc, 0.7) : sh(base, 0.8 + 0.3 * H(x, y >> 2, s)), grain ? 0.6 : 0)
        }
      }
      break
    case 14: // Canopy glass: clear green leaves, lighter veins
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const leaf = H(x >> 1, y >> 1, s) > 0.25
        const vein = (x + y) % 7 === 0 || (x - y + 49) % 7 === 0
        put(x, y, vein ? mix(base, acc, 0.6) : leaf ? sh(base, 0.8 + 0.3 * H(x, y, s + 1)) : sh(base, 0.45))
      }
      break
    case 193: { // Voidpearl: a pearl bedded in mother of pearl. Cream, with soft tints of rose, lilac and mint, and specks of cyan light.
      // Owner, 2026-12-21: "the singularity core and the void pearl blocks look too similar ... making it more pearlescent
      // white/cream with maybe specks of cyan in it". The shift of tints is painted in: the block material draws a tile the
      // same from every side, so nothing here moves with the view.
      const ROSE: Rgb = [246, 200, 212], LILAC: Rgb = [204, 194, 240], MINT: Rgb = [184, 234, 220]
      const nacre = (u: number): Rgb => { const b = u - Math.floor(u); return b < 1 / 3 ? mix(ROSE, LILAC, b * 3) : b < 2 / 3 ? mix(LILAC, MINT, b * 3 - 1) : mix(MINT, ROSE, b * 3 - 2) }
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const dx = x - 7.5, dy = y - 7.5, r = Math.hypot(dx, dy)
        if (r < 4.7) {
          // The pearl: lit from the upper left, a white glint, and a rim that turns through the tints as it goes round.
          const lit = Math.max(0, 1 - Math.hypot(dx + 1.6, dy + 1.6) / 6.4)
          let c = mix(sh(base, 0.9), WHITE, lit * 0.8)
          if (r > 3.3) c = mix(c, nacre(Math.atan2(dy, dx) / 6.2832 + 0.15), 0.6)
          if (Math.hypot(dx + 1.5, dy + 1.5) < 1.1) c = WHITE
          // Lit from within (owner, 2026-12-21: it went gray in dark ground, where people hunt for it): a soft light of its
          // own, strongest at the heart and less at the rim so the rim keeps its tints. Well under Glowcore's full glow.
          put(x, y, c, r > 3.3 ? 0.5 : 0.72 - 0.05 * r)
        } else {
          // The bed: slow bands of nacre that wander as they cross the face, never straight and never on the diagonals.
          const w = (x * 0.55 + y * 0.8 + 2.2 * Math.sin(y * 0.55 + (face === 1 ? 0 : 1.7)) + 1.3 * Math.sin(x * 0.4)) / 5.2
          let c = sh(mix(base, nacre(w), 0.56), 0.92 + 0.05 * H(x, y, s))
          // The pearl's seat: a thin ring round it that catches its light, turned a little toward the specks' cyan, so
          // from far off in the dark it is a pale point in a faint cyan halo.
          if (r < 5.6) c = mix(sh(c, 0.87), acc, 0.22)
          put(x, y, c, r < 5.6 ? 0.32 : 0.08)
        }
      }
      // The specks: cyan points of light in the bed, a few to a face and in the same places every time.
      const rnd = mulberry32(s + 4099)
      for (let i = 0, n = 0; i < 40 && n < 6; i++) {
        const sx = 1 + Math.floor(rnd() * 14), sy = 1 + Math.floor(rnd() * 14)
        if (Math.hypot(sx - 7.5, sy - 7.5) < 6.2) continue
        put(sx, sy, mix(acc, WHITE, 0.2), 0.95); n++
      }
      bevel(0.9); break
    }
    case 194: // Auroric: shifting bands of colour
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const t = (x + y * 0.6 + 3 * Math.sin(x / 3)) / 16
        const hue: Rgb = [128 + 127 * Math.sin(6.28 * t), 128 + 127 * Math.sin(6.28 * t + 2.1), 128 + 127 * Math.sin(6.28 * t + 4.2)]
        put(x, y, mix(sh(base, 1.5), hue, 0.7), 0.7)
      }
      break
    case 195: // Chronite: a ticking light pattern, a ring of points with one lit hand
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let c = sh(base, 0.9 + 0.2 * H(x, y, s)); let e = 0
        const a = Math.atan2(y - 7.5, x - 7.5), r = Math.hypot(x - 7.5, y - 7.5)
        if (Math.abs(r - 5.5) < 0.6 && Math.abs(((a + 3.1416) / 0.5236) % 1 - 0.5) < 0.2) { c = acc; e = 0.8 }
        if (Math.abs(x - 7.5) < 0.6 && y < 8 && y > 2) { c = mix(acc, WHITE, 0.5); e = 1 }
        put(x, y, c, e)
      }
      bevel(0.6); break
    case 196: // Singularity core: a black core with a bright rim that bends round it
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const r = Math.hypot(x - 7.5, y - 7.5)
        let c: Rgb = [0, 0, 0]; let e = 0
        if (r > 3.6 && r < 5) { const k = 1 - Math.abs(r - 4.3) / 0.7; c = mix([40, 0, 80], acc, k); e = k }
        else if (r >= 5) { const swirl = Math.sin(Math.atan2(y - 7.5, x - 7.5) * 3 + r) > 0.6; c = swirl ? [70, 40, 120] : [12, 6, 24]; e = swirl ? 0.25 : 0 }
        put(x, y, c, e)
      }
      break
    case 197: // Genesis shard: a white-gold crystal, faceted
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const f = (x > y ? 1 : 0) + (x + y > 15 ? 2 : 0)
        let c = sh(base, [1, 0.9, 0.78, 0.85][f]); let e = 0.6
        if (x === y || x + y === 15 || x === 7 || x === 8) { c = mix(acc, WHITE, 0.4); e = 1 }
        put(x, y, c, e)
      }
      break
    default:
      // A block this client does not know: plain, with a hatched border, so it reads as unknown.
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const edge = x === 0 || y === 0 || x === 15 || y === 15
        put(x, y, edge || (x + y) % 5 === 0 ? acc : sh(base, 0.9 + 0.15 * H(x, y, s)))
      }
  }
  return out
}

/** Every kind's tiles, and the unknown kind's. */
export const TILE_KINDS: readonly BlockKind[] = [...KINDS, UNKNOWN_KIND]

/** The atlas, RGBA, ATLAS by ATLAS, alpha 255 minus the glow. */
export function buildAtlas(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(ATLAS * ATLAS * 4)
  TILE_KINDS.forEach((kind) => {
    for (let face = 0; face < 3; face++) {
      const t = makeTile(kind, face), ti = kind.index * 3 + face
      const ox = (ti % PER_ROW) * CELL, oy = Math.floor(ti / PER_ROW) * CELL
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const sx = Math.min(15, Math.max(0, x - 8)), sy = Math.min(15, Math.max(0, y - 8)), p = t[sy * 16 + sx]
        const o = ((oy + y) * ATLAS + ox + x) * 4
        data[o] = Math.max(0, Math.min(255, Math.round(p[0])))
        data[o + 1] = Math.max(0, Math.min(255, Math.round(p[1])))
        data[o + 2] = Math.max(0, Math.min(255, Math.round(p[2])))
        data[o + 3] = Math.round(255 * (1 - p[3]))
      }
    }
  })
  return data
}

/**
 * The Genesis shard's strips in its HUD picture: a saturated warm gold, flat (no glow), the middle bar's two columns a
 * darker and a lighter gold so the bar reads as a polished edge. In the scene the strips are the hyperspace gold
 * (terrain/terrainMaterial.ts goldStrip), but drawn from the atlas tile into a 40 px hotbar slot they glowed to white
 * over the white facets. Owner, 2026-12-16: "the icon in the bag and in the hot bar is impossible to distinguish: the
 * white and the gold just bleed together into what looks like a white square ... Even if it's just a gold color, it
 * doesn't have to be reflective in the hot bar".
 */
export const GENESIS_ICON_GOLD: Rgb = [214, 150, 26]
export const GENESIS_ICON_GOLD_DARK: Rgb = [168, 106, 12]
export const GENESIS_ICON_GOLD_LIGHT: Rgb = [236, 178, 52]

/**
 * A kind's tile as the HUD draws it (tileUrl: the hotbar, the bag, cards, and the blueprint drawings, lib/blueprint/draw.ts,
 * hud/blueprint/BlueprintTool.tsx and ExamineSheet.tsx): makeTile's, except the Genesis shard's gold strips, which are
 * GENESIS_ICON_GOLD with no glow, and the Voidpearl's pearl, which keeps its colours without its light. The atlas (buildAtlas), so every placed or held block, keeps makeTile's own pixels.
 */
export function makeIconTile(kind: BlockKind, face: number): Px[] {
  const t = makeTile(kind, face)
  // The Voidpearl's pearl and its seat glow softly in the scene; in a slot that light bleached the pearl to a white disc
  // and hid its tints, so the picture keeps the colours and only the specks' light.
  if (kind !== UNKNOWN_KIND && kind.id === 193) return t.map((p) => (p[3] > 0.8 ? p : [p[0], p[1], p[2], Math.min(p[3], 0.08)] as Px))
  if (kind === UNKNOWN_KIND || kind.id !== 197) return t
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!(x === y || x + y === 15 || x === 7 || x === 8)) continue
    const c = x === 7 ? GENESIS_ICON_GOLD_DARK : x === 8 ? GENESIS_ICON_GOLD_LIGHT : GENESIS_ICON_GOLD
    t[y * 16 + x] = [c[0], c[1], c[2], 0]
  }
  return t
}

const urls = new Map<string, string>()

/** A kind's tile as a picture for the HUD (a data URL, makeIconTile), drawn once; '' where there is no canvas. */
export function tileUrl(kind: BlockKind, face = 1): string {
  const key = `${kind.index}:${face}`
  const had = urls.get(key)
  if (had !== undefined) return had
  let url = materialPicture(kind.id) ?? ''
  if (!url) try {
    const canvas = document.createElement('canvas')
    canvas.width = TILE; canvas.height = TILE
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const img = ctx.createImageData(TILE, TILE)
      makeIconTile(kind, face).forEach((p, i) => {
        // The glow brightens the picture, as the scene draws it.
        const g = 1 + p[3] * 0.6
        img.data[i * 4] = Math.min(255, p[0] * g); img.data[i * 4 + 1] = Math.min(255, p[1] * g); img.data[i * 4 + 2] = Math.min(255, p[2] * g); img.data[i * 4 + 3] = 255
      })
      ctx.putImageData(img, 0, 0)
      url = canvas.toDataURL()
    }
  } catch { url = '' }
  urls.set(key, url)
  return url
}
