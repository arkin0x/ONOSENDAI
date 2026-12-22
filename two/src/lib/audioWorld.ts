/**
 * audioWorld.ts: hearing hidden audio where it is hidden (DECK-0007 §4, §5;
 * arkinox's rulings of 2026-10-23), as arithmetic the scene feeds.
 *
 * The CAMERA is the ears (D3): in WALK mode that is the avatar's eyes, and
 * in an orbiting view the camera itself, so zooming out takes the ear away.
 * The scene is drawn in rebased units, one unit to 2^scaleExp gibsons along
 * each view axis (lib/space itemCentre), so the camera's offset from a source
 * in the scene is turned back into gibsons on the cyberspace axes, in the
 * source's region frame (lib/audioItem), and the fade is measured there. So
 * the sphere and the fade stay the same size in gibsons at every zoom.
 *
 * planWorld is one tick of the world's sound: which sources start, which
 * stop, and how loud each one is. Loops sound while they are heard; a
 * one-shot starts on its trigger (lib/audioTrigger) and plays to its end at
 * the loudness of where you are; nothing without autoplay sounds here at all.
 */

import { audioGain, fadeEndCap, fadeEndRadius, fadeRadius, placedStepGibsons, sourceLocal, type AudioItem, type Local } from './audioItem'
import { hasTrigger, stepTrigger, TRIGGER_START, type TriggerState } from './audioTrigger'
import type { Position, ViewAxes } from './space'

/**
 * Where a scene point is in a source's region frame, in gibsons: the source's
 * own point there, plus the scene offset turned back onto the cyberspace axes
 * (each view axis is one cyberspace axis, possibly flipped) and scaled by
 * 2^scaleExp.
 */
export function listenerLocal(scene: readonly [number, number, number], sourceScene: readonly [number, number, number], source: Local, axes: ViewAxes, scaleExp: number): Local {
  const out: [number, number, number] = [source[0], source[1], source[2]]
  const unit = 2 ** scaleExp
  const index = { x: 0, y: 1, z: 2 } as const
  ;[axes.right, axes.up, axes.out].forEach((a, i) => {
    out[index[a.axis]] += (scene[i] - sourceScene[i]) * a.dir * unit
  })
  return out
}

/** What a listener hears of one source: how loud (§4.2), and whether it stands in the sphere (§5.2). */
export interface Heard {
  gain: number
  inSphere: boolean
}

/** Each item's spheres, kept by its audio object, with what they were worked out from. */
const spheresOf = new WeakMap<object, { at: Position; height: number; fade: number | undefined; fadeEnd: number | undefined; spheres: { inner: number; outer: number } }>()

/**
 * The two spheres of a source, in gibsons: full volume inside `inner`, silent
 * from `outer` out, each held at its cap (owner, 2026-12-03: fadeCap,
 * fadeEndCap), however large the item's `fade` and `fade-end`.
 * Kept per item (by its audio object), since the world asks for every source
 * ten times a second and the step is read off the coordinate.
 */
export function sourceSpheres(a: Pick<AudioItem, 'fade' | 'fadeEnd'>, at: Position, height: number): { inner: number; outer: number } {
  const c = spheresOf.get(a)
  if (c && c.height === height && c.fade === a.fade && c.fadeEnd === a.fadeEnd && c.at.x === at.x && c.at.y === at.y && c.at.z === at.z) return c.spheres
  const source = sourceLocal(at, height)
  const inner = fadeRadius(a.fade, source, height)
  // Both held at their caps (fadeCap inside fadeRadius, fadeEndCap here), whoever wrote them: an old or foreign item cannot blanket the map.
  const spheres = { inner, outer: fadeEndRadius(a.fadeEnd, inner, placedStepGibsons(at, height), fadeEndCap(height)) }
  spheresOf.set(a, { at, height, fade: a.fade, fadeEnd: a.fadeEnd, spheres })
  return spheres
}

/**
 * How one source sounds at a listener, its walk-only gate applied: outside
 * first person it is not heard at all (§4.5). The full-volume sphere is the
 * trigger zone; since 2026-12-03 it may reach past the region's walls (up to
 * its cap, fadeRadius), and entering it there counts too.
 */
export function hearSource(a: Pick<AudioItem, 'fade' | 'fadeEnd' | 'walkOnly'>, at: Position, height: number, listener: Local, walking: boolean): Heard {
  if (a.walkOnly && !walking) return { gain: 0, inSphere: false }
  const source = sourceLocal(at, height)
  const { inner, outer } = sourceSpheres(a, at, height)
  const d = Math.hypot(listener[0] - source[0], listener[1] - source[1], listener[2] - source[2])
  return { gain: audioGain(source, listener, inner, outer), inSphere: d <= inner }
}

/** One source in the world this tick. */
export interface WorldSource {
  key: string
  /** What its trigger record is kept by: the item's lineage id. */
  lineage: string
  audio: Pick<AudioItem, 'autoplay' | 'loop' | 'retrigger' | 'walkOnly'>
  heard: Heard
}

/** What carries from one tick to the next. */
export interface WorldMemory {
  triggers: Map<string, TriggerState>
  /** When a loop last went silent, ms, while it still plays. */
  quietSince: Map<string, number>
}

export function freshMemory(): WorldMemory {
  return { triggers: new Map(), quietSince: new Map() }
}

/** How long a loop may be silent before its voice is let go, ms: walking along a wall does not restart it. */
export const QUIET_MS = 2000

/**
 * How many sources are heard at once (arkinox's step 3): the loudest few
 * where you are. The rest are silent until they are among the loudest; a
 * loop pushed out lets go after QUIET_MS, and a one-shot already playing
 * plays on silent to its end, so at most a few more are held than heard.
 */
export const MAX_VOICES = 4

/** How much louder a newcomer must be to take a playing voice's slot. */
export const PLAYING_MARGIN = 1.1

export interface WorldPlan {
  /** Start these now; a one-shot marked `fired` is the once-trigger that just fired. */
  start: Array<{ key: string; oneShot: boolean; lineage: string }>
  stop: string[]
  /** How loud every source that plays, or starts, should be. */
  gains: Map<string, number>
}

/**
 * One tick. `playing` is every source with a voice (starting, waiting for a
 * tap, or sounding), and `pending` those of them that have not sounded yet;
 * `fired` reads this device's once-trigger record. Sources not in `sources`
 * any more (gone from the world, muted, another plane, TV turned on) stop.
 * A one-shot that has not sounded yet stops when the listener leaves its
 * sphere: a tap later must not start it out there, unheard, and spend its
 * once-trigger.
 */
export function planWorld(sources: readonly WorldSource[], playing: ReadonlySet<string>, fired: (lineage: string) => boolean, now: number, memory: WorldMemory, pending: ReadonlySet<string> = new Set(), limit = MAX_VOICES): WorldPlan {
  const plan: WorldPlan = { start: [], stop: [], gains: new Map() }
  const present = new Set<string>()
  // First, each one-shot's trigger, so it is known which want to sound: a
  // one-shot that is neither playing nor firing does not take a slot.
  const fires = new Map<string, boolean>()
  for (const s of sources) {
    if (!s.audio.autoplay) continue
    present.add(s.key)
    if (s.audio.loop || !hasTrigger(s.audio)) continue
    const step = stepTrigger(s.audio, memory.triggers.get(s.key) ?? TRIGGER_START, { inSphere: s.heard.inSphere, walking: true, fired: fired(s.lineage) })
    memory.triggers.set(s.key, step.state)
    fires.set(s.key, step.fire)
  }
  // The loudest few of those that sound or would (MAX_VOICES); every other
  // source is heard as silent this tick. A one-shot firing now comes first:
  // its trigger is a moment, and losing it to a loop would spend its entry
  // unheard. A voice already playing holds its slot against one only a
  // little louder (PLAYING_MARGIN), so near-equals do not swap every tick;
  // ties go by key.
  const wants = (s: WorldSource): boolean => s.heard.gain > 0 && (s.audio.loop || playing.has(s.key) || fires.get(s.key) === true)
  const firing = (s: WorldSource): number => (!s.audio.loop && fires.get(s.key) === true && !playing.has(s.key) ? 1 : 0)
  const score = (s: WorldSource): number => s.heard.gain * (playing.has(s.key) ? PLAYING_MARGIN : 1)
  const loudest = new Set(
    sources.filter((s) => s.audio.autoplay && wants(s))
      .sort((a, b) => firing(b) - firing(a) || score(b) - score(a) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .slice(0, Math.max(0, limit))
      .map((s) => s.key),
  )
  for (const s of sources) {
    if (!s.audio.autoplay) continue
    const heardHere = loudest.has(s.key)
    const g = heardHere ? s.heard.gain : 0
    if (s.audio.loop) {
      if (g > 0) memory.quietSince.delete(s.key)
      if (playing.has(s.key)) {
        if (g > 0) plan.gains.set(s.key, g)
        else {
          const since = memory.quietSince.get(s.key) ?? now
          memory.quietSince.set(s.key, since)
          if (now - since >= QUIET_MS) { plan.stop.push(s.key); memory.quietSince.delete(s.key) } else plan.gains.set(s.key, 0)
        }
      } else if (g > 0) {
        plan.start.push({ key: s.key, oneShot: false, lineage: s.lineage })
        plan.gains.set(s.key, g)
      }
      continue
    }
    if (!hasTrigger(s.audio)) continue
    if (playing.has(s.key)) {
      if (pending.has(s.key) && !s.heard.inSphere) plan.stop.push(s.key)
      else plan.gains.set(s.key, g)
    } else if (fires.get(s.key) && heardHere) {
      plan.start.push({ key: s.key, oneShot: true, lineage: s.lineage })
      plan.gains.set(s.key, g)
    }
  }
  for (const key of playing) if (!present.has(key)) plan.stop.push(key)
  for (const key of [...memory.triggers.keys()]) if (!present.has(key)) memory.triggers.delete(key)
  for (const key of [...memory.quietSince.keys()]) if (!present.has(key)) memory.quietSince.delete(key)
  return plan
}

/**
 * How far Cyberspace TV's music steps down while hidden audio is heard
 * (arkinox, 2026-10-23: TV ducking): to this share of its own volume, so the
 * found sound is not drowned and the music does not stop.
 */
export const DUCKED = 0.3

/** Whether TV's music should step down: some hidden audio sounds louder than a whisper. */
export function shouldDuck(gains: Iterable<number>, cardPlaying: boolean): boolean {
  if (cardPlaying) return true
  for (const g of gains) if (g > 0.05) return true
  return false
}
