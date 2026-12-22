/**
 * layoutBrowser.ts: Chromium for the layout tests, which measure the app's
 * markup under the app's own stylesheet. In place of chromium.launch():
 *
 *   browser = await layoutBrowser()
 *
 * A test opens a context and a page, sets its content, reads boxes and closes
 * it, as before. Reading the stylesheet (1 MB) is nearly all the time that
 * takes, about 170 ms a page, so a page that has read it is kept: the next
 * page with the same <head> and the same kind of device gets its own viewport,
 * <html> attributes and <body> in it, about 4 ms.
 *
 * Only plain measuring is shared. A page with a script of its own, or a test
 * that does more than set content and look (a click, the mouse), gets a page of
 * its own. A test that opens a DevTools session uses chromium.launch() itself.
 * src/test/__tests__/layoutBrowser.test.ts holds a kept page to measuring what
 * a fresh one does.
 */
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type LaunchOptions, type Page } from 'playwright'

interface Kept { page: Page; context: BrowserContext; device: string; head: string; free: boolean }
type Call = unknown[]

/** What a test may do to a kept page and leave it as good as new (the next content clears what these leave). */
const LEAVES_NO_TRACE = new Set(['evaluate', 'addScriptTag', '$eval', '$$eval', 'waitForFunction', 'waitForTimeout', 'screenshot', 'viewportSize', 'setViewportSize', 'isClosed'])

/** The page in parts: the <html> tag's attributes, the head, the rest. */
function parts(html: string): { attrs: string; head: string; rest: string } | null {
  const m = /^\s*<!doctype html>\s*<html([^>]*)>\s*(<head>[^]*?<\/head>)([^]*)$/i.exec(html)
  return m && !/<script[\s>]/i.test(html) ? { attrs: m[1], head: m[2], rest: m[3] } : null
}

/** In the page: another body under the same stylesheet, nothing left of the one before. */
function swap([attrs, rest]: string[]): Promise<unknown> {
  const w = window as unknown as { __kept?: { globals: Set<string>; head: number } } & Record<string, unknown>
  w.__kept ??= { globals: new Set([...Object.keys(window), '__kept']), head: document.head.childElementCount }
  for (const k of Object.keys(window)) if (!w.__kept.globals.has(k)) delete w[k]
  while (document.head.childElementCount > w.__kept.head) document.head.lastElementChild!.remove()
  const next = new DOMParser().parseFromString(`<!doctype html><html${attrs}><head></head>${rest}`, 'text/html')
  const root = document.documentElement
  for (const a of [...root.attributes]) root.removeAttribute(a.name)
  for (const a of next.documentElement.attributes) root.setAttribute(a.name, a.value)
  document.body.replaceWith(document.adoptNode(next.body))
  window.scrollTo(0, 0)
  return Promise.all([...document.images].map((i) => i.complete || new Promise((r) => { i.onload = i.onerror = r })))
}

export async function layoutBrowser(launch?: LaunchOptions): Promise<Browser> {
  const browser = await chromium.launch(launch)
  const kept: Kept[] = []

  /** A page that finds its real one when its content is set, or when the test asks for more than that. */
  function lazyPage(options: BrowserContextOptions, own: () => Promise<BrowserContext>): { page: Page; release: () => Promise<void> } {
    const { viewport, ...rest } = options
    const device = JSON.stringify(rest)
    /** The routes the test set, for whichever page it gets. */
    const routes: Call[] = []
    let real: Page | null = null
    let shared: Kept | null = null

    const apply = async (p: Page): Promise<Page> => {
      for (const a of routes) await (p.route as (...x: unknown[]) => Promise<unknown>).apply(p, a)
      return p
    }
    const ownPage = async (): Promise<Page> => (real ??= await apply(await (await own()).newPage()))
    const release = async (): Promise<void> => {
      const k = shared
      shared = null
      real = null
      if (!k) return
      await k.page.unrouteAll()
      await k.page.evaluate(swap, ['', '<body></body>'])
      k.free = true
    }
    const setContent = async (html: string, o?: object): Promise<void> => {
      if (real && !shared) { await real.setContent(html, o); return }
      const p = parts(html)
      if (!p || !viewport) { await release(); await (await ownPage()).setContent(html, o); return }
      if (shared?.head !== p.head) {
        await release()
        const k = kept.find((x) => x.free && x.device === device && x.head === p.head)
        if (k) {
          k.free = false
          shared = k
          real = k.page
          await k.page.setViewportSize(viewport)
          await apply(k.page)
        } else {
          const context = await browser.newContext(options)
          const page = await apply(await context.newPage())
          await page.setContent(html, o)
          // The state every later content starts from.
          await page.evaluate(swap, [p.attrs, p.rest])
          shared = { page, context, device, head: p.head, free: false }
          real = page
          kept.push(shared)
          return
        }
      }
      await shared.page.evaluate(swap, [p.attrs, p.rest])
    }
    const page = new Proxy({} as Page, {
      get(_, name: string) {
        if (name === 'then') return undefined
        if (name === 'setContent') return setContent
        if (name === 'close') return release
        if (name === 'route' && !real) return async (...a: unknown[]) => { routes.push(a) }
        if (real && (!shared || LEAVES_NO_TRACE.has(name) || name === 'route')) {
          const v = (real as unknown as Record<string, unknown>)[name]
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(real) : v
        }
        // Anything else changes a page for good: this one is the test's own from here, and closes with its context.
        if (shared) {
          const k = shared
          kept.splice(kept.indexOf(k), 1)
          shared = null
          taken.push(k.context)
          const v = (k.page as unknown as Record<string, unknown>)[name]
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(k.page) : v
        }
        throw new Error(`layoutBrowser: page.${name} before setContent. Use chromium.launch() for a test that needs it.`)
      },
    })
    const taken: BrowserContext[] = []
    return { page, release: async () => { await release(); for (const c of taken.splice(0)) await c.close() } }
  }

  const newContext = async (options: BrowserContextOptions = {}): Promise<BrowserContext> => {
    let mine: BrowserContext | null = null
    const own = async (): Promise<BrowserContext> => (mine ??= await browser.newContext(options))
    const pages: Array<() => Promise<void>> = []
    return {
      newPage: async () => { const p = lazyPage(options, own); pages.push(p.release); return p.page },
      close: async () => { for (const r of pages) await r(); await mine?.close() },
    } as unknown as BrowserContext
  }
  return {
    newContext,
    newPage: async (options?: BrowserContextOptions) => (await newContext(options)).newPage(),
    close: () => browser.close(),
    version: () => browser.version(),
  } as unknown as Browser
}
