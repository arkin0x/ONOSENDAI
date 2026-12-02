/**
 * routeCard.ts: a route's own link preview, cut from the built page.
 *
 * The app is one page, so every address shares index.html and its card. A
 * link to onosendai.tech/tv should show Cyberspace TV's card instead
 * (arkinox, 2026-10-18: "a cool opengraph card just for the /tv route"), and
 * a link preview is read by crawlers that run no script, so the tags have to
 * be in the HTML served at that address. The build writes tv.html: the same
 * built page, script and all, with only the title, the description and the
 * card's tags changed (vite.config.ts), and vercel.json serves it at /tv.
 * One source: index.html is never copied by hand.
 */
export interface RouteCard {
    url: string;
    title: string;
    description: string;
    image: string;
    imageType: string;
    imageAlt: string;
}
/** Cyberspace TV's card (tools/og-tv-card.html renders public/og-tv.jpg). */
export declare const TV_CARD: RouteCard;
/**
 * The shard workshop's card (lib/workshopRoute.ts): its own words over the
 * home page's image, so a link to /workshop says what it opens without a
 * second picture to keep current.
 */
export declare const WORKSHOP_CARD: RouteCard;
/** Each route's own page, written by the build beside index.html (vite.config.ts) and served by vercel.json. */
export declare const ROUTE_PAGES: ReadonlyArray<readonly [fileName: string, card: RouteCard]>;
/**
 * `html` with `card`'s title, description and Open Graph tags in place of
 * its own. Throws when a tag it expects is not there, so a change to
 * index.html cannot quietly ship a route with the home page's card.
 */
export declare function withCard(html: string, card: RouteCard): string;
