/**
 * portraitFovSetting.test.tsx: the Settings row for Field of view (portrait)
 * (hud/PortraitFovSetting.tsx): its words, a slider that runs only as far
 * as the scene canvas's shape lets the camera go, sitting at its top (the
 * widest the screen allows) with RESET dimmed and back there after RESET, the angle the camera really got with RESET lit, and the
 * note and dimming while the canvas is wide.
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

import { PORTRAIT_FOV_HINT, PORTRAIT_FOV_TITLE, PORTRAIT_FOV_WIDE_NOTE, PortraitFovSetting } from '../PortraitFovSetting'
import { PORTRAIT_FOV_PREFIX, noteSceneSize, resetPortraitFov, setPortraitAcross } from '../../store/portraitFov'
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

  it('sits at the top with no choice made: 76 across, 120 degrees tall, RESET dimmed', () => {
    noteSceneSize(412, 915)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/type="range" min="25" max="76" step="1"/)
    expect(html).toMatch(/value="76"/)
    expect(html).toContain('>76°<')
    expect(html).toContain('120° tall')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*RESET/)
  })

  it('goes back to the top after RESET', () => {
    noteSceneSize(412, 915)
    setPortraitAcross(40)
    expect(renderToStaticMarkup(<PortraitFovSetting />)).toMatch(/value="40"/)
    setPortraitAcross(null)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/value="76"/)
    expect(html).toContain('120° tall')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*RESET/)
  })

  it('shows the chosen angle across, with RESET lit', () => {
    setPortraitAcross(60)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/value="60"/)
    expect(html).toContain('60°')
    expect(html).not.toMatch(/<button[^>]*disabled=""/)
  })

  it('runs only as far as a 412 by 915 canvas lets the camera go, and says the angle it really got', () => {
    noteSceneSize(412, 915)
    setPortraitAcross(100)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/min="25" max="76"/)
    expect(html).toMatch(/value="76"/)
    expect(html).toContain('>76°<')
    expect(html).toContain('120° tall')
    expect(html).not.toContain('100°')
  })

  it('starts higher on a near-square upright canvas, where 25 is really 31 across', () => {
    noteSceneSize(800, 900)
    setPortraitAcross(25)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toMatch(/min="31" max="100"/)
    expect(html).toMatch(/value="31"/)
    expect(html).toContain('>31°<')
    expect(html).toContain('35° tall')
  })

  it('follows the canvas, not a guess: a new canvas size changes the range', () => {
    noteSceneSize(412, 915)
    const tall = renderToStaticMarkup(<PortraitFovSetting />)
    noteSceneSize(600, 900)
    const shorter = renderToStaticMarkup(<PortraitFovSetting />)
    expect(tall).toMatch(/max="76"/)
    expect(shorter).toMatch(/max="98"/)
  })

  it('on a wide canvas says it is for the phone held upright and dims the slider, which still moves', () => {
    noteSceneSize(1280, 800)
    const html = renderToStaticMarkup(<PortraitFovSetting />)
    expect(html).toContain(PORTRAIT_FOV_WIDE_NOTE)
    expect(html).toMatch(/class="ui-field pfov is-wide"/)
    expect(html).not.toMatch(/<input[^>]*disabled/)
    expect(html).not.toMatch(/—|–/)
    noteSceneSize(412, 915)
    const upright = renderToStaticMarkup(<PortraitFovSetting />)
    expect(upright).not.toContain(PORTRAIT_FOV_WIDE_NOTE)
    expect(upright).not.toContain('is-wide')
  })
})
