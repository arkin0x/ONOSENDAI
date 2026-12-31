/**
 * spriteHearing.ts - the sprites near you as hearing reads them (lib/sprites/spriteSound.ts): how far each is from
 * your avatar, in gibsons, to its body, how far it can be heard from (its size and how fast it goes, hearRadius), and
 * where it is as you face, from the frame scene/Sprites.tsx draws (so what you hear is where you see it). No React
 * and no store here, so a test can hold it.
 */

import { Matrix4, Vector3 } from 'three'
import { avatarDrawn } from '../../lib/avatarDrawn'
import { HEAR_MAX, hearRadius, type HeardSprite } from '../../lib/sprites/spriteSound'
import type { FieldAxes } from './reactionInputs'
import type { FieldFrame } from './spriteField'

/** Your avatar's place older than this (ms) is not known: nothing is heard. */
const STALE_MS = 1000
/** Nearer than this, gibsons, a sprite is heard in the middle: it is all round you. */
const ROUND_YOU = 0.5
/** A sprite's speed is followed from this far off, gibsons to its body: past any radius, so it is known as it comes in. */
export const TRACK_GIBSONS = HEAR_MAX * 2
/** How fast a sprite's measured speed follows its movement, a second. */
const SPEED_FOLLOW = 4
/** Faster than this, gibsons a second, a move is a jump (a sprite starting over somewhere else), not a speed. */
const JUMP_SPEED = 500
/** A sprite not seen for this long, seconds, is forgotten. */
const FORGET_S = 2
/** Sprite units per gibson (lib/sprites/constants.ts FRAC). */
const UNITS = 65536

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

interface Track { x: number; y: number; z: number; t: number; v: number }

/**
 * Hearing, kept from one look to the next: how fast each sprite near you goes, measured from its drawn units (which
 * stay put when the view moves), eased so one step of a glide is not a burst.
 */
export class SpriteHearing {
  private tracks = new Map<string, Track>()

  /** How fast a sprite goes now, gibsons a second (0 until it has been seen twice). */
  speedOf(id: string): number { return this.tracks.get(id)?.v ?? 0 }

  /**
   * The sprites of `frame` within earshot of `me` (gibsons, the frame's), into `out` (cleared): each one's distance
   * to its body (centre less radius), its hearing radius and its pan, the way to it along `right` (the camera's right,
   * in the world). A sprite going out (`show` 0) or outside its radius is left out. `t` is seconds. The kinds of every
   * sprite followed (within TRACK_GIBSONS, going out or not) go into `kinds` (cleared), so their sounds' files can be
   * fetched before one is heard.
   */
  hear(frame: FieldFrame, f: FieldAxes, me: { x: number; y: number; z: number }, right: readonly number[], out: HeardSprite[], t: number, kinds?: Set<string>): HeardSprite[] {
    out.length = 0
    kinds?.clear()
    const n = Math.min(frame.count, frame.sprites.length)
    const m = f.matrix
    const units = frame.drawn ?? frame.units
    const rl = Math.hypot(right[0], right[1], right[2]) || 1
    const g = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      const i3 = i * 3
      g[0] = frame.centre[i3] - me.x; g[1] = frame.centre[i3 + 1] - me.y; g[2] = frame.centre[i3 + 2] - me.z
      const dc = Math.hypot(g[0], g[1], g[2])
      const rho = frame.rho[i] || 0
      const d = Math.max(0, dc - rho)
      if (!(d < TRACK_GIBSONS)) continue
      const s = frame.sprites[i]
      if (kinds && s.kindId !== undefined) kinds.add(s.kindId)
      if (frame.show && frame.show[i] === 0) continue
      const v = this.track(s.id, units[i3] / UNITS, units[i3 + 1] / UNITS, units[i3 + 2] / UNITS, t)
      const r = hearRadius(rho, v)
      if (!(d < r)) continue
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
      out.push({ id: s.id, kindId: s.kindId, d, r, pan: Number.isFinite(pan) ? pan : 0 })
    }
    for (const [id, tr] of this.tracks) if (t - tr.t > FORGET_S) this.tracks.delete(id)
    return out
  }

  /** Note where a sprite is at `t` (gibsons); how fast it goes now. */
  private track(id: string, x: number, y: number, z: number, t: number): number {
    const tr = this.tracks.get(id)
    if (!tr) { this.tracks.set(id, { x, y, z, t, v: 0 }); return 0 }
    const dt = t - tr.t
    if (dt > 0) {
      const now = Math.hypot(x - tr.x, y - tr.y, z - tr.z) / dt
      if (Number.isFinite(now) && now < JUMP_SPEED && dt < FORGET_S) tr.v += (now - tr.v) * Math.min(1, dt * SPEED_FOLLOW)
      tr.x = x; tr.y = y; tr.z = z; tr.t = t
    }
    return tr.v
  }
}
