/**
 * rightShip.ts - RIGHT SHIP (owner, 2026-12-31: "add a button that appears in the top right underneath the 3D compass
 * that rights your ship to a Y up orientation"): righting a ship is the sailor's word for bringing it upright again.
 *
 * | | |
 * |---|---|
 * | shows | in a ship that flies, its top more than RIGHT_SHIP_TILT (15 degrees) off upright; held in an orbit, turned more than that from the orbit's own upright (belly to the core, nose along the lane) |
 * | a press, or Ctrl tapped alone | flying: upright on the world's up over RIGHT_SHIP_S, the heading kept (store/shipAttitude.ts shipRightStart); held in an orbit: home now, where the 15 minutes' return would take it (store/shipOrbit.ts orbitRight) |
 * | the button | hud/RightShipButton.tsx, under the compass |
 *
 * The key is Ctrl tapped on its own (owner, 2026-12-31: "CTRL", which nothing else uses alone): pressed and let go
 * with no other key or press between, so Ctrl+W, Ctrl+R, Ctrl+C and a Ctrl+click never right the ship and the
 * browser's own combinations still work; never while typing (rightShipCtrl).
 *
 * The store says only whether it shows, written as that changes (rightShipFrame, each frame of the walk).
 */

import { create } from 'zustand'
import type { AxisDirection } from '../lib/space'
import { RIGHT_SHIP_S, RIGHT_SHIP_TILT, shipAtt, shipRightStart, shipRighting, shipTilt } from './shipAttitude'
import { orbitHeld, orbitRight, orbitTilt } from './shipOrbit'

export const useRightShip = create<{ shows: boolean }>(() => ({ shows: false }))

/** Each frame of the walk: whether RIGHT SHIP shows, `up` the world's up (the walk's own: lib/walkDown.ts). */
export function rightShipFrame(up: AxisDirection): void {
  let shows = false
  if (shipAtt.on && !shipRighting()) shows = orbitHeld() ? orbitTilt() > RIGHT_SHIP_TILT : shipTilt(up) > RIGHT_SHIP_TILT
  if (useRightShip.getState().shows !== shows) useRightShip.setState({ shows })
}

/** Right the ship (the button), `up` the world's up. False when there is no ship to right. */
export function rightShip(up: AxisDirection): boolean {
  if (!shipAtt.on) return false
  if (orbitHeld()) return orbitRight(RIGHT_SHIP_S)
  return shipRightStart(up)
}

/** The key's name as the button prints it. */
export const RIGHT_SHIP_KEY = 'CTRL'

const isCtrl = (code: string): boolean => code === 'ControlLeft' || code === 'ControlRight'

/** Typing in a field (a chat, a name, a search): no key rights the ship. */
function typing(): boolean {
  if (typeof document === 'undefined') return false
  const el = document.activeElement as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true
}

/**
 * Ctrl tapped alone: `down` and `up` for each key event, `other()` for anything else in between (a press, the wheel,
 * focus lost). Fires `fire` when Ctrl comes up with nothing else since it went down.
 */
export function ctrlTap(fire: () => void): { down: (e: { code: string; altKey: boolean; metaKey: boolean; shiftKey: boolean; repeat?: boolean }) => void; up: (e: { code: string }) => void; other: () => void } {
  let armed = false
  return {
    down: (e) => {
      if (isCtrl(e.code)) { if (!e.repeat) armed = !e.altKey && !e.metaKey && !e.shiftKey && !typing() }
      else armed = false
    },
    up: (e) => {
      if (!isCtrl(e.code)) return
      const go = armed && !typing()
      armed = false
      if (go) fire()
    },
    other: () => { armed = false },
  }
}
