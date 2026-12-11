/**
 * reticleEngine.test.ts - which way MAIN's reticle is drawn (lib/reticleEngine.ts; review of #1239): the threshold
 * only where the browser shows it is Blink and shows no sign of WebKit; the blend that shipped first everywhere else,
 * Safari on the Mac and every browser on an iPhone or iPad above all, so the aim is never blank there. The class it
 * sets is what selects the blend or the threshold in styles.css (src/hooks/__tests__/virtualCursor.test.ts reads the
 * rules; src/terrain/__tests__/reticleTriangle.test.ts draws both).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { THRESHOLD_CLASS, looksWebKit, markReticleEngine, thresholdReticle, type EngineSigns } from '../reticleEngine'

const UA = {
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipadAsMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
}

const blink = (ua: string): EngineSigns => ({ win: {}, nav: { userAgent: ua, vendor: 'Google Inc.', userAgentData: { brands: [] }, maxTouchPoints: 0 }, videoProto: {} })
const safari = (ua: string, touch = 0): EngineSigns => ({ win: { GestureEvent: class {} }, nav: { userAgent: ua, vendor: 'Apple Computer, Inc.', maxTouchPoints: touch }, videoProto: { webkitSetPresentationMode: () => {} } })

describe('which reticle', () => {
  it('Blink (Chrome on a Mac or Android, Edge) draws the threshold', () => {
    for (const ua of [UA.chromeMac, UA.chromeAndroid, UA.edge]) expect(thresholdReticle(blink(ua))).toBe(true)
  })

  it('WebKit draws the blend: Safari on a Mac, on an iPhone, an iPad asking as a Mac, and Chrome on iOS (WebKit too)', () => {
    expect(thresholdReticle(safari(UA.safariMac))).toBe(false)
    expect(thresholdReticle(safari(UA.safariIphone, 5))).toBe(false)
    expect(thresholdReticle(safari(UA.ipadAsMac, 5))).toBe(false)
    expect(thresholdReticle({ win: { GestureEvent: class {} }, nav: { userAgent: UA.chromeIos, vendor: 'Apple Computer, Inc.', maxTouchPoints: 5 }, videoProto: {} })).toBe(false)
  })

  it('any one sign of WebKit is enough, even where something says it is Blink', () => {
    const base = blink(UA.chromeMac)
    expect(thresholdReticle({ ...base, win: { GestureEvent: class {} } })).toBe(false)
    expect(thresholdReticle({ ...base, win: { webkitConvertPointFromNodeToPage: () => {} } })).toBe(false)
    expect(thresholdReticle({ ...base, videoProto: { webkitSetPresentationMode: () => {} } })).toBe(false)
    expect(thresholdReticle({ ...base, nav: { ...base.nav, vendor: 'Apple Computer, Inc.' } })).toBe(false)
    expect(thresholdReticle({ ...base, nav: { ...base.nav, userAgent: UA.safariIphone } })).toBe(false)
    expect(thresholdReticle({ ...base, nav: { ...base.nav, userAgent: UA.chromeIos } })).toBe(false)
    expect(thresholdReticle({ ...base, nav: { ...base.nav, maxTouchPoints: 5 } })).toBe(false)
    expect(looksWebKit(blink(UA.chromeMac))).toBe(false)
  })

  it('no sign of Blink (Firefox, an old browser, a user agent alone) draws the blend', () => {
    expect(thresholdReticle({ win: {}, nav: { userAgent: UA.firefox, vendor: '' }, videoProto: {} })).toBe(false)
    expect(thresholdReticle({ win: {}, nav: { userAgent: UA.chromeMac, vendor: 'Google Inc.' }, videoProto: {} })).toBe(false)
  })
})

describe('the class on the page\'s root', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const page = (signs: EngineSigns): Set<string> => {
    const classes = new Set<string>()
    vi.stubGlobal('window', { ...signs.win, HTMLVideoElement: { prototype: signs.videoProto ?? {} } })
    vi.stubGlobal('navigator', signs.nav)
    vi.stubGlobal('document', { documentElement: { classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c) } } } })
    return classes
  }

  it('is set for Blink, and left off for WebKit, which gets the blend', () => {
    const chrome = page(blink(UA.chromeMac))
    expect(markReticleEngine()).toBe(true)
    expect(chrome.has(THRESHOLD_CLASS)).toBe(true)
    const iphone = page(safari(UA.safariIphone, 5))
    expect(markReticleEngine()).toBe(false)
    expect(iphone.has(THRESHOLD_CLASS)).toBe(false)
  })

  it('anything that goes wrong leaves it off: the blend', () => {
    vi.stubGlobal('window', { HTMLVideoElement: { prototype: {} } })
    vi.stubGlobal('navigator', { userAgentData: {} })
    vi.stubGlobal('document', { documentElement: { classList: { toggle: () => { throw new Error('no root') } } } })
    expect(markReticleEngine()).toBe(false)
  })
})
