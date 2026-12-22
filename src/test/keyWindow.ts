/**
 * keyWindow.ts - a window that hears keys, for tests that check a key, a tap and the letter printed on the button
 * together: `vi.stubGlobal('window', w.window)`, then `w.key('KeyW')`. Capture listeners hear a key first and may stop
 * it, as on the page. With it, how such a test reads and presses a button drawn by test/elementRoot.ts.
 */

import { textOf, type Host } from './elementRoot'

type Listener = (e: unknown) => void

export interface KeyWindow {
  /** What stands in for `window`. */
  window: Record<string, unknown>
  /** What stands in for `document`: nothing over the scene. */
  document: Record<string, unknown>
  /** A key pressed (or, with `type`, let go): whether something answered it. */
  key: (code: string, more?: { type?: 'keydown' | 'keyup'; repeat?: boolean }) => boolean
}

export function keyWindow(): KeyWindow {
  const heard = new Map<string, Set<Listener>>()
  const name = (t: string, o?: unknown): string => (o === true || (typeof o === 'object' && o !== null && (o as { capture?: boolean }).capture) ? `${t}:capture` : t)
  const add = (t: string, f: Listener, o?: unknown): void => { const k = name(t, o); if (!heard.has(k)) heard.set(k, new Set()); heard.get(k)!.add(f) }
  const remove = (t: string, f: Listener, o?: unknown): void => { heard.get(name(t, o))?.delete(f) }
  const canvas = { tagName: 'CANVAS', closest: () => null }
  return {
    window: { addEventListener: add, removeEventListener: remove, innerWidth: 1440, innerHeight: 900, setTimeout, clearTimeout, setInterval, clearInterval },
    document: { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [], pointerLockElement: null, exitPointerLock: () => {}, hidden: false },
    key: (code, { type = 'keydown', repeat = false } = {}) => {
      let stopped = false
      const e = { code, key: code.replace(/^Key/, '').toLowerCase(), target: canvas, repeat, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true }, stopPropagation: () => { stopped = true }, stopImmediatePropagation: () => { stopped = true } }
      for (const f of [...(heard.get(`${type}:capture`) ?? []), ...(heard.get(type) ?? [])]) { if (stopped) break; f(e) }
      return e.defaultPrevented
    },
  }
}

/** Whether a host wears the class. */
export const wears = (h: Host, cls: string): boolean => String(h.props.className ?? '').split(' ').includes(cls)

/** The words under a host that wears `cls`, or '' where it has none: the key printed on a button. */
export function printed(h: Host, cls: string): string {
  const [hint] = h.children.filter((c): c is Host => typeof c !== 'string' && wears(c, cls))
  return hint ? textOf(hint) : ''
}

/** A finger's tap on a button that acts on the press or its lift (hooks/useRepeatable.ts), down then up. */
export function tapHost(h: Host): void {
  const e = { preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, pointerType: 'touch', button: 0, clientX: 0, clientY: 0, detail: 1, nativeEvent: {}, currentTarget: { setPointerCapture: () => {}, blur: () => {} } }
  ;(h.props.onPointerDown as ((x: unknown) => void) | undefined)?.(e)
  ;(h.props.onPointerUp as ((x: unknown) => void) | undefined)?.(e)
}
