/**
 * reactions.ts - how sprites react to the people who watch them (DECK-0011 §6.1, rulings 18 to 20): look only, drawn by
 * each reader on top of the agreed path, never written, sent or published. A sprite's card, its WATCH, every sighting
 * and every first read the agreed path and nothing here (arkinox, 2026-12-25: "reactions are unique to the people who
 * observe them, not a global state").
 *
 *  - Temperament: genome byte 18 in thirds, shy, curious or ignoring (temperamentOf).
 *  - Herding: a shy sprite drifts away from a player near it, a curious one toward them; at most 3 chunks from its
 *    agreed centre, and back over about five minutes once nobody is near. A wall dweller stays on its wall's plane.
 *  - Feeding: your own hops landing within 32 gibsons of its agreed centre in 3 of 6 consecutive blocks; it then
 *    follows you until 12 blocks after the last feeding hop.
 *  - Formation: a traveller flown alongside, near its heading, falls in if curious and peels away if shy; it lets go
 *    when you turn hard or stop.
 *  - At most three followers, fed and in formation together: a fourth takes the place of the one longest with you.
 *  - The afterburner scatters your followers outward; when it goes off they drift back, each after its own delay.
 *  - The landfall swarm does not react.
 *
 * Everything here is in gibsons from the view's low corner (the engine's `centre`), so it moves with the view: rebase()
 * when the view's corner moves. No React, no store, no three.js: Sprites.tsx feeds it each frame.
 */

/** Shy, curious, or one that ignores players. */
export type Temperament = 0 | 1 | 2
export const SHY: Temperament = 0
export const CURIOUS: Temperament = 1
export const IGNORES: Temperament = 2

/** Genome byte 18 in thirds (§6.1). */
export const temperamentOf = (digest: ArrayLike<number> | undefined): Temperament =>
  (digest && digest.length > 18 ? Math.min(2, Math.floor((digest[18] * 3) / 256)) : IGNORES) as Temperament

/** A chunk, gibsons. */
export const CHUNK = 32
/** The furthest a reader pushes or pulls a sprite from its agreed centre: 3 chunks (ruling 20). */
export const HERD_MAX = 3 * CHUNK
/** A player this near (gibsons, to where the sprite is drawn) herds it. */
export const HERD_NEAR = 1.5 * CHUNK
/** How fast it drifts at the nearest, gibsons a second (none at HERD_NEAR). */
export const HERD_SPEED = 6
/**
 * A curious one comes no nearer than this many body radii, never nearer than CURIOUS_GAP gibsons, and never onto the
 * ring of your own place on screen: its drawn body (ReactSprite extent) is kept outside ReactInput.clear.
 */
export const CURIOUS_RHO = 6
export const CURIOUS_GAP = 4
/** Back to its agreed centre with nobody near: the offset falls by e every HERD_BACK_S seconds, so most of it is gone in about five minutes. */
export const HERD_BACK_S = 100

/** Feeding (ruling 19): hops within FEED_NEAR gibsons of the agreed centre in FEED_OF of FEED_WINDOW consecutive blocks. */
export const FEED_NEAR = 32
export const FEED_OF = 3
export const FEED_WINDOW = 6
/** A fed sprite follows until this many blocks after the last feeding hop. */
export const FOLLOW_BLOCKS = 12
/** At most this many followers, fed and in formation together. */
export const FOLLOWERS_MAX = 3

/** Formation: you fly at least this fast (gibsons a second), within FORM_NEAR gibsons plus 4 body radii, your way within FORM_ANGLE of its heading. */
export const FORM_MIN_SPEED = 1
export const FORM_NEAR = 24
export const FORM_ANGLE = Math.cos((35 * Math.PI) / 180)
/** It lets go when you turn faster than this (radians a second) or slow under half of FORM_MIN_SPEED. */
export const FORM_TURN = 1.2
/** Once let go (or peeling away), its offset falls by e every this many seconds. */
export const LET_GO_S = 6

/** A follower let go where the engine does not list it goes out over this many seconds, where it is. */
export const LEAVE_S = 2
/** How far followers scatter at full afterburner, gibsons; and the longest delay before one drifts back, seconds. */
export const SCATTER = 10
export const SCATTER_DELAY_S = 2
/** How fast a follower closes on its place by you, and a mood on its target: by e every this many seconds. */
export const FOLLOW_EASE_S = 0.6
export const MOOD_EASE_S = 0.8

export interface ReactSprite {
  id: string
  digest?: Uint8Array
  /** Class n: 10 and up a traveller. */
  cls: number
  /** The landfall swarm and trail followers (fixed cells): never react. */
  swarm?: boolean
  /** A wall dweller's wall: the axis it faces along (0 x, 1 y, 2 z); its reactions keep that component nought. */
  wallAxis?: number
  /** How far its drawn body reaches, in body radii (its design's size with its limbs); 1 when absent. */
  extent?: number
}

export interface ReactFrame<S extends ReactSprite> {
  count: number
  sprites: readonly S[]
  /** Agreed centre, gibsons from the view's low corner, x y z per slot. */
  centre: ArrayLike<number>
  /** Body radius, gibsons. */
  rho: ArrayLike<number>
  /** The block whose target the glide heads for (the glide's clock), or -1. */
  block: number
}

export interface Point { x: number; y: number; z: number }

export interface ReactInput {
  /** Seconds. */
  t: number
  dt: number
  /** Where you are drawn, and your velocity (gibsons a second); null when not known. */
  me: (Point & { vx: number; vy: number; vz: number }) | null
  /** Other players, where their last published action put them (one action behind). */
  others: readonly Point[]
  /** Your afterburner, 0 to 1 (lib/ships/flight.ts shipFlight.burn). */
  burn: number
  /** Your own hops that landed since the last frame, where they landed. */
  landed: readonly Point[]
  /** How far round you (gibsons) is your own place's ring on screen: a curious one's body stays outside it. 0 when absent. */
  clear?: number
  /** The camera, in the frame's gibsons: with clear, the ring is a cone from it through you, and what reacts keeps off it. */
  eye?: Point
}

/**
 * Moves (x, y, z) out of the cone from the eye through me that the ring covers (radius clear at me, growing with depth)
 * by reach more, straight out from the cone's line; up (else x) when it is on that line. Returns false when nothing moved.
 */
export function offRing(p: { x: number; y: number; z: number }, me: Point, eye: Point, clear: number, reach: number): boolean {
  let lx = me.x - eye.x, ly = me.y - eye.y, lz = me.z - eye.z
  const D = Math.hypot(lx, ly, lz)
  if (!(D > 1e-6) || !(clear > 0)) return false
  lx /= D; ly /= D; lz /= D
  const rx = p.x - eye.x, ry = p.y - eye.y, rz = p.z - eye.z
  const par = rx * lx + ry * ly + rz * lz
  if (par <= 0) return false
  let px = rx - par * lx, py = ry - par * ly, pz = rz - par * lz
  const need = (clear * par) / D + reach
  let pl = Math.hypot(px, py, pz)
  if (pl >= need) return false
  if (pl < 1e-6) {
    // On the line: up, else x, square to it.
    const ux = Math.abs(ly) > 0.95 ? 1 : 0, uy = ux ? 0 : 1
    const dd = ux * lx + uy * ly
    px = ux - dd * lx; py = uy - dd * ly; pz = -dd * lz
    pl = Math.hypot(px, py, pz)
  }
  p.x = eye.x + par * lx + (px / pl) * need
  p.y = eye.y + par * ly + (py / pl) * need
  p.z = eye.z + par * lz + (pz / pl) * need
  return true
}

/** A follower whose agreed centre the engine no longer lists here: drawn where it follows you all the same. */
export interface Stray<S extends ReactSprite> {
  sprite: S
  x: number
  y: number
  z: number
  rho: number
  mood: number
  /** 1 while it follows you; 0 once let go, going out where it is. */
  show: number
}

export interface ReactOut<S extends ReactSprite> {
  /** Offset from the agreed centre, gibsons, x y z per slot of the frame. */
  offset: Float64Array
  /** -1 (shy, near) to 1 (curious, near, or following), per slot. */
  mood: Float32Array
  strays: Stray<S>[]
}

interface Held<S extends ReactSprite> {
  sprite: S
  temper: Temperament
  ox: number; oy: number; oz: number
  mood: number
  /** Blocks of feeding hops, newest last. */
  feeds: number[]
  /** Following you: since when (seconds), and why. */
  since: number
  fed: boolean
  formed: boolean
  lastFeed: number
  /** Peeling away from you in formation (shy): until when. */
  peel: number
  /** Scattered by the afterburner, 0 to 1; and when it may come back. */
  scatter: number
  backAt: number
  /** Where it was drawn last, and its agreed centre, gibsons; its radius. */
  x: number; y: number; z: number
  ax: number; ay: number; az: number
  rho: number
  seen: number
  /** Drawn as a stray last; and since when it has been going out (let go while not listed), or -1. */
  stray: boolean
  leave: number
}

const NO_DIGEST = new Uint8Array(32).fill(128)
const decay = (dt: number, tau: number): number => Math.exp(-Math.max(0, dt) / tau)

export class Reactions<S extends ReactSprite> {
  private held = new Map<string, Held<S>>()
  private frameNo = 0
  private out: ReactOut<S> = { offset: new Float64Array(0), mood: new Float32Array(0), strays: [] }
  private lastMe: (Point & { vx: number; vy: number; vz: number }) | null = null
  private turn = 0

  /** The view's low corner moved by (dx, dy, dz) gibsons: everything held moves the other way with it. */
  rebase(dx: number, dy: number, dz: number): void {
    for (const h of this.held.values()) { h.x -= dx; h.y -= dy; h.z -= dz; h.ax -= dx; h.ay -= dy; h.az -= dz }
    if (this.lastMe) { this.lastMe.x -= dx; this.lastMe.y -= dy; this.lastMe.z -= dz }
  }

  /** Who follows you now, longest first. */
  followers(): string[] {
    return [...this.held.values()].filter((h) => h.fed || h.formed).sort((a, b) => a.since - b.since).map((h) => h.sprite.id)
  }

  step(frame: ReactFrame<S>, input: ReactInput): ReactOut<S> {
    const n = frame.count, f = ++this.frameNo
    if (this.out.offset.length < n * 3) { this.out.offset = new Float64Array(n * 3); this.out.mood = new Float32Array(n) }
    const off = this.out.offset, mood = this.out.mood
    off.fill(0, 0, n * 3); mood.fill(0, 0, n)
    const me = input.me, dt = input.dt
    // How hard you are turning: the angle your way swung through since the last frame, a second.
    this.turn = 0
    if (me && this.lastMe && dt > 0) {
      const a = Math.hypot(me.vx, me.vy, me.vz), b = Math.hypot(this.lastMe.vx, this.lastMe.vy, this.lastMe.vz)
      if (a > 1e-6 && b > 1e-6) {
        const c = Math.max(-1, Math.min(1, (me.vx * this.lastMe.vx + me.vy * this.lastMe.vy + me.vz * this.lastMe.vz) / (a * b)))
        this.turn = Math.acos(c) / dt
      }
    }
    this.lastMe = me ? { ...me } : null
    const speed = me ? Math.hypot(me.vx, me.vy, me.vz) : 0

    for (let i = 0; i < n; i++) {
      const s = frame.sprites[i]
      if (!s || s.swarm) continue
      const ax = frame.centre[i * 3], ay = frame.centre[i * 3 + 1], az = frame.centre[i * 3 + 2]
      let h = this.held.get(s.id)
      if (!h) {
        h = { sprite: s, temper: temperamentOf(s.digest), ox: 0, oy: 0, oz: 0, mood: 0, feeds: [], since: 0, fed: false, formed: false, lastFeed: -1, peel: -1, scatter: 0, backAt: 0, x: ax, y: ay, z: az, ax, ay, az, rho: frame.rho[i], seen: f, stray: false, leave: -1 }
        this.held.set(s.id, h)
      }
      // Its heading, from its agreed centre's own movement (a traveller's current).
      const hvx = dt > 0 && h.seen === f - 1 ? (ax - h.ax) / dt : 0, hvy = dt > 0 && h.seen === f - 1 ? (ay - h.ay) / dt : 0, hvz = dt > 0 && h.seen === f - 1 ? (az - h.az) / dt : 0
      h.sprite = s; h.ax = ax; h.ay = ay; h.az = az; h.rho = frame.rho[i]; h.seen = f
      this.feed(h, frame.block, input.landed)
      if (h.fed && frame.block >= 0 && frame.block > h.lastFeed + FOLLOW_BLOCKS) h.fed = false
      if (s.cls >= 10 && me) this.formation(h, me, speed, hvx, hvy, hvz, input.t)
      this.react(h, me, input, dt)
      off[i * 3] = h.ox; off[i * 3 + 1] = h.oy; off[i * 3 + 2] = h.oz
      mood[i] = h.mood
    }
    // Followers the engine no longer lists here still follow (held where they are while where you are is not known); one
    // let go goes out where it is, over LEAVE_S (drawn with show 0, so it fades); anything else not listed is let go.
    const strays: Stray<S>[] = []
    for (const [id, h] of this.held) {
      if (h.seen === f) { h.leave = -1; h.stray = false; continue }
      if (h.fed && frame.block >= 0 && frame.block > h.lastFeed + FOLLOW_BLOCKS) h.fed = false
      if (h.fed || h.formed) {
        if (me) this.react(h, me, input, dt)
        h.stray = true
        h.leave = -1
        strays.push({ sprite: h.sprite, x: h.x, y: h.y, z: h.z, rho: h.rho, mood: h.mood, show: 1 })
      } else if (h.stray && (h.leave < 0 || input.t - h.leave < LEAVE_S)) {
        if (h.leave < 0) h.leave = input.t
        h.mood += (0 - h.mood) * (1 - decay(dt, MOOD_EASE_S))
        strays.push({ sprite: h.sprite, x: h.x, y: h.y, z: h.z, rho: h.rho, mood: h.mood, show: 0 })
      } else if (f - h.seen > 2) this.held.delete(id)
    }
    this.out.strays = strays
    return this.out
  }

  /** A hop of yours landing within FEED_NEAR of its agreed centre counts its block; FEED_OF of FEED_WINDOW feeds it. */
  private feed(h: Held<S>, block: number, landed: readonly Point[]): void {
    if (block < 0 || h.sprite.wallAxis !== undefined) return
    for (const p of landed) {
      if (Math.hypot(p.x - h.ax, p.y - h.ay, p.z - h.az) > FEED_NEAR) continue
      if (h.feeds[h.feeds.length - 1] !== block) h.feeds.push(block)
      while (h.feeds.length > 0 && h.feeds[0] <= block - FEED_WINDOW) h.feeds.shift()
      if (h.feeds.length >= FEED_OF) {
        if (!h.fed && !h.formed) this.join(h)
        h.fed = true
        h.lastFeed = block
      }
    }
  }

  /** A traveller alongside you, near its heading: curious falls in, shy peels away; hard turns and stops let go. */
  private formation(h: Held<S>, me: Point & { vx: number; vy: number; vz: number }, speed: number, hvx: number, hvy: number, hvz: number, t: number): void {
    if (h.formed) {
      if (this.turn > FORM_TURN || speed < FORM_MIN_SPEED / 2) h.formed = false
      return
    }
    if (h.fed || h.temper === IGNORES || speed < FORM_MIN_SPEED) return
    const hs = Math.hypot(hvx, hvy, hvz)
    if (hs < 1e-6) return
    const along = (me.vx * hvx + me.vy * hvy + me.vz * hvz) / (speed * hs)
    const d = Math.hypot(me.x - h.x, me.y - h.y, me.z - h.z)
    if (along < FORM_ANGLE || d > FORM_NEAR + 4 * h.rho) return
    if (h.temper === CURIOUS) { this.join(h); h.formed = true } else if (h.peel < t) h.peel = t + 4
  }

  /** Becomes a follower: a fourth takes the place of the one longest with you (the last to join wins). */
  private join(h: Held<S>): void {
    const now = [...this.held.values()].filter((o) => o !== h && (o.fed || o.formed)).sort((a, b) => a.since - b.since)
    while (now.length >= FOLLOWERS_MAX) { const o = now.shift()!; o.fed = false; o.formed = false; o.feeds = [] }
    h.since = this.frameNo + Math.random() * 1e-3
  }

  /** One frame of drawing on top: following, herding or letting go; and its mood. */
  private react(h: Held<S>, me: ReactInput['me'], input: ReactInput, dt: number): void {
    const wall = h.sprite.wallAxis
    let moodTo = 0
    if ((h.fed || h.formed) && me) {
      // Its place by you: behind your way (above you while you are still, above you in formation), each follower its own,
      // and off the line from the camera to you, so never on your own place's ring (input.clear); scattered by the
      // afterburner.
      const slot = Math.max(0, this.followers().indexOf(h.sprite.id))
      const sp = Math.hypot(me.vx, me.vy, me.vz)
      const bx = sp > 1e-3 ? -me.vx / sp : 0, by = sp > 1e-3 ? -me.vy / sp : 1, bz = sp > 1e-3 ? -me.vz / sp : 0
      const d = h.sprite.digest && h.sprite.digest.length >= 24 ? h.sprite.digest : NO_DIGEST
      const sign = d[19] >= 128 ? 1 : -1
      const c = input.clear ?? 0, reach = (h.sprite.extent ?? 1) * h.rho
      let along: number, across: number, up: number, scatterBy: number
      if (c > 0) {
        // Still, you have no way: above you and to one side, as near as clears your ring.
        const still = sp <= 1e-3, k = still ? 0.72 : 1
        along = h.formed ? 0 : still ? (c + reach * 1.3 + slot * reach * 2.4) * k : c * 0.5 + reach * 1.3 + slot * reach * 2.4
        across = h.formed ? 0 : sign * (c + reach * 1.3 + slot * reach * 1.2) * k
        up = h.formed ? c + reach * 1.3 : 0
        scatterBy = 4 * c + 2 * reach
      } else {
        along = h.formed ? 0.5 : 3 + 2.5 * slot
        across = h.formed ? 2 + 4 * h.rho : ((d[19] / 255) * 2 - 1) * (2 + slot)
        up = 0
        scatterBy = SCATTER
      }
      // Across your way: perpendicular to it in the horizontal as far as there is one.
      let sx = -bz, sz = bx
      const sl = Math.hypot(sx, sz)
      if (sl > 1e-6) { sx /= sl; sz /= sl } else { sx = 1; sz = 0 }
      const burnOn = input.burn > 0.5
      if (burnOn) { h.scatter = Math.min(1, h.scatter + dt * 4); h.backAt = input.t + (d[20] / 255) * SCATTER_DELAY_S }
      else if (input.t >= h.backAt) h.scatter = Math.max(0, h.scatter - dt / 2)
      let ux = (d[21] / 255) * 2 - 1, uy = (d[22] / 255) * 2 - 1, uz = (d[23] / 255) * 2 - 1
      if (input.eye) {
        // Outward as the camera sees it: square to the line from it to you, so the scatter reads on screen.
        const e = input.eye, lx = me.x - e.x, ly = me.y - e.y, lz = me.z - e.z, L = Math.hypot(lx, ly, lz)
        if (L > 1e-6) {
          const dd = (ux * lx + uy * ly + uz * lz) / (L * L)
          ux -= dd * lx; uy -= dd * ly; uz -= dd * lz
          if (Math.hypot(ux, uy, uz) < 1e-3) { const q = ly / (L * L); ux = -q * lx; uy = 1 - q * ly; uz = -q * lz }
        }
      }
      const ul = Math.max(1e-6, Math.hypot(ux, uy, uz))
      const sc = scatterBy * h.scatter * Math.max(input.burn, h.scatter > 0 ? 0.5 : 0)
      const to = { x: me.x + bx * along + sx * across + (ux / ul) * sc, y: me.y + by * along + up + (uy / ul) * sc, z: me.z + bz * along + sz * across + (uz / ul) * sc }
      if (input.eye) offRing(to, me, input.eye, c, reach * 1.3)
      const k = 1 - decay(dt, FOLLOW_EASE_S)
      h.x += (to.x - h.x) * k; h.y += (to.y - h.y) * k; h.z += (to.z - h.z) * k
      // And on the way there: never through the ring.
      if (input.eye) { const at = { x: h.x, y: h.y, z: h.z }; if (offRing(at, me, input.eye, c, reach * 1.3)) { h.x = at.x; h.y = at.y; h.z = at.z } }
      h.ox = h.x - h.ax; h.oy = h.y - h.ay; h.oz = h.z - h.az
      moodTo = 1
    } else if (h.fed || h.formed) {
      // Following you, while where you are is not known (your avatar not drawn): held exactly where it is, to go on
      // following you from there once you are known again.
      return
    } else if (h.sprite.cls >= 10) {
      // A traveller: peeling away from you while shy and alongside, else back on its current.
      if (me && h.peel >= input.t) {
        const dx = h.x - me.x, dy = h.y - me.y, dz = h.z - me.z, dl = Math.max(1e-6, Math.hypot(dx, dy, dz))
        h.ox += (dx / dl) * HERD_SPEED * dt; h.oy += (dy / dl) * HERD_SPEED * dt; h.oz += (dz / dl) * HERD_SPEED * dt
        moodTo = -1
      } else {
        const k = decay(dt, LET_GO_S)
        h.ox *= k; h.oy *= k; h.oz *= k
      }
      h.scatter = 0
    } else {
      // Herding: the nearest player within HERD_NEAR of where it is drawn. One let go far from its agreed centre (it
      // followed you) eases back over LET_GO_S until it is within HERD_MAX: only herding's own push is capped at once.
      const was = Math.hypot(h.ox, h.oy, h.oz)
      let best: Point | null = null, bd = HERD_NEAR
      const px = h.ax + h.ox, py = h.ay + h.oy, pz = h.az + h.oz
      const consider = (p: Point): void => { const dd = Math.hypot(p.x - px, p.y - py, p.z - pz); if (dd < bd) { bd = dd; best = p } }
      if (me) consider(me)
      for (const o of input.others) consider(o)
      const w = best as Point | null
      if (w && h.temper !== IGNORES) {
        const close = 1 - bd / HERD_NEAR
        let dx = px - w.x, dy = py - w.y, dz = pz - w.z
        const dl = Math.max(1e-6, Math.hypot(dx, dy, dz))
        dx /= dl; dy /= dl; dz /= dl
        const v = HERD_SPEED * close * dt
        if (h.temper === SHY) { h.ox += dx * v; h.oy += dy * v; h.oz += dz * v; moodTo = -close }
        else {
          const stop = Math.max(CURIOUS_GAP, CURIOUS_RHO * h.rho, (input.clear ?? 0) + (h.sprite.extent ?? 1) * h.rho)
          if (bd > stop) { h.ox -= dx * v; h.oy -= dy * v; h.oz -= dz * v }
          // Coming to you, never onto your ring as the camera sees it.
          if (me && w === me && input.eye) {
            const at = { x: h.ax + h.ox, y: h.ay + h.oy, z: h.az + h.oz }
            if (offRing(at, me, input.eye, input.clear ?? 0, (h.sprite.extent ?? 1) * h.rho)) { h.ox = at.x - h.ax; h.oy = at.y - h.ay; h.oz = at.z - h.az }
          }
          moodTo = close
        }
      } else {
        const k = decay(dt, HERD_BACK_S)
        h.ox *= k; h.oy *= k; h.oz *= k
      }
      const ol = Math.hypot(h.ox, h.oy, h.oz)
      const cap = was > HERD_MAX ? Math.max(HERD_MAX, was * decay(dt, LET_GO_S)) : HERD_MAX
      if (ol > cap) { h.ox *= cap / ol; h.oy *= cap / ol; h.oz *= cap / ol }
      h.scatter = 0
    }
    if (wall === 0) h.ox = 0
    else if (wall === 1) h.oy = 0
    else if (wall === 2) h.oz = 0
    if (!(h.fed || h.formed)) { h.x = h.ax + h.ox; h.y = h.ay + h.oy; h.z = h.az + h.oz }
    h.mood += (moodTo - h.mood) * (1 - decay(dt, MOOD_EASE_S))
  }
}
