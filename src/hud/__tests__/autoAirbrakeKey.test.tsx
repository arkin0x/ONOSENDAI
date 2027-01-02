/**
 * autoAirbrakeKey.test.tsx - AUTO AIRBRAKE on the keyboard (owner, 2027-01-02: "we need a keyboard toggle for auto
 * airbrake"): H in any hovercraft's seat flips it, as a click on the switch does, kept the same on this device; the
 * switch shows the new state and prints H with a keyboard and mouse (none under a finger); typed into a text field, H
 * is a letter and flips nothing; out of a hovercraft's seat it is nothing of the switch's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  const m = new Map<string, string>()
  g.localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))

import { renderToStaticMarkup } from 'react-dom/server'
import { RacerMiddle } from '../HoverPads'
import { autoAirbrakeOn, resetAutoAirbrakeForTest } from '../../store/autoAirbrake'
import { setFingerInput } from '../../hooks/useFingerInput'
import { walkKeyDown, walkKeyUp } from '../../hooks/useKeyboard'
import { useShip } from '../../store/useShip'
import { useCyberspace } from '../../store/useCyberspace'
import { APSIS, HORNET, NOCTURNE, UNDERTOW } from '../../lib/ships/shipDef'

const press = (code: string, repeat = false): boolean => {
  const handled = walkKeyDown({ code, repeat, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
  walkKeyUp(code)
  return handled
}
const switchHtml = (kind: string): string => renderToStaticMarkup(<RacerMiddle kind={kind} />)

beforeEach(() => {
  resetAutoAirbrakeForTest()
  setFingerInput(false)
  useCyberspace.setState({ walking: true })
})
afterEach(() => {
  useShip.setState({ seated: null })
  useCyberspace.setState({ walking: false })
  delete (globalThis as { document?: unknown }).document
  resetAutoAirbrakeForTest()
})

describe('AUTO AIRBRAKE on H', () => {
  it('flips it in every racer\'s seat, the switch showing the new state, kept as a click keeps it', () => {
    for (const k of [UNDERTOW, APSIS, NOCTURNE]) {
      useShip.setState({ seated: k })
      const was = autoAirbrakeOn()
      expect(switchHtml(k.id)).toContain(`aria-checked="${was}"`)
      expect(press('KeyH')).toBe(true)
      expect(autoAirbrakeOn()).toBe(!was)
      expect(switchHtml(k.id)).toContain(`aria-checked="${!was}"`)
      expect(switchHtml(k.id)).toContain(!was ? '>ON<' : '>OFF<')
      expect(localStorage.getItem('onosendai:autoAirbrake')).toBe(!was ? '1' : '0')
      // A held key's repeats flip nothing more.
      press('KeyH', true)
      expect(autoAirbrakeOn()).toBe(!was)
      press('KeyH')
      expect(autoAirbrakeOn()).toBe(was)
    }
  })

  it('prints H on the switch with a keyboard and mouse, none under a finger', () => {
    expect(switchHtml('undertow')).toMatch(/autobrake__cap[^>]*>.*>H</)
    expect(switchHtml('undertow')).toContain('aria-keyshortcuts="H"')
    setFingerInput(true)
    expect(switchHtml('undertow')).not.toContain('autobrake__cap')
  })

  it('typing in the chat line: H is a letter, the switch stays', () => {
    useShip.setState({ seated: APSIS })
    ;(globalThis as { document?: unknown }).document = { activeElement: { tagName: 'INPUT' } }
    const was = autoAirbrakeOn()
    press('KeyH')
    expect(autoAirbrakeOn()).toBe(was)
    expect(localStorage.getItem('onosendai:autoAirbrake')).toBeNull()
  })

  it('out of a hovercraft\'s seat H is not the switch\'s', () => {
    for (const seated of [null, HORNET]) {
      useShip.setState({ seated })
      const was = autoAirbrakeOn()
      press('KeyH')
      expect(autoAirbrakeOn()).toBe(was)
    }
  })
})
