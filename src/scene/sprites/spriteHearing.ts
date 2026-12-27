/**
 * spriteHearing.ts - the sprites near you as hearing reads them (lib/sprites/spriteSound.ts): how far each is from
 * your avatar, in gibsons, to its body, and where it is as you face, from the frame scene/Sprites.tsx draws (so what
 * you hear is where you see it). No React and no store here, so a test can hold it.
 */

import { Matrix4, Vector3 } from 'three'
import { avatarDrawn } from '../../lib/avatarDrawn'
import { HEAR_GIBSONS, type HeardSprite } from '../../lib/sprites/spriteSound'
import type { FieldAxes } from './reactionInputs'
import type { FieldFrame } from './spriteField'

/** Your avatar's place older than this (ms) is not known: nothing is heard. */
const STALE_MS = 1000
/** Nearer than this, gibsons, a sprite is heard in the middle: it is all round you. */
const ROUND_YOU = 0.5

const inv = new Matrix4()
const v = new Vector3()

/** Where your avatar is drawn, gibsons from the view's low corner (the frame's `centre`), into `out`; false when not known. */
export function avatarInFrame(f: FieldAxes, out: { x: number; y: number; z: number }, nowMs: number, at: Vector3 = avatarDrawn.at, stamp: number = avatarDrawn.stamp): boolean {
  if (stamp === 0 || nowMs - stamp > STALE_MS || f.matrix.length < 16) return false
  inv.fromArray(f.matrix as number[]).invert()
  v.copy(at).applyMatrix4(inv)
  const l = [v.x, v.y, v.z]
  const g = [0, 0, 0]
  for (let k = 0; k < 3; k++) g[f.axis[k]] = (l[k] * f.dir[k] + 0.5) * f.cell
  out.x = g[0]; out.y = g[1]; out.z = g[2]
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z)
}

/**
 * The sprites of `frame` within earshot of `me` (gibsons, the frame's), into `out` (cleared): each one's distance to
 * its body (centre less radius) and its pan, the way to it along `right` (the camera's right, in the world). A sprite
 * going out (`show` 0) or further than HEAR_GIBSONS is left out.
 */
export function hearSprites(frame: FieldFrame, f: FieldAxes, me: { x: number; y: number; z: number }, right: readonly number[], out: HeardSprite[]): HeardSprite[] {
  out.length = 0
  const n = Math.min(frame.count, frame.sprites.length)
  const m = f.matrix
  const rl = Math.hypot(right[0], right[1], right[2]) || 1
  const g = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    if (frame.show && frame.show[i] === 0) continue
    const i3 = i * 3
    g[0] = frame.centre[i3] - me.x; g[1] = frame.centre[i3 + 1] - me.y; g[2] = frame.centre[i3 + 2] - me.z
    const dc = Math.hypot(g[0], g[1], g[2])
    const d = Math.max(0, dc - (frame.rho[i] || 0))
    if (!(d < HEAR_GIBSONS)) continue
    let pan = 0
    if (dc > ROUND_YOU && m.length >= 16) {
      // The way to it in the field's own axes, then the world's (the matrix's turn), then along the camera's right.
      const lx = g[f.axis[0]] * f.dir[0], ly = g[f.axis[1]] * f.dir[1], lz = g[f.axis[2]] * f.dir[2]
      const wx = m[0] * lx + m[4] * ly + m[8] * lz
      const wy = m[1] * lx + m[5] * ly + m[9] * lz
      const wz = m[2] * lx + m[6] * ly + m[10] * lz
      const wl = Math.hypot(wx, wy, wz)
      if (wl > 0) pan = (wx * right[0] + wy * right[1] + wz * right[2]) / (wl * rl)
      // Drawn in toward the middle as it comes round you.
      pan *= Math.min(1, (dc - ROUND_YOU) / ROUND_YOU)
    }
    const s = frame.sprites[i]
    out.push({ id: s.id, kindId: s.kindId, d, pan: Number.isFinite(pan) ? pan : 0 })
  }
  return out
}
