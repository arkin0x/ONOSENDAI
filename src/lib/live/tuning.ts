/**
 * tuning.ts - every number of live state (how others see you move between
 * your chain's movement actions), named, in one place. Distances are
 * gibsons, times milliseconds, speeds gibsons a second unless a name says
 * otherwise. Each is a first guess to be tuned by feel.
 */

/** A live message, and the voucher that rides sealed inside it and is never sent alone. */
export const LIVE_KIND = 23335
export const VOUCHER_KIND = 23336

/** The room a message is sealed to: the aligned cube of this height, the one chat uses. */
export const ROOM_HEIGHT = 12
export const ROOM_GIBSONS = 2 ** ROOM_HEIGHT
/** Positions on the wire are whole sixteenths of a gibson. */
export const PER_GIBSON = 16

/** A whole event may be this many bytes, and no more. */
export const EVENT_MAX_BYTES = 4096
export const MAX_POINTS = 8
export const MAX_LOOKS = 8
export const MAX_ITEMS = 4
export const MAX_NOTES = 32
export const MAX_BENDS = 8
/** The longest stretch one message covers, and the shortest and longest promise of the next. */
export const SPAN_MAX_MS = 5_000
export const NEXT_MIN_MS = 1_000
export const NEXT_MAX_MS = 15_000

/** The writer: how often it speaks while something changes, with few people near. */
export const GAP_MS = 1_000
/** The most the gap changes from one message to the next. */
export const GAP_STEP_MS = 100
/** How often it speaks while nothing changes. */
export const STILL_MS = 15_000
/** Nothing has changed for this long as a message closes: its writer is at rest. */
export const REST_AFTER_MS = 200
/** How far a straight reading may be from the truth: the closest that fits in MAX_POINTS is used, and the last is the promise. */
export const PATH_TOLERANCES = [0.08, 0.15, 0.25, 0.4] as const
/** The same for the way the body faces, degrees. */
export const LOOK_TOLERANCES = [3, 6, 12, 25, 60] as const
/** A turn sharper than this between two steps on foot always gets its own point, degrees. */
export const CORNER_DEG = 30
/** Messages sent before their time (a winding path): this many a second on average, this many at once. */
export const EARLY_PER_S = 2
export const EARLY_BURST = 3
/** The up a message carries has changed when it leans this far from the last one's, degrees. */
export const UP_CHANGE_DEG = 3

/** The viewer plays behind by the length of a message and at least this. */
export const SPARE_MS = 750
/**
 * Playback brakes to a stop over the last of what it holds, this much of it.
 * It is part of the spare, so a message late by SPARE_MS less BRAKE_MS (half
 * a second) is never noticed.
 */
export const BRAKE_MS = 250
/** On a network that is late again and again the spare grows, to this at most. */
export const SPARE_MAX_MS = 1_750
/** How long an arrival is remembered, for the clock difference and the spare. */
export const ARRIVALS_KEPT_MS = 30_000
/** From a stop to full playing speed. */
export const RESUME_MS = 250
/** The delay is changed by playing this much slower or faster, a share of one. */
export const DRIFT = 0.1
/** Catching up after a late message: this much faster for each second behind, up to twice the speed. */
export const CATCH_UP_PER_S = 0.25
export const CATCH_UP_MAX = 1
/** Farther behind than this is not played fast: it is joined where it is now. */
export const SKIP_BEHIND_MS = 5_000
/** No frame for this long (the tab was away): nothing is blended, since nobody watched. */
export const AWAY_MS = 2_000

/** How long before and after a point the change of pace or direction is spread, on foot and otherwise. */
export const JOINT_FOOT_MS = 120
export const JOINT_AIR_MS = 250
/** The farthest a curve may leave the straight lines, in the air and in a ship. */
export const CURVE_MAX = 0.5
/** A change of up is turned over this long. */
export const UP_TURN_MS = 500
/** Facing changed while nothing was heard: turned over the last of the gap. */
export const LOOK_GAP_MS = 200
/** Two places this close are the same place. */
export const SAME_PLACE = 0.15
/** Faster than this across a lost message is not crossed: it is a join. */
export const BRIDGE_SPEED = 160

/** Two sources: nearer than this they are slid together, farther they are faded. */
export const SLIDE_MAX = 64
export const SLIDE_MIN_MS = 600
export const SLIDE_SPEED = 32
export const SLIDE_MAX_MS = 2_000
export const TURN_BLEND_MS = 200
export const FADE_OUT_MS = 200
export const FADE_IN_MS = 200
/** A real jump: grown from a point at the new place. */
export const GROW_MS = 300
/** A short hop glides, as it does today; one longer than HOP_GLIDE_MAX is a jump. */
export const HOP_GLIDE_MS = 600
export const HOP_GLIDE_MAX = 400
/** Into a ship, and out of it. */
export const BOARD_MS = 400
export const ITEM_DOWN_MS = 120
export const ITEM_UP_MS = 160

/** The leash: a live place farther than this from the chain is not drawn. */
export const LEASH = 1_024
/** The fastest a path may go, and in the air. */
export const SPEED_MAX = 128
export const SPEED_MAX_AIR = 512
/** After a failed check, live must pass every one for this long. */
export const PASS_MS = 2_000
/** Farther than GHOST_GIBSONS from a chain that says nothing new for this long: back to the chain. */
export const GHOST_GIBSONS = 8
export const GHOST_MS = 45_000
/** Live has ended when nothing came for this many times the promised gap. */
export const SILENT_GAPS = 3
/** Only messages of moments already drawn for this long: the sender's clock was put back, and their path is begun anew. */
export const STALE_MS = 1_900
/** How long the last live place is kept for the chain to catch up. */
export const HOLD_MS = 12_000

/** ---------- Who hears whom, and how often ---------- */

/** Near enough to be seen moving: somebody live this near is worth a message a second. */
export const NEAR = 512
/** Somebody heard within this long is there. With nobody, nothing is sent. */
export const HEARD_MS = 45_000
/** No frame for this long is time nothing is known about: what was done in it is not told. */
export const FRAME_LOST_MS = 1_000
/** Lost frames kept you from saying anything for this long, with somebody there: who is here is asked again. Longer than STILL_MS, less than HEARD_MS less STILL_MS. */
export const QUIET_MS = 20_000
/** The gap between messages with up to so many live people near. */
export const CROWD_GAPS: ReadonlyArray<readonly [people: number, gapMs: number]> = [[10, 1_000], [20, 2_000], [Infinity, 5_000]]
/** An answer to "who is here?" waits this long at least and at most, so a full room does not answer at once; and one answer serves everybody who asks for this long. */
export const ANSWER_MIN_MS = 400
export const ANSWER_MAX_MS = 3_000
export const ANSWER_AGAIN_MS = 10_000
/** The voucher is carried at least this often. */
export const VOUCH_AGAIN_MS = 15_000
/** The same room is not asked again within this long: a walk along a room's wall crosses it many times. */
export const ASK_AGAIN_MS = 45_000
/** Faster than this, other than falling, nothing is sent, until it has been slower for SLOW_MS. */
export const SILENT_SPEED = 96
export const SLOW_MS = 1_000
/** Never more than this many messages a second leave, and this many at once: moves share the relay's limit. */
export const SEND_PER_S = 2
export const SEND_BURST = 6

/** What is read of one session a second, and at once: a phone that was away for some seconds sends them together. */
export const SESSION_PER_S = 2
export const SESSION_BURST = 10
/**
 * The same of everybody together, once a message is known to be small, new
 * and for a room of yours. A voucher costs nothing to make up, so the share
 * that is kept free belongs to people whose chain stands here (HERE). Anybody
 * else's message is only opened (OPEN: a hundredth of a signature's work), and
 * its signature is worth checking when it says it is from somebody whose chain
 * stands here (ARRIVALS, and CLAIM of any one of them, since anybody may say
 * so of them); strangers share what is left.
 */
export const HERE_PER_S = 40, HERE_BURST = 140
export const OPEN_PER_S = 150, OPEN_BURST = 300
export const ARRIVALS_PER_S = 10, ARRIVALS_BURST = 40
export const CLAIM_PER_S = 1, CLAIM_BURST = 3
export const STRANGERS_PER_S = 10, STRANGERS_BURST = 40
/** How many sessions are remembered: of people whose chain stands here, and of others. */
export const SESSIONS_KEPT = 400
export const STRANGERS_KEPT = 200

/** People drawn live at once, and how far down the list by distance one of them may slip before they are not. */
export const DRAWN_LIVE = 32
export const DRAWN_LIVE_KEPT = 36

/** The identity's signer is asked to vouch at once this soon after a login, LIVE turned on or the setting turned on. When that could not be, it waits for a pause: later you are playing. */
export const ASK_WITHIN_MS = 60_000
/** A device store that failed to open is tried again after this long, this many times, and then done without. */
export const OPEN_AGAIN_MS = 5_000
export const OPEN_TRIES = 3

/** A relay that does not take live state is asked again after this long, and one that did not answer after this. */
export const UNSUPPORTED_MS = 3_600_000
export const NO_ANSWER_MS = 60_000
