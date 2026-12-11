/**
 * cyberspaceLink.ts: `cyberspace:<hex>` and `web+cyberspace:<hex>` links
 * (owner, 2026-12-10: "lets do all this. especially making onosendai support
 * web+cyberspace").
 *
 * The hex is exactly what an onosendai.tech/C/<hex> link carries (CYBERSPACE_V2.md
 * §2.5; lib/coordRoute.ts): 1 to 64 hex characters, a full coordinate or the
 * region its prefix fixes. The link itself is read beside the /C/ path, in
 * coordRoute.ts parseCyberspaceLink, by parseCoordRoute itself, so a
 * link takes exactly what a /C/ path takes: any case, a 0x, trailing slashes,
 * whitespace round it, percent-encoding; a query or a fragment after it is
 * ignored, and cyberspace://<hex> is not a link. The spec's link-vectors.json
 * is the test (lib/__tests__/linkVectors.test.ts). `web+cyberspace:` means the same; browsers let a web page
 * register a scheme of its own only with the `web+` prefix. A link's body is
 * only hex: the other `cyberspace:` words (region, door, lock, blueprint,
 * item-listing) each hold a letter g to z other than x, so they are never
 * links (§2.6, the namespace rule), and
 * `cyberspace-key:` (lib/inventory.ts) is another format altogether.
 *
 * Opening one from outside the app: the browser (registerProtocolHandler,
 * hud/CyberspaceLinksSetting.tsx) or an installed app (protocol_handlers in
 * public/site.webmanifest) sends it to /link?u=<the link>, and
 * takeCyberspaceLinkRoute puts the address to /C/<hex> before anything reads
 * it, so the app opens exactly as on the /C/ link. Anything else lands on the
 * site's root, as a plain visit does.
 *
 * Pure apart from takeCyberspaceLinkRoute, which is handed its location and
 * history; nothing here imports the store.
 */

import { parseCyberspaceLink } from './coordRoute'

export { parseCyberspaceLink }

/** The scheme a web page may register for these links. */
export const WEB_SCHEME = 'web+cyberspace'

/** Where the browser or an installed app sends a link: /link?u=<the link>. */
export const HANDLER_PATH = '/link'

/** The address registerProtocolHandler and the manifest give: %s is the link, URL-encoded. */
export function handlerUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}${HANDLER_PATH}?u=%s`
}

/** Whether an address is the handler's: /link or /link/, in any case. */
export function isHandlerPath(pathname: string): boolean {
  return /^\/link\/?$/i.test(pathname)
}

/**
 * Where the handler sends `u`: /C/<hex> for a link that names a coordinate,
 * else the site's root. `u` is the link with the browser's one layer of
 * encoding already taken off (handlerLink); the link's own body is decoded
 * once more as it is read (§2.6: two layers, each decoded once).
 */
export function handlerTarget(u: string | null): string {
  const route = u === null ? null : parseCyberspaceLink(u)
  return route && route.kind !== 'invalid' ? `/C/${route.hex}` : '/'
}

/**
 * The link in a handler query (`?u=<the link, percent-encoded>`), its one
 * layer of encoding decoded once, as RFC 3986 decodes: a `+` stays a `+`
 * (URLSearchParams would make it a space), and a malformed escape or bytes
 * that are not UTF-8 give no link. Null when there is no `u`.
 */
export function handlerLink(search: string): string | null {
  const m = /(?:^\?|&)u=([^&]*)/.exec(search)
  if (!m) return null
  try { return decodeURIComponent(m[1]) } catch { return null }
}

/**
 * On /link?u=<link>: put the address to where the link goes, in place
 * (replaceState, so Back never lands on /link and bounces forward again),
 * before the app reads it. True when it did.
 */
export function takeCyberspaceLinkRoute(
  loc: Pick<Location, 'pathname' | 'search'> = window.location,
  history: Pick<History, 'replaceState'> = window.history,
): boolean {
  if (!isHandlerPath(loc.pathname)) return false
  try { history.replaceState(null, '', handlerTarget(handlerLink(loc.search))) } catch { /* no history here */ }
  return true
}

/** One piece of text as drawn: words, or a link with the hex it opens. */
export type LinkPiece = { text: string } | { text: string; hex: string }

// The scheme only at a word's start, the hex only to a word's end, so
// "cyberspace:region", "cyberspace:door" and "cyberspace-key:" never match.
// No lookbehind: older Safari throws on one as the script loads.
// Not after / = or : either, so a link inside a URL (https://x/cyberspace:ab, ?q=cyberspace:ab) or another
// scheme (nostr:cyberspace:ab) is left alone; and not when % or / follows, so the hex start of a body that is not
// a coordinate (cyberspace:ab%zz, cyberspace:ab/cd) is never drawn as one.
const IN_TEXT = /(^|[^0-9a-z_+.\-/=:])((?:web\+)?cyberspace:(?:0x)?[0-9a-f]{1,64})(?![0-9a-z_\-%/])/gi

/** Text split into words and the `cyberspace:` / `web+cyberspace:` links in it. */
export function linkPieces(text: string): LinkPiece[] {
  const out: LinkPiece[] = []
  let last = 0
  for (const m of text.matchAll(IN_TEXT)) {
    const start = (m.index ?? 0) + m[1].length
    const route = parseCyberspaceLink(m[2])
    if (!route || route.kind === 'invalid') continue
    if (start > last) out.push({ text: text.slice(last, start) })
    out.push({ text: m[2], hex: route.hex })
    last = start + m[2].length
  }
  if (last < text.length || out.length === 0) out.push({ text: text.slice(last) })
  return out
}

/** Whether a text holds a link at all, so a caller can keep its plain text when it does not. */
export function hasCyberspaceLink(text: string): boolean {
  return linkPieces(text).some((p) => 'hex' in p)
}
