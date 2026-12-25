/**
 * reactionInputs.ts - what the sprites react to, in the engine's frame (gibsons from the view's low corner, the
 * engine's `centre`; lib/sprites/reactions.ts): you, where your avatar is drawn now; your own hops as they land; and
 * other players where their last published action put them (one action behind, DECK-0011 §6.1). Only what the page
 * already holds: nothing is asked of a relay, written or sent.
 */

import { Matrix4, Vector3 } from 'three'
import type { Plane } from 'cyberspace-core'
import { avatarDrawn } from '../../lib/avatarDrawn'
import { parseAction, type ActionEvent, type NostrEvent } from '../../lib/events'
import { heldChains } from '../../lib/neighborChains'
import { Reactions, type Point, type ReactInput, type ReactOut, type ReactSprite } from '../../lib/sprites/reactions'
import { SWARM_CLASS, TRAIL_CLASS } from '../../lib/sprites/constants'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { bodyOf, type FieldFrame, type FieldSprite } from './spriteField'
import { BODY_DESIGNS } from './bodyDesigns'

/** How often other players' places are read again, milliseconds. */
export const OTHERS_EVERY_MS = 2000
/** Your avatar's place older than this (ms) is not known: none is drawn. */
const STALE_MS = 1000
/** Further than this from the view's corner on any axis (gibsons), a place is too far to react to. */
const FAR = 1e6

const inv = new Matrix4()
const v = new Vector3()
const at3 = new Vector3()

/** The view the field draws in: a field cell is `cell` gibsons; axis k of the field runs along world axis `axis[k]`, `dir[k]` way. */
export interface FieldAxes {
  cell: number; axis: readonly number[]; dir: readonly number[]; matrix: ArrayLike<number>
  /** The camera, and the way it looks (a unit vector), in the world. */
  eye?: readonly number[]; forward?: readonly number[]
}

/**
 * Your avatar this near the camera (render units) is your eye (WALK, the pad): what reacts to you gathers round a point
 * this far ahead of it instead, where you can see it.
 */
export const EYE_NEAR = 1
export const EYE_AHEAD = 2.5

/**
 * The ring of your own place (BlackSun.tsx: radius 450 at 4000 from the camera) as a share of the distance from the
 * camera, with a margin: a curious sprite's body stays outside it on screen.
 */
export const RING_SHARE = (450 / 4000) * 1.25
/** A body's reach past its radius, for its limbs (tentacles, wings) beyond the design's size. */
export const LIMBS = 1.4

/** Where your avatar is drawn, in the engine's frame, into `out`; false when it is not known. */
export function meInFrame(f: FieldAxes, out: Point, nowMs: number): boolean {
  if (avatarDrawn.stamp === 0 || nowMs - avatarDrawn.stamp > STALE_MS || f.matrix.length < 16) return false
  inv.fromArray(f.matrix as number[]).invert()
  presence(f, v).applyMatrix4(inv)
  const l = [v.x, v.y, v.z]
  const g = [0, 0, 0]
  for (let k = 0; k < 3; k++) g[f.axis[k]] = (l[k] * f.dir[k] + 0.5) * f.cell
  out.x = g[0]; out.y = g[1]; out.z = g[2]
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z)
}

/** The camera in the engine's frame, gibsons from view.at's low corner; false when not known. */
export function eyeInFrame(f: FieldAxes, out: Point): boolean {
  if (!f.eye || f.matrix.length < 16) return false
  inv.fromArray(f.matrix as number[]).invert()
  v.set(f.eye[0], f.eye[1], f.eye[2]).applyMatrix4(inv)
  const l = [v.x, v.y, v.z]
  const g = [0, 0, 0]
  for (let k = 0; k < 3; k++) g[f.axis[k]] = (l[k] * f.dir[k] + 0.5) * f.cell
  out.x = g[0]; out.y = g[1]; out.z = g[2]
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z)
}

/** Where what reacts to you gathers, in the world: your avatar, or a little ahead of your eye when the camera is at it. */
export function presence(f: FieldAxes, out: Vector3): Vector3 {
  out.copy(avatarDrawn.at)
  const e = f.eye, w = f.forward
  if (e && w && Math.hypot(out.x - e[0], out.y - e[1], out.z - e[2]) < EYE_NEAR) out.set(e[0] + w[0] * EYE_AHEAD, e[1] + w[1] * EYE_AHEAD, e[2] + w[2] * EYE_AHEAD)
  return out
}

/** A gibson position in the engine's frame, or null when too far to matter. */
export function relTo(at: Position, p: { x: bigint; y: bigint; z: bigint }): Point | null {
  const x = p.x - at.x, y = p.y - at.y, z = p.z - at.z
  const far = BigInt(FAR)
  if (x > far || x < -far || y > far || y < -far || z > far || z < -far) return null
  // The middle of the gibson the action landed in.
  return { x: Number(x) + 0.5, y: Number(y) + 0.5, z: Number(z) + 0.5 }
}

/** How far round you (presence), gibsons, your own place's ring reaches on screen at its distance from the camera; 0 when not known. */
export function ringClear(f: FieldAxes): number {
  if (!f.eye || avatarDrawn.stamp === 0 || f.matrix.length < 16) return 0
  const m = f.matrix
  const perUnit = f.cell / Math.max(1e-12, Math.hypot(m[0], m[1], m[2]))
  const p = presence(f, at3)
  const d = Math.hypot(p.x - f.eye[0], p.y - f.eye[1], p.z - f.eye[2])
  return RING_SHARE * d * perUnit
}

/** How far a sprite's drawn body reaches, in its radii: its design's size with its limbs; a sprite of lights, 1. */
export function extentOf(s: FieldSprite): number {
  const b = bodyOf(s)
  const d = b.design !== undefined ? BODY_DESIGNS[b.design] : undefined
  return d ? d.size * LIMBS : 1
}

const isHop = (a: ActionEvent): boolean => a.role === 'base' && (a.type === 'hop' || a.type === 'sidestep')

/**
 * Your own hops as they land: each new one since the last call, in the plane looked at. The first call only takes note,
 * and so does the first after the chain changes (loaded, or another identity): its old hops never count as landing.
 */
export class LandedHops {
  private seen = -1
  private lastId = ''
  /** The chain's first event and whose it is: another chain (it loaded, or you are someone else) is taken note of anew. */
  private chain = ''
  next(events: readonly NostrEvent[], at: Position, plane: Plane, who = ''): Point[] {
    const n = events.length
    const last = events[n - 1]?.id ?? ''
    const chain = `${who}|${events[0]?.id ?? ''}`
    if (this.seen < 0 || n < this.seen || chain !== this.chain) { this.seen = n; this.lastId = last; this.chain = chain; return [] }
    if (n === this.seen && last === this.lastId) return []
    const out: Point[] = []
    for (let i = this.seen; i < n; i++) {
      const a = parseAction(events[i])
      if (!a || !isHop(a) || a.plane !== plane) continue
      const p = relTo(at, a.position)
      if (p) out.push(p)
    }
    this.seen = n; this.lastId = last
    return out
  }
}

/** Other players, where their newest held action put them, read again every OTHERS_EVERY_MS. */
export class OthersNear {
  private at = -Infinity
  private list: Point[] = []
  private corner: Position | null = null
  read(at: Position, plane: Plane, nowMs: number, me: string | null): readonly Point[] {
    if (nowMs - this.at < OTHERS_EVERY_MS && this.corner && this.corner.x === at.x && this.corner.y === at.y && this.corner.z === at.z) return this.list
    this.at = nowMs
    this.corner = { ...at }
    const out: Point[] = []
    for (const [pubkey, events] of heldChains()) {
      if (pubkey === me || events.length === 0) continue
      let newest: NostrEvent | null = null
      for (const e of events) if (!newest || e.created_at > newest.created_at) newest = e
      const a = newest ? parseAction(newest) : null
      if (!a || a.plane !== plane) continue
      const p = relTo(at, a.position)
      if (p) out.push(p)
    }
    this.list = out
    return out
  }
}

/** For development checks only: what stands in for you, your hops and your afterburner (SpriteReactions.step). */
export interface ReactStage {
  me?: Point & { vx: number; vy: number; vz: number }
  landed?: Point[]
  burn?: number
}

/** A sprite as reactions read it, with the one drawing reads. */
interface Reacting extends ReactSprite { src: FieldSprite }

/** As much of the engine's frame as reactions read and drawing needs. */
export type ReactableFrame = FieldFrame & { block: number }
/** A frame with no classes: each a resident. */
const RESIDENT = 3

/**
 * Your sprites' reactions, frame by frame: reads where you are, your hops and the others' places, steps the reactions,
 * and gives the frame to draw (the agreed frame with each sprite moved by its reaction, its mood, and the followers the
 * engine no longer lists here). The engine's frame is read, never changed.
 */
export class SpriteReactions {
  private r = new Reactions<Reacting>()
  private hops = new LandedHops()
  private others = new OthersNear()
  private corner: Position | null = null
  private plane: Plane | null = null
  private wrap = new Map<string, Reacting>()
  private wrapped: readonly FieldSprite[] | null = null
  private sprites: Reacting[] = []
  private me: Point & { vx: number; vy: number; vz: number } = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }
  private meWas = false
  private at: Point = { x: 0, y: 0, z: 0 }
  private eyeAt: Point = { x: 0, y: 0, z: 0 }
  /** Followers' units go on from where they were drawn, so one the engine stops listing does not jump. */
  private trail = new Map<string, { u: [number, number, number]; c: [number, number, number] }>()
  private list: FieldSprite[] = []
  private listFrom: readonly FieldSprite[] | null = null
  private listKey = ''
  private centre = new Float64Array(0)
  private units = new Float64Array(0)
  private drawnU = new Float64Array(0)
  private show = new Uint8Array(0)
  private rho = new Float32Array(0)
  private cls = new Uint8Array(0)
  private mood = new Float32Array(0)

  /** The frame to draw, for the engine's `frame` seen from the view at `at` in `plane`. */
  /**
   * `stage`, for development checks only (Sprites.tsx's hook): stands in for you, your hops and your afterburner, in
   * this frame's gibsons; its `landed` is read once.
   */
  step(frame: ReactableFrame, at: Position, plane: Plane, f: FieldAxes, t: number, dt: number, nowMs: number, burn: number, stage?: ReactStage | null): FieldFrame {
    // The view's corner moved: what is held moves with it; a jump too far, or another plane, starts again.
    if (this.corner && this.plane === plane) {
      const dx = at.x - this.corner.x, dy = at.y - this.corner.y, dz = at.z - this.corner.z
      const far = BigInt(FAR)
      if (dx > far || dx < -far || dy > far || dy < -far || dz > far || dz < -far) this.reset()
      else if (dx !== 0n || dy !== 0n || dz !== 0n) {
        const x = Number(dx), y = Number(dy), z = Number(dz)
        this.r.rebase(x, y, z)
        this.me.x -= x; this.me.y -= y; this.me.z -= z
        for (const tr of this.trail.values()) { tr.c[0] -= x; tr.c[1] -= y; tr.c[2] -= z }
      }
    } else if (this.corner) this.reset()
    this.corner = { ...at }
    this.plane = plane

    if (frame.sprites !== this.wrapped) {
      const next = new Map<string, Reacting>()
      this.sprites = frame.sprites.map((s, i) => {
        const was = this.wrap.get(s.id)
        const w: Reacting = was && was.src === s ? was : { id: s.id, digest: s.digest, cls: frame.cls?.[i] ?? RESIDENT, swarm: frame.cls?.[i] === SWARM_CLASS || frame.cls?.[i] === TRAIL_CLASS, wallAxis: s.axis, extent: extentOf(s), src: s }
        next.set(s.id, w)
        return w
      })
      this.wrap = next
      this.wrapped = frame.sprites
    }

    // You: where your avatar is drawn, and how fast you go (eased, so one frame's jitter is not a turn).
    let me: ReactInput['me'] = null
    if (meInFrame(f, this.at, nowMs)) {
      if (this.meWas && dt > 0) {
        const k = 1 - Math.exp(-dt / 0.2)
        this.me.vx += ((this.at.x - this.me.x) / dt - this.me.vx) * k
        this.me.vy += ((this.at.y - this.me.y) / dt - this.me.vy) * k
        this.me.vz += ((this.at.z - this.me.z) / dt - this.me.vz) * k
      } else { this.me.vx = 0; this.me.vy = 0; this.me.vz = 0 }
      this.me.x = this.at.x; this.me.y = this.at.y; this.me.z = this.at.z
      this.meWas = true
      me = this.me
    } else this.meWas = false

    if (stage?.me) me = stage.me
    if (stage?.burn !== undefined) burn = stage.burn
    const cs = useCyberspace.getState()
    let landed = this.hops.next(cs.events, at, plane, cs.identity?.pubkey ?? '')
    if (stage?.landed) { landed = stage.landed; stage.landed = undefined }
    const others = this.others.read(at, plane, nowMs, cs.identity?.pubkey || null)
    const out = this.r.step(
      { count: frame.count, sprites: this.sprites, centre: frame.centre, rho: frame.rho, block: frame.block },
      { t, dt, me, others, burn, landed, clear: me ? ringClear(f) : 0, eye: me && eyeInFrame(f, this.eyeAt) ? this.eyeAt : undefined },
    )
    return this.compose(frame, out)
  }

  /** Whether this sprite is drawn here only because it follows you, the engine no longer listing it in this view: never a sighting. */
  readonly away = (id: string): boolean => this.strayIds.has(id)
  private strayIds = new Set<string>()

  /** Where you were last read, in the frame's gibsons, or null (for development checks). */
  lastMe(): Point | null { return this.meWas ? { x: this.me.x, y: this.me.y, z: this.me.z } : null }

  /** Who follows you now, longest first (for tests and the dev hook). */
  followers(): string[] { return this.r.followers() }

  private reset(): void {
    this.r = new Reactions<Reacting>()
    this.trail.clear()
    this.meWas = false
  }

  private compose(frame: ReactableFrame, out: ReactOut<Reacting>): FieldFrame {
    const n = frame.count, m = out.strays.length, all = n + m
    this.strayIds.clear()
    for (const s of out.strays) this.strayIds.add(s.sprite.id)
    if (this.centre.length < all * 3) {
      const cap = Math.max(all, 64) * 3
      this.centre = new Float64Array(cap); this.units = new Float64Array(cap); this.drawnU = new Float64Array(cap)
      this.show = new Uint8Array(cap / 3); this.rho = new Float32Array(cap / 3); this.cls = new Uint8Array(cap / 3); this.mood = new Float32Array(cap / 3)
    }
    const units = frame.units, drawn = frame.drawn ?? frame.units
    for (let i = 0; i < n * 3; i++) {
      const o = out.offset[i]
      this.centre[i] = frame.centre[i] + o
      this.units[i] = units[i] + o * 65536
      this.drawnU[i] = drawn[i] + o * 65536
    }
    for (let i = 0; i < n; i++) {
      this.show[i] = frame.show ? frame.show[i] : 1
      this.rho[i] = frame.rho[i]
      this.cls[i] = frame.cls?.[i] ?? RESIDENT
      this.mood[i] = out.mood[i]
    }
    // Followers: where their units were last drawn, so a follower the engine stops listing goes on without a jump.
    const following = new Set(this.r.followers())
    for (let i = 0; i < n; i++) {
      const id = frame.sprites[i].id
      if (!following.has(id)) continue
      const i3 = i * 3
      this.trail.set(id, { u: [this.drawnU[i3], this.drawnU[i3 + 1], this.drawnU[i3 + 2]], c: [this.centre[i3], this.centre[i3 + 1], this.centre[i3 + 2]] })
    }
    for (let j = 0; j < m; j++) {
      const s = out.strays[j], k = n + j, k3 = k * 3
      const tr = this.trail.get(s.sprite.id) ?? { u: [s.x * 65536, s.y * 65536, s.z * 65536] as [number, number, number], c: [s.x, s.y, s.z] as [number, number, number] }
      tr.u[0] += (s.x - tr.c[0]) * 65536; tr.u[1] += (s.y - tr.c[1]) * 65536; tr.u[2] += (s.z - tr.c[2]) * 65536
      tr.c[0] = s.x; tr.c[1] = s.y; tr.c[2] = s.z
      this.trail.set(s.sprite.id, tr)
      this.centre[k3] = s.x; this.centre[k3 + 1] = s.y; this.centre[k3 + 2] = s.z
      this.units[k3] = tr.u[0]; this.units[k3 + 1] = tr.u[1]; this.units[k3 + 2] = tr.u[2]
      this.drawnU[k3] = tr.u[0]; this.drawnU[k3 + 1] = tr.u[1]; this.drawnU[k3 + 2] = tr.u[2]
      this.show[k] = s.show
      this.rho[k] = s.rho
      this.cls[k] = s.sprite.cls
      this.mood[k] = s.mood
    }
    for (const id of this.trail.keys()) if (!following.has(id) && !this.strayIds.has(id)) this.trail.delete(id)
    // The list drawn: the engine's own while no follower strays (so drawing keeps its own list), else with them after.
    let sprites: readonly FieldSprite[] = frame.sprites
    if (m > 0) {
      const key = out.strays.map((s) => s.sprite.id).join(',')
      if (this.listFrom !== frame.sprites || this.listKey !== key) {
        this.list = [...frame.sprites, ...out.strays.map((s) => s.sprite.src)]
        this.listFrom = frame.sprites
        this.listKey = key
      }
      sprites = this.list
    }
    return { count: all, sprites, centre: this.centre, units: this.units, drawn: this.drawnU, show: this.show, rho: this.rho, cls: this.cls, mood: this.mood }
  }
}
