/**
 * rightShipButton.test.tsx - the one slot under the compass while you fly a ship (hud/RightShipButton.tsx; owner,
 * 2027-01-01): RIGHT SHIP with the ship's wheel while tipped and unlocked, as before; LOCK UPRIGHT with LockOpen while
 * unlocked and upright; LOCKED in gold with Lock once locked. The CTRL key printed in every state, both words in one cell so the
 * button is the same width in each (every word in one cell), and nothing at all out of a flying seat.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

// A server render reads a store's initial state; here it reads the live one (as agentUpdateNotice.test.tsx does).
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { renderToStaticMarkup } from 'react-dom/server'
import { RightShipButton } from '../RightShipButton'
import { useRightShip } from '../../store/rightShip'
import { resetLockUprightForTest, setLockUpright } from '../../store/lockUpright'
import { useShip } from '../../store/useShip'
import { SAILFIN } from '../../lib/ships/shipDef'

const draw = (hidden = false): string => renderToStaticMarkup(<RightShipButton hidden={hidden} />)
const cls = (html: string): string[] => (/class="([^"]*)"/.exec(html)?.[1] ?? '').split(' ')

afterEach(() => { useShip.setState({ seated: null }); useRightShip.setState({ shows: false }); resetLockUprightForTest() })

describe('RIGHT SHIP / LOCK UPRIGHT, one slot', () => {
  it('nothing out of a flying seat', () => {
    expect(draw()).toBe('')
  })

  it('tipped and unlocked: RIGHT SHIP, the ship\'s wheel, CTRL, as before', () => {
    useShip.setState({ seated: SAILFIN })
    useRightShip.setState({ shows: true })
    const html = draw()
    expect(cls(html)).toEqual(expect.arrayContaining(['rightship', 'chamfered', 'is-on', 'is-right']))
    expect(cls(html)).not.toContain('is-locked')
    expect(html).toContain('lucide-ship-wheel')
    expect(html).toContain('<span class="rightship__word">RIGHT SHIP</span>')
    expect(html).toContain('<span class="rightship__word is-spare">LOCK UPRIGHT</span>')
    expect(html).toContain('<span class="rightship__word is-spare">LOCKED</span>')
    expect(html).toContain('<kbd class="rightship__key" aria-hidden="true">CTRL</kbd>')
    expect(html).toContain('aria-keyshortcuts="Control"')
  })

  it('upright and unlocked: LOCK UPRIGHT, white, LockOpen, not pressed, CTRL', () => {
    useShip.setState({ seated: SAILFIN })
    const html = draw()
    expect(cls(html)).toEqual(expect.arrayContaining(['is-on', 'is-lock']))
    expect(cls(html)).not.toContain('is-locked')
    expect(html).toContain('lucide-lock-open')
    expect(html).toContain('<span class="rightship__word">LOCK UPRIGHT</span>')
    expect(html).toContain('<span class="rightship__word is-spare">RIGHT SHIP</span>')
    expect(html).toContain('<span class="rightship__word is-spare">LOCKED</span>')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('>CTRL</kbd>')
  })

  it('locked: LOCKED, gold (is-locked), Lock, pressed, CTRL; RIGHT SHIP never over it', () => {
    useShip.setState({ seated: SAILFIN })
    setLockUpright(true)
    const html = draw()
    expect(cls(html)).toEqual(expect.arrayContaining(['is-on', 'is-lock', 'is-locked']))
    expect(html).toMatch(/lucide-lock(?!-open)/)
    expect(html).not.toContain('lucide-lock-open')
    expect(html).toContain('<span class="rightship__word">LOCKED</span>')
    expect(html).toContain('<span class="rightship__word is-spare">LOCK UPRIGHT</span>')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('>CTRL</kbd>')
  })

  it('all three words in every state (the width never changes), faded in place under a card or menu', () => {
    useShip.setState({ seated: SAILFIN })
    for (const [right, locked] of [[true, false], [false, false], [false, true]]) {
      useRightShip.setState({ shows: right })
      setLockUpright(locked)
      const html = draw()
      expect(html).toContain('>RIGHT SHIP</span>')
      expect(html).toContain('>LOCK UPRIGHT</span>')
      expect(html).toContain('>LOCKED</span>')
      expect(html.match(/class="rightship__word"/g)).toHaveLength(1)
    }
    setLockUpright(false)
    const hidden = draw(true)
    expect(cls(hidden)).not.toContain('is-on')
    expect(hidden).toContain('tabindex="-1"')
  })
})
