/**
 * followSettings.ts - VIEW from behind you, its numbers (owner, 2026-12-21: "maybe VIEW mode is our 3rd person mode? I
 * like that", and "VIEW should open behind you always"). Every taste call of the camera is here, by name, and nowhere
 * else (scene/followCam.ts reads them). Cells are gibsons: GO, and so the view behind you, is at 2^0.
 */

/** How far behind your eye the camera stands for an avatar one cell across, in cells. */
export const FOLLOW_DISTANCE = 4.6
/** How much farther for each cell an avatar reaches past that, so a big one still fits the picture. */
export const FOLLOW_DISTANCE_PER_CELL = 1.6
/** How far over your eye the point the camera looks at is, in cells: more puts you lower on the screen. */
export const FOLLOW_RISE = 0.35
/** How far down the camera looks on top of where you look, in degrees: the "a little above". */
export const FOLLOW_TILT_DEG = 9

/** With a roof close overhead (a tunnel) the camera gives up its height, over this long, in seconds, rather than come in under it. */
export const FOLLOW_DUCK_S = 0.25

/** How long the camera takes to swing in behind a turn, in seconds: the lag that lets a turn read. 0 is none. */
export const FOLLOW_TURN_LAG_S = 0.13
/** The farthest behind a turn the camera ever is, in degrees. */
export const FOLLOW_TURN_LAG_MAX_DEG = 38
/** How long the camera takes to catch up with a start, a stop or a jump, in seconds. 0 is none. */
export const FOLLOW_MOVE_LAG_S = 0.07
/** The farthest the camera is ever left behind by a move, in cells. */
export const FOLLOW_MOVE_LAG_MAX = 0.9

/** How long VIEW takes to pull out behind you, to go back into your eyes, and to come back behind you on RECALL, in ms. */
export const FOLLOW_OPEN_MS = 420
/** RECALL glides back behind you from a camera no farther off than this, in cells; from farther it is there at once. */
export const FOLLOW_RECALL_GLIDE = 40
/** How long the camera takes to go back out once a tight place opens up, in seconds. It comes in at once. */
export const FOLLOW_OUT_S = 0.35
/** How far the camera keeps from what is behind it, in cells. */
export const FOLLOW_ROOM = 0.3
/**
 * How near the camera comes on foot, in cells past the edge of your avatar. No nearer in a tunnel: what is then between
 * it and you is cut away (scene/followCam.ts `near`), since on foot VIEW stays third person (owner, 2026-12-21).
 */
export const FOLLOW_NEAREST = 1.4

/** The wheel or a pinch changes the distance between these two, as shares of FOLLOW_DISTANCE; farther out, VIEW lets go of you. */
export const FOLLOW_ZOOM_MIN = 0.5
export const FOLLOW_ZOOM_MAX = 2.6
/** One notch of the wheel, as a share. */
export const FOLLOW_ZOOM_NOTCH = 1.15

/**
 * How far a finger drags the scene before the camera leaves you, in CSS pixels: well past a tap or a brush (owner,
 * 2026-12-21: a clear drag). Farther still while another finger is on the stick, JUMP or DOWN, whose thumb strays.
 */
export const FOLLOW_DRAG_PX = 40
export const FOLLOW_DRAG_BUSY_PX = 90
/** The same for the mouse with a button held. The captured mouse with none held only turns you, as in GO. */
export const FOLLOW_DRAG_MOUSE_PX = 24
/**
 * On foot, behind you: the stick pushed sideways steps you sideways as it does in GO (false; only LOOK and the mouse turn
 * you), or turns you (true). The owner's choice (2026-12-23: "the movement pad in third person doesn't strafe left and
 * right. It turns you left and right. It should strafe you").
 */
export const FOLLOW_STICK = { turns: false }
/** Were FOLLOW_STICK to turn you: the stick pushed all the way sideways turns you this fast, in degrees a second. */
export const FOLLOW_STEER_DEG_S = 150

/**
 * The rear view (owner, 2026-12-28: in a ship, flying backward at full reverse speed swings the camera round in front
 * of the ship, looking back past it; it swings back once you stop reversing at full speed). Every ship alike
 * (lib/ships/rearView.ts); the numbers are the coordinator's defaults.
 */
export const REAR_VIEW = {
  /** How long the swing takes, either way, in seconds: eased in and out. */
  swingS: 0.6,
  /** How long at full reverse before it swings round, in seconds, so a brush of it never does. */
  waitS: 0.4,
  /** How long after leaving full reverse before it swings back, in seconds, so it never flickers. */
  backS: 0.5,
  /** Full reverse: backing at this share of the ship's top reverse speed or more. */
  share: 0.92,
} as const
