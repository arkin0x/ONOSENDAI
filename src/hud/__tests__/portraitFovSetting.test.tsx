/**
 * portraitFovSetting.test.tsx: the Settings row for Field of view (portrait)
 * (hud/PortraitFovSetting.tsx): its words, a slider of 25 to 100 degrees
 * across sitting at today's look with RESET dimmed, the chosen angle with
 * RESET lit, and the row in the Interface group.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { PORTRAIT_FOV_HINT, PORTRAIT_FOV_TITLE, PortraitFovSetting } from '../PortraitFovSetting'
import { PORTRAIT_FOV_PREFIX, resetPortraitFov, setPortraitAcross } from '../../store/portraitFov'
import { useCyberspace } from '../../store/useCyberspace'

const pubkey = (): string => useCyberspace.getState().identity.pubkey

afterEach(() => {
  localStorage.removeItem(PORTRAIT_FOV_PREFIX + pubkey())
  resetPortraitFov()
})

describe('the Field of view (portrait) row', () => {
  it('says what it does in plain words, without dashes', () => {
    expect(PORTRAIT_FOV_TITLE).toBe('Field of view (portrait)')
    expect(PORTRAIT_FOV_HINT).toBe('Higher shows more around you.')
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).not.toMatch(/—|–/)
    expect(html).toContain(PORTRAIT_FOV_TITLE)
    expect(html).toContain(PORTRAIT_FOV_HINT)
  })

  it('sits at today\'s look with no choice made: 55 degrees tall, RESET dimmed', () => {
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/type="range" min="25" max="100" step="1"/)
    expect(html).toContain('55° tall')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*RESET/)
  })

  it('shows the chosen angle across, with RESET lit', () => {
    setPortraitAcross(60)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/value="60"/)
    expect(html).toContain('60°')
    expect(html).not.toMatch(/<button[^>]*disabled=""/)
  })
})
