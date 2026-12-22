/**
 * spritePress.ts - a mouse's click on a sprite, in every mode, the mouse
 * captured or free (owner, 2026-12-21: "i cant click on sprites on desktop at
 * all - cursor captured or not captured"). A finger's tap is not here: it is
 * the scene's own click (sprites/spriteTap.ts), as it was.
 *
 * A mouse could not be left to the scene's click. In MAIN a click either
 * mines at the cross (captured) or takes the mouse back (free), and in GO a
 * captured click lets the mouse go; each of those keeps the press from
 * everything in the scene (TerrainLayer.tsx `swallowed`), sprites with it. And
 * a sprite that moves is somewhere else by the time a click ends.
 *
 * So the press decides, once every other listener has had it (the window, as
 * the press bubbles), and the release confirms:
 *
 * - captured, the ray is the middle of the screen's; free, the pointer's;
 * - the sprite there is pickSprite's (sprites/spritePick.ts), unless blocks or
 *   the planet hide it;
 * - the nearest thing to the eye along the click has it (2026-12-22:
 *   over a landscape every sprite has a shard behind it). A shard,
 *   a person, a chest, a coin, a hyperjump block or a dot in front of the
 *   sprite keeps the press; behind it, the sprite does (othersTake). A
 *   finger's tap still leaves the sprite last, whatever is behind it;
 * - it takes no press that is something else's outright: a block the captured
 *   mouse can mine, LAUNCH, a prize toy, a placement's cards (`busy`);
 * - the release offers its card, wherever the sprite or the look has got to:
 *   not after a drag, and in MAIN or captured not after a press held longer
 *   than a tap. What the press did besides (took the mouse, let it go) stands;
 * - the click that follows is the sprite's: nothing else in the scene hears
 *   it (scene/sceneEvents.ts guardClick), nor does the page's own tap.
 */

import { Vector2, type Camera, type Object3D, type Ray, type Raycaster } from 'three'
import { MAX_MS, SLOP } from '../../hooks/useCanvasTap'
import type { FieldSprite } from './spriteField'
import { newLightPick, pickLight, pickSprite, PICK_HALO_MAX_MAIN, PICK_PAD_MAIN_MOUSE, type SpriteLights } from './spritePick'
import { othersTake } from './spriteTap'

export interface SpritePressSource {
  /** The scene's view: R3F's store, as `get()` hands it over. */
  view: () => { camera: Camera; size: { height: number }; gl: { domElement: HTMLCanvasElement }; raycaster: Raycaster; internal: { interaction: ReadonlyArray<Object3D> } }
  /** The lights the last frame drew, or null for none. */
  lights: () => SpriteLights | null
  /** Whether the mouse was captured as this press landed (GO lets it go at the press itself). */
  captured: () => boolean
  /** Whether the press is something else's already: a block it mines, LAUNCH, a toy, a placement, a card's own cursor. */
  busy: (captured: boolean) => boolean
  /** Whether a free click here mines when it is let go (MAIN where the mouse cannot be captured): a sprite then takes only a click on the light itself, as a finger's. */
  mines: (captured: boolean) => boolean
  /** Whether a press held longer than a tap is not one here (MAIN). */
  brief: () => boolean
  /** How far along a ray the first block that hides what is behind it lies, or null. */
  blocks: (ray: Ray) => number | null
  /** Whether a point along a ray is behind the planet or under its ground. */
  hidden: (ray: Ray, distance: number) => boolean
  /** A press on a sprite, as it lands. */
  pressed: (captured: boolean) => void
  /** Its release: the sprite clicked. */
  taken: (s: FieldSprite) => void
}

/** Whether the last press on the scene was a mouse's on a sprite. Until the next press. */
let took = false

/** Whether the press now on the scene, or the last one, was a mouse's click on a sprite: its click is nothing else's. */
export function spritePressTook(): boolean {
  return took
}

type Win = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

/** Hear the mouse's presses on `win`; returns what stops it. */
export function installSpritePress(win: Win, src: SpritePressSource): () => void {
  const pick = newLightPick()
  const at = new Vector2()
  let press: { id: number; x: number; y: number; t: number; captured: boolean; sprite: FieldSprite } | null = null

  /** The sprite a press at `e` is on, or null: nothing is read past the first thing that says no. */
  const under = (e: PointerEvent, captured: boolean): FieldSprite | null => {
    const l = src.lights()
    if (!l || !(l.n > 0) || src.busy(captured)) return null
    const v = src.view()
    if (captured) at.set(0, 0)
    else {
      const r = v.gl.domElement.getBoundingClientRect()
      if (!(r.width > 0 && r.height > 0)) return null
      at.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2)
    }
    v.raycaster.setFromCamera(at, v.camera)
    const ray = v.raycaster.ray
    const o = ray.origin, d = ray.direction
    // CSS pixels a world unit covers at a depth of one: half the view's height over the tangent of half its angle.
    const pxPerUnit = v.size.height * 0.5 * v.camera.projectionMatrix.elements[5]
    const mines = src.mines(captured)
    const hit = mines
      ? pickLight(l.head, l.look, l.n, l.m, o.x, o.y, o.z, d.x, d.y, d.z, pxPerUnit, PICK_PAD_MAIN_MOUSE, pick, PICK_HALO_MAX_MAIN, l.tail)
      : pickSprite(l, o.x, o.y, o.z, d.x, d.y, d.z, pxPerUnit, pick)
    if (!hit) return null
    const wall = src.blocks(ray)
    if (wall !== null && wall < pick.distance) return null
    if (src.hidden(ray, pick.distance)) return null
    if (othersTake(v.raycaster, v.internal.interaction, wall ?? Infinity, pick.distance)) return null
    return l.spriteOf(pick.instance) as FieldSprite | null
  }

  const reset = (): void => { took = false; press = null }
  const down = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target !== src.view().gl.domElement) return
    const captured = src.captured()
    const sprite = under(e, captured)
    if (!sprite) return
    took = true
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, captured, sprite }
    src.pressed(captured)
  }
  const drop = (): void => { press = null; took = false }
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    // A drag is the camera's. Captured, the pointer has no place and the mouse only looks: a hand following a sprite turns the view as it clicks.
    if (press && !press.captured && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) drop()
  }
  const up = (ev: Event): void => {
    const e = ev as PointerEvent
    const p = press
    if (!p || e.pointerId !== p.id || e.button !== 0) return
    press = null
    if ((p.captured || src.brief()) && e.timeStamp - p.t > MAX_MS) { took = false; return }
    src.taken(p.sprite)
  }
  win.addEventListener('pointerdown', reset, { capture: true, passive: true })
  win.addEventListener('pointerdown', down, { passive: true })
  win.addEventListener('pointermove', move, { capture: true, passive: true })
  win.addEventListener('pointerup', up, { capture: true, passive: true })
  win.addEventListener('pointercancel', drop, { capture: true, passive: true })
  return () => {
    reset()
    win.removeEventListener('pointerdown', reset, { capture: true })
    win.removeEventListener('pointerdown', down)
    win.removeEventListener('pointermove', move, { capture: true })
    win.removeEventListener('pointerup', up, { capture: true })
    win.removeEventListener('pointercancel', drop, { capture: true })
  }
}
