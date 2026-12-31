/**
 * constants.ts - the constants of DECK-0011, Sprites (§2), draft.
 *
 * The domain strings end in _DRAFT until the DECK is ratified (DECK-0008 §9):
 * ratifying gives them _V1 names and new vectors, and every sprite moves.
 * After ratification, any change to a value here is a new revision of the
 * DECK with new domain strings (§2, §13.8), never an edit.
 *
 * TWO POPULATIONS (rulings 14 to 16, arkinox 2026-12-21: "id rather see more
 * that are traveling around a chunk and between chunks and long distances, not
 * essentially stationary ones"). RESIDENTS are classes 3 and 4 only: the same
 * dice and movement as the first draft's, fewer of them, so those that are left
 * keep their ids and their paths and their two domains stay. TRAVELLERS are
 * classes 10 to 15, equal in number, each riding one of 48 shared currents:
 * dice, ids and domains of their own. Nobody is class 5 to 9.
 *
 * CLASS_MIN and CLASS_MAX are the RESIDENTS' classes, not every sprite's.
 */

const enc = new TextEncoder()

/** Hash domain of a region's roll and genome (§3.2). */
export const RESIDENT_DOMAIN = enc.encode('CYBERSPACE_SPRITE_RESIDENT_DRAFT')
/** Hash domain of a block's vector (§5.3). */
export const STEP_DOMAIN = enc.encode('CYBERSPACE_SPRITE_STEP_DRAFT')

/** Hash domain of a home cell's roll and genome, for one current (§3.8). */
export const TRAVELLER_DOMAIN = enc.encode('CYBERSPACE_SPRITE_TRAVELLER_DRAFT')
/** Hash domain of a current's season, and of a block's vector for it (§5.7). */
export const CURRENT_DOMAIN = enc.encode('CYBERSPACE_SPRITE_CURRENT_DRAFT')

/** The residents' classes: 3 (one cube of 8) and 4 (two) (§3.1). */
export const CLASS_MIN = 3
export const CLASS_MAX = 4
/** The travellers' classes: 10 (a range of 32 chunks) to 15 (1,024) (§3.1). */
export const T_CLASS_MIN = 10
export const T_CLASS_MAX = 15
/** Currents per class (§3.8): 48 in all. */
export const LANES = 8
export const CURRENTS = (T_CLASS_MAX - T_CLASS_MIN + 1) * LANES
/** The height of a traveller's home cell: 128 gibsons, 4 chunks, on a side (§3.8). */
export const HOME_BITS = 7
/** Sprite units per gibson: 2^FRAC (§5.1). */
export const FRAC = 16
/** Blocks per lap of the home path: one difficulty period (§5.2). */
export const SEASON = 2016
/** Vectors drawn per block, of which the sprite grazes toward one (§5.3). */
export const CANDIDATES = 3
/** How far sprite time runs behind the wall clock, seconds (§5.4, arkinox 2026-12-16). */
export const LAG = 21600
/** Medians past averaged by the travellers' steady clock (§5.8). */
export const BEAT = 13
/**
 * How far the base odds sit below 2^-n: a region of height n holds a resident
 * with odds 2^-(n + ODDS_SHIFT) on ordinary ground, about one per 15,400
 * chunks (§3.3; ruling 15: "plus a few small ones that stay in one place").
 */
export const ODDS_SHIFT = 17
/** Residents: odds multiplier by habitat hardness 0 to 8 (§3.4). Most of them are in nebulas. */
export const HABITAT: readonly number[] = [1, 1, 1, 1, 1, 32, 32, 256, 256]
/**
 * How rare travellers are: a home cell holds one of a given current with odds
 * 2^-T_ODDS_SHIFT on ordinary ground, one per 5,461 chunks (§3.8; ruling 16,
 * "now and then"). One more is half as many. The one dial of rarity.
 */
export const T_ODDS_SHIFT = 12
/** Travellers: odds multiplier by hardness at home (§3.8). */
export const T_HABITAT: readonly number[] = [1, 1, 1, 1, 1, 2, 2, 4, 4]
/** How far off a traveller is within sight, on every axis, gibsons (§8.1). */
export const T_SIGHT = 192
/** Number of lights by the top three bits of genome byte 4 (§3.5). */
export const LIGHTS: readonly number[] = [1, 1, 2, 3, 5, 8, 13, 21]

/** Hash domain of a home cell's roll and genome for one season's visitors, and of the kind a season brings (§3.9). */
export const VISITOR_DOMAIN = enc.encode('CYBERSPACE_SPRITE_VISITOR_DRAFT')
/** The visitors' class: they ride the class-10 currents, the slowest (§3.9). */
export const V_CLASS = 10
/**
 * How rare visitors are: a home cell holds one of a season's visitors on a given lane with odds 2^-V_ODDS_SHIFT on
 * ordinary ground, times T_HABITAT (§3.9): half as many as class-10 travellers, about one sprite met in twelve.
 */
export const V_ODDS_SHIFT = 13

/**
 * The families (§3.5, ruling 12): drifters (hardness 0 to 4), nebula flocks (5 to 7) and core sprites (8), by the
 * habitat of a resident or a traveller; and the populations added after them, each a family of its own: visitors
 * (§3.9). A family is a name for the codex and a hint for drawing; within one, a sprite's KIND is kinds.ts's.
 */
export type SpriteFamily = 'drifter' | 'nebula' | 'core' | 'visitor' | 'swarm' | 'wall' | 'trail'
/** The side of the nebulas its habitat lies in (§3.4). */
export type SpriteSide = 'pale' | 'blue' | 'red'

/** Family and side as small numbers, for the per-frame arrays: index into these. */
export const FAMILIES: readonly SpriteFamily[] = ['drifter', 'nebula', 'core', 'visitor', 'swarm', 'wall', 'trail']
export const SIDES: readonly SpriteSide[] = ['pale', 'blue', 'red']

/** Hash domain of a landfall swarm's genome (§3.10). */
export const SWARM_DOMAIN = enc.encode('CYBERSPACE_SPRITE_LANDFALL_DRAFT')
/**
 * A landfall swarm's class (§3.10): not a range it wanders, since it stays on its landfall, but the size of the space it
 * fills and is seen across. Between the residents' and the travellers', a class nobody else has.
 */
export const SWARM_CLASS = 7
/** How many blocks below the clock are looked through for the newest landfall: at even odds, 2^-48 that none is. */
export const SWARM_LOOK_BACK = 48
/** How far off a landfall swarm is within sight, on every axis, gibsons (§3.10): 16 chunks. */
export const SWARM_SIGHT = 512

/** Hash domain of a wall patch's roll and genome, and of a block's point for its dweller (§3.11). */
export const WALL_DOMAIN = enc.encode('CYBERSPACE_SPRITE_WALL_DRAFT')
/** The lowest wall a dweller lives on: one that stands at a multiple of 2^PATCH_BITS (§3.11). */
export const WALL_MIN_HEIGHT = 8
/** A wall patch is 2^PATCH_BITS gibsons on a side: 128, 4 chunks (§3.11). */
export const PATCH_BITS = WALL_MIN_HEIGHT - 1
/** How rare dwellers are: a patch holds one with odds 2^-W_ODDS_SHIFT, about one in 5,500 chunks of space (§3.11). */
export const W_ODDS_SHIFT = 8
/** A wall dweller's class (§3.11): a class nobody else has, for the size it is seen across. Its wall's height is its own. */
export const WALL_CLASS = 6
/** How far off a wall dweller is within sight, on every axis, gibsons (§3.11): spread on its wall, it is seen from further than a resident. */
export const WALL_SIGHT = 256

/**
 * Trail followers (§3.12, local detail): drawn from the public hops a device holds, so two devices that have heard of
 * different hops can see different ones. Hash domain of a follower's genome, from its hop's event id.
 */
export const TRAIL_DOMAIN = enc.encode('CYBERSPACE_SPRITE_TRAIL_LOCAL')
/** A trail follower's class: one nobody else has, for its size and how far off it is seen. */
export const TRAIL_CLASS = 9
/** Hops this long ago or newer make trails: a day. */
export const TRAIL_DAY_S = 24 * 60 * 60
/** The longest leg a follower follows, as a power of two gibsons: longer travel (a hyperjump's) leaves no trail here. */
export const TRAIL_LEG_BITS = 20
/**
 * A busy route: a chunk of 2^TRAIL_CHUNK_BITS gibsons where TRAIL_BUSY or more held hops land in a day, by
 * TRAIL_PEOPLE or more different people, none of them you (owner, 2026-12-25: one person travelling alone, you or
 * anyone, never makes a route stir).
 */
export const TRAIL_CHUNK_BITS = 10
export const TRAIL_BUSY = 3
export const TRAIL_PEOPLE = 2
/** One hop in 2^TRAIL_ODDS_SHIFT on a stirring route has a follower. */
export const TRAIL_ODDS_SHIFT = 2
/** Hash domain of a busy route's roll for the day: one route in 2^TRAIL_ROUTE_ODDS_SHIFT stirs that day. */
export const TRAIL_ROUTE_DOMAIN = enc.encode('CYBERSPACE_SPRITE_TRAIL_ROUTE_DAY')
export const TRAIL_ROUTE_ODDS_SHIFT = 2
/**
 * Your own trail (owner, 2026-12-25: "on chance occasions"): now and then one Stirring follows hops you made this
 * session. Time is cut into windows of TRAIL_OWN_WINDOW_S; a window in which you hopped rolls once from
 * SHA256(TRAIL_OWN_DOMAIN || your key || "|" || the window), 1 in TRAIL_OWN_ODDS: about once in three hours of travel.
 */
export const TRAIL_OWN_DOMAIN = enc.encode('CYBERSPACE_SPRITE_TRAIL_OWN')
export const TRAIL_OWN_WINDOW_S = 10 * 60
export const TRAIL_OWN_ODDS = 18
/** The most trail followers drawn near you at once. */
export const TRAIL_NEAR_MAX = 1
/** None is drawn whose crawl comes within this many gibsons of where you loaded in. */
export const TRAIL_ARRIVAL_CLEAR = 128
/** How far off a trail follower is within sight, gibsons, from anywhere on its leg. */
export const TRAIL_SIGHT = 256
/** The id the CODEX keeps for having seen a trail follower: they have no ids of their own. */
export const TRAIL_SEEN_ID = 'trail'
