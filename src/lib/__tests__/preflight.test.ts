/**
 * preflight.test.ts: index.html's preflight, the plain ES5 script that runs
 * before any of the app (README "Browsers"; arkinox, 2026-11-23, an old iPad:
 * "the tour basically didnt draw everything").
 *
 * - It is ES5, so the oldest Safari can run it and say why the app cannot.
 * - A browser without WebGL 2, or without the JavaScript of Safari 15.4, gets
 *   a page in words in place of the wordmark, and main.tsx starts nothing.
 * - A browser that can run the app gets nothing from it but the watch: when
 *   the app's first script never runs, or its chunk fails, the page says it
 *   could not start, with RELOAD; never over an app that has drawn.
 * - The app's own code keeps to what Safari 15.4 can parse and run: no regex
 *   lookbehind (Safari 16.4) and none of the newer built-ins listed below.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../..')
const SRC = path.join(ROOT, 'src')
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
const script = html.match(/<script id="preflight">([\s\S]*?)<\/script>/)?.[1] ?? ''

/** What #root holds before the app draws: the wordmark (its markup is bootSequence.test's to check). */
const WORDMARK = '<div class="wordmark"></div>'

interface Page {
  __onosendaiUnsupported?: string[]
  __onosendaiRan?: boolean
  onosendaiCannotStart?: (reason?: string) => void
}

/** Runs the preflight in a page of its own. `strip` runs first, in that page, to take away what an older browser lacks. */
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 15_8 like Mac OS X)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'

/** A localStorage of its own per page; `null` is a browser that throws on it (a private window, blocked site data). */
function storage(init: Record<string, string> | null) {
  if (init === null) return { getItem: () => { throw new Error('SecurityError') }, setItem: () => { throw new Error('SecurityError') } }
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) }, map: m }
}

/** What navigator.platform says on the device that sends `ua`. */
function platformOf(ua: string): string {
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad|Macintosh/.test(ua)) return 'MacIntel'
  if (/Windows/.test(ua)) return 'Win32'
  return 'Linux armv8l'
}

function run({ webgl2 = true, strip = '', drawn = false, parsed = true, ua = ANDROID, platform = undefined as string | undefined, touch = undefined as number | undefined, search = '', stored = {} as Record<string, string> | null | 'getter' } = {}) {
  const listeners: Record<string, Array<(e?: unknown) => void>> = {}
  const timers: Array<() => void> = []
  const root = { innerHTML: WORDMARK }
  // `parsed` false: the script runs in the head, as it does in a browser, before #root exists.
  let rootThere = parsed
  const docListeners: Record<string, Array<() => void>> = {}
  // Where LOAD ANYWAY sends the page: a reload, or a new address.
  const nav = { search, pathname: '/C/abc', hash: '#h', reloads: 0, href: '', reload() { nav.reloads++ } }
  const page: Record<string, unknown> = {
    // A phone or tablet reports touch points; a Mac reports none.
    navigator: { userAgent: ua, platform: platform ?? platformOf(ua), maxTouchPoints: touch ?? (/iPhone|iPad|Android/.test(ua) ? 5 : 0) },
    location: nav,
    document: {
      getElementById: (id: string) => (id === 'root' && rootThere ? root : null),
      addEventListener: (type: string, fn: () => void) => { (docListeners[type] ??= []).push(fn) },
    },
    addEventListener: (type: string, fn: (e?: unknown) => void) => { (listeners[type] ??= []).push(fn) },
    setTimeout: (fn: () => void) => { timers.push(fn) },
  }
  // 'getter': a browser where even reading localStorage throws.
  const store = stored === 'getter' ? null : storage(stored)
  if (store) page.localStorage = store
  else Object.defineProperty(page, 'localStorage', { get() { throw new Error('SecurityError') } })
  if (drawn) page.__onosendaiDrawn = true
  if (webgl2) page.WebGL2RenderingContext = function WebGL2RenderingContext() {}
  page.window = page
  const ctx = vm.createContext(page)
  // structuredClone is the host's, not the language's: the page has it unless stripped.
  vm.runInContext('window.structuredClone = function (v) { return v };' + strip, ctx)
  vm.runInContext(script, ctx)
  const fire = (type: string, e?: unknown): void => {
    if (type === 'DOMContentLoaded') { rootThere = true; for (const fn of docListeners[type] ?? []) fn(); return }
    for (const fn of listeners[type] ?? []) fn(e)
  }
  const elapse = (): void => { for (const fn of timers.splice(0)) fn() }
  return { page: page as Page & { onosendaiLoadAnyway?: () => void }, root, fire, elapse, store, nav }
}

describe('the preflight', () => {
  it('is in the head, before the app, and plain ES5', () => {
    expect(script.length).toBeGreaterThan(200)
    expect(html.indexOf('<script id="preflight">')).toBeLessThan(html.indexOf('</head>'))
    expect(html.indexOf('<script id="preflight">')).toBeLessThan(html.indexOf('<script type="module"'))
    expect(script).not.toMatch(/`/)
    // esbuild refuses to lower let, const, arrows and classes to ES5: any of them throws here.
    expect(() => transformSync(script, { target: 'es5', loader: 'js' })).not.toThrow()
  })

  it('leaves a browser that can run the app alone, and only watches', () => {
    const { page, root } = run()
    expect(page.__onosendaiUnsupported).toBeUndefined()
    expect(typeof page.onosendaiCannotStart).toBe('function')
    expect(root.innerHTML).toBe(WORDMARK)
  })

  it('says in words that a browser without WebGL 2 cannot run it, and what can', () => {
    const { page, root } = run({ webgl2: false, ua: IPAD, search: '?apple=1' })
    expect(page.__onosendaiUnsupported).toEqual(['3D graphics (WebGL 2)'])
    expect(root.innerHTML).toMatch(/class="cannot-run"/)
    expect(root.innerHTML).toMatch(/can’t run in this browser/)
    expect(root.innerHTML).toMatch(/missing 3D graphics \(WebGL 2\)/)
    expect(root.innerHTML).toMatch(/iOS or iPadOS 15\.4 or newer/)
    // An Apple device without WebGL 2 may be in Lockdown Mode.
    expect(root.innerHTML).toMatch(/Lockdown Mode/)
    expect(root.innerHTML).not.toMatch(/RELOAD/)
  })

  it('holds every Apple device at the door: iPhone, iPad (which says Macintosh) and Mac', () => {
    for (const ua of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      IPAD,
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7; rv:133.0) Gecko/20100101 Firefox/133.0',
      // Chrome on an iPhone is CriOS: Safari underneath.
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    ]) {
      const { page, root } = run({ ua })
      expect(page.__onosendaiUnsupported, ua).toEqual(['Apple'])
      expect(root.innerHTML, ua).toMatch(/class="cannot-run"/)
      expect(root.innerHTML, ua).toMatch(/Apple compatibility is coming/)
      expect(root.innerHTML, ua).toMatch(/Please use any other device\./)
      expect(root.innerHTML, ua).not.toMatch(/iOS or iPadOS 15\.4/)
      expect(root.innerHTML, ua).not.toMatch(/RELOAD/)
      expect(root.innerHTML, ua).toMatch(/<button type="button" onclick="onosendaiLoadAnyway\(\)">LOAD ANYWAY<\/button>/)
    }
  })

  it('lets Chrome on a Mac in, and the browsers built on it, but not an iPad that says it is one', () => {
    for (const ua of [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0',
    ]) {
      const { page, root } = run({ ua })
      expect(page.__onosendaiUnsupported, ua).toBeUndefined()
      expect(root.innerHTML, ua).toBe(WORDMARK)
    }
    const ipad = run({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', touch: 5 })
    expect(ipad.page.__onosendaiUnsupported).toEqual(['Apple'])
  })

  it('LOAD ANYWAY lets the device in for good: it remembers and reloads', () => {
    const held = run({ ua: IPAD })
    held.page.onosendaiLoadAnyway!()
    expect(held.store?.map?.get('onosendai.appleTest')).toBe('1')
    expect(held.nav.reloads).toBe(1)
    expect(held.nav.href).toBe('')
    // The next load, as the reload makes it, goes in.
    expect(run({ ua: IPAD, stored: { 'onosendai.appleTest': '1' } }).page.__onosendaiUnsupported).toBeUndefined()
  })

  it('LOAD ANYWAY goes in through ?apple=1 when the page was opened with ?apple=0 or the browser keeps nothing', () => {
    const cases: Array<[string, Record<string, string> | null | 'getter', string]> = [
      ['?apple=0', {}, '/C/abc?apple=1#h'],
      ['?x=2&apple=0', {}, '/C/abc?x=2&apple=1#h'],
      ['?apple=0&x=2', {}, '/C/abc?x=2&apple=1#h'],
      ['?x=2&apple=0&y=3', {}, '/C/abc?x=2&y=3&apple=1#h'],
      ['', null, '/C/abc?apple=1#h'],
      ['?x=2', 'getter', '/C/abc?x=2&apple=1#h'],
    ]
    for (const [search, stored, href] of cases) {
      const held = run({ ua: IPAD, search, stored })
      expect(held.page.__onosendaiUnsupported, search).toEqual(['Apple'])
      held.page.onosendaiLoadAnyway!()
      expect(held.nav.href, search).toBe(href)
      expect(held.nav.reloads, search).toBe(0)
      // The address it goes to lets the device in, storage or not.
      expect(run({ ua: IPAD, search: href.slice(href.indexOf('?'), href.indexOf('#')), stored }).page.__onosendaiUnsupported, href).toBeUndefined()
    }
  })

  it('lets an Apple device in with ?apple=1, remembers it, and ?apple=0 forgets it', () => {
    const opened = run({ ua: IPAD, search: '?apple=1' })
    expect(opened.page.__onosendaiUnsupported).toBeUndefined()
    expect(opened.root.innerHTML).toBe(WORDMARK)
    expect(opened.store?.map?.get('onosendai.appleTest')).toBe('1')

    expect(run({ ua: IPAD, stored: { 'onosendai.appleTest': '1' } }).page.__onosendaiUnsupported).toBeUndefined()
    expect(run({ ua: IPAD, search: '?x=2&apple=0', stored: { 'onosendai.appleTest': '1' } }).page.__onosendaiUnsupported).toEqual(['Apple'])
    // No storage at all (a private window): ?apple=1 still lets this load in, and without it the door holds.
    expect(run({ ua: IPAD, search: '?apple=1', stored: null }).page.__onosendaiUnsupported).toBeUndefined()
    expect(run({ ua: IPAD, stored: null }).page.__onosendaiUnsupported).toEqual(['Apple'])
    expect(run({ ua: IPAD, search: '?apple=0', stored: null }).page.__onosendaiUnsupported).toEqual(['Apple'])
    expect(run({ ua: IPAD, search: '?apple=1', stored: 'getter' }).page.__onosendaiUnsupported).toBeUndefined()
    expect(run({ ua: IPAD, stored: 'getter' }).page.__onosendaiUnsupported).toEqual(['Apple'])
    // Only apple=1 itself: not pineapple=1, not apple=10.
    expect(run({ ua: IPAD, search: '?pineapple=1' }).page.__onosendaiUnsupported).toEqual(['Apple'])
    expect(run({ ua: IPAD, search: '?apple=10' }).page.__onosendaiUnsupported).toEqual(['Apple'])
  })

  it('lets every other device in: Windows, Linux, ChromeOS, Android, and Android asking for the desktop site', () => {
    for (const [ua, platform] of [
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', undefined],
      ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Linux x86_64'],
      ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Linux x86_64'],
      [ANDROID, undefined],
      // Firefox for Android's desktop site says Macintosh, but its platform is still Linux.
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0', 'Linux armv8l'],
    ] as const) {
      const { page, root } = run({ ua, platform })
      expect(page.__onosendaiUnsupported, ua).toBeUndefined()
      expect(root.innerHTML, ua).toBe(WORDMARK)
    }
  })

  it('run in the head before #root exists, it holds an Apple device once the document is parsed', () => {
    const { page, root, fire } = run({ ua: IPAD, parsed: false })
    expect(page.__onosendaiUnsupported).toEqual(['Apple'])
    expect(root.innerHTML).toBe(WORDMARK)
    fire('DOMContentLoaded')
    expect(root.innerHTML).toMatch(/Apple compatibility is coming/)
  })

  it('run in the head before #root exists, it puts its page in once the document is parsed', () => {
    const { page, root, fire } = run({ webgl2: false, parsed: false })
    expect(page.__onosendaiUnsupported).toEqual(['3D graphics (WebGL 2)'])
    expect(root.innerHTML).toBe(WORDMARK)
    fire('DOMContentLoaded')
    expect(root.innerHTML).toMatch(/class="cannot-run"/)
  })

  it('turns away Safari before 15.4 by what it lacks, not by its name', () => {
    for (const strip of ['delete Object.hasOwn;', 'delete Array.prototype.at;', 'delete Array.prototype.findLast;', 'delete window.structuredClone;']) {
      const { page, root } = run({ strip, ua: IPAD, search: '?apple=1' })
      expect(page.__onosendaiUnsupported, strip).toEqual(['a recent web engine (Safari 15.4 or newer)'])
      expect(root.innerHTML, strip).toMatch(/class="cannot-run"/)
      expect(root.innerHTML, strip).not.toMatch(/Lockdown/)
    }
  })

  it('says the app could not start when its first script never ran, with the reason and RELOAD', () => {
    const { page, root, fire, elapse } = run()
    fire('error', { message: 'SyntaxError: Unexpected token \'<\'' })
    fire('load')
    elapse()
    expect(page.__onosendaiRan).toBeUndefined()
    expect(root.innerHTML).toMatch(/couldn’t start/)
    expect(root.innerHTML).toMatch(/SyntaxError: Unexpected token '&lt;'/)
    expect(root.innerHTML).toMatch(/RELOAD/)
  })

  it('stays quiet once the app has run, and never covers an app that has drawn', () => {
    const ran = run()
    ran.page.__onosendaiRan = true
    ran.fire('load')
    ran.elapse()
    expect(ran.root.innerHTML).toBe(WORDMARK)

    const drawn = run({ drawn: true })
    drawn.page.onosendaiCannotStart!('TypeError: late')
    expect(drawn.root.innerHTML).toBe(WORDMARK)
  })

  it('escapes what it shows', () => {
    const { page, root } = run()
    page.onosendaiCannotStart!('<img src=x onerror=alert(1)>')
    expect(root.innerHTML).not.toMatch(/<img src=x/)
    expect(root.innerHTML).toMatch(/&lt;img src=x onerror=alert\(1\)&gt;/)
  })
})

describe("main.tsx, boot.tsx and the preflight", () => {
  it('marks that it ran, starts nothing on a browser the preflight turned away, and hands a failed load to the page', () => {
    const main = fs.readFileSync(path.join(SRC, 'main.tsx'), 'utf8')
    expect(main).toMatch(/page\.__onosendaiRan = true/)
    expect(main).toMatch(/if \(!page\.__onosendaiUnsupported\) \{\s*void runBoot\(\{/)
    expect(main).toMatch(/onFail: \(err\) => page\.onosendaiCannotStart\?\.\(/)
  })

  it('boot.tsx marks the first draw, so the preflight never covers a drawn app', () => {
    const boot = fs.readFileSync(path.join(SRC, 'boot.tsx'), 'utf8')
    const draw = boot.match(/function draw\(\): void \{([\s\S]*?)\n\}/)?.[1] ?? ''
    expect(draw).toMatch(/preflightPage\(\)\.__onosendaiDrawn = true/)
    expect(draw.indexOf('__onosendaiDrawn')).toBeLessThan(draw.indexOf('createRoot'))
  })
})

/** Every source file of the app, tests aside. */
function sources(dir = SRC): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'test') out.push(...sources(p)) }
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

describe('the app keeps to Safari 15.4', () => {
  // Built-ins newer than Safari 15.4 with no fallback in the app. The build
  // cannot write these in older words, as it does for syntax. Add one only
  // behind a check that it exists.
  const NEWER = [
    /\(\?<[=!]/, // regex lookbehind, Safari 16.4: in a literal it stops the whole file from parsing there
    /\.toSorted\(|\.toReversed\(|\.toSpliced\(/, // Safari 16
    /\bObject\.groupBy\b|\bMap\.groupBy\b/, // Safari 17.4
    /\bPromise\.withResolvers\b/, // Safari 17.4
    /\bArray\.fromAsync\b/, // Safari 16.4
    /\bAbortSignal\.any\b/, // Safari 17.4
    /\.checkVisibility\(/, // Safari 17.4
  ]

  it('uses no regex lookbehind and none of the newer built-ins', () => {
    const hits: string[] = []
    for (const file of sources()) {
      const code = fs.readFileSync(file, 'utf8')
      code.split('\n').forEach((line, i) => {
        for (const re of NEWER) if (re.test(line)) hits.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim().slice(0, 120)}`)
      })
    }
    expect(hits).toEqual([])
  })
})
