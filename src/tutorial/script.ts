/**
 * script.ts: the first-arrival tutorial, as data (first-arrival tutorial
 * design, 2026-11-10, §3; owner feedback 2026-11-11).
 *
 * Captions are in the owner's voice, short and plain. The welcome line and the
 * course line are the owner's own (feedback 2026-11-11, items 5 and 13).
 */

import type { TutorialScript, TutorialStep } from './types'
import { TUTORIAL_BUD_PICTURE, TUTORIAL_DNA } from './dna'

/**
 * arkinox's pubkey (npub1arkn0x...), the owner: offered as a friend to add and
 * spectate (feedback item 11a), and the face beside that step's caption. The
 * decoded hex, the same key demo/script.ts curates under.
 */
export const OWNER_PUBKEY = 'e8ed3798c6ffebffa08501ac39e271662bfd160f688f94c45d692d8767dd345a'

/** The tutorial tree's name as the SEED composer shows it. */
const TREE = TUTORIAL_DNA.name.toUpperCase()

/**
 * The COMMIT button alone (feedback items 5 and 14): the mode button beside it
 * shares the class, wearing is-hop, is-view, is-build or is-scan (is-walk,
 * from before WALK left the commit slot, is still passed over).
 */
export const COMMIT = '.touchops__commit:not(.is-hop):not(.is-view):not(.is-walk):not(.is-build):not(.is-scan)'

export const WELCOME: TutorialStep = {
  id: 'welcome',
  title: 'Welcome to cyberspace!',
  caption: "A treasure chest has appeared near your location. Go see what's in it! 👀",
  modal: true,
  go: 'FIND IT',
}

/** Move into the green box: being there reveals the chest (the scan does it, no button). */
export const BOX: TutorialStep = {
  id: 'box',
  title: 'The green box',
  caption: "The chest is in the green box. Being somewhere is how you find what's hidden there.",
  captionDone: "You're in.",
  hint: 'Tap COMMIT to move into the box.',
  explain: 'Every place in cyberspace has a key, and the only way to get it is to be there or to do the work of being there. Things are hidden at a place under its key, so you find them by going there. The box is one region, 8 gibsons on a side.',
  // The COMMIT button glows so a newcomer knows where to press; the camera
  // idles a slow spin around the cursor (tutorial/director.ts aim-box).
  scene: { target: 'self', highlight: COMMIT, pad: true },
  wait: 'see-chest',
  // No SKIP here (feedback item 17): NEXT waits for the box, and the X closes the tutorial.
  gate: true,
  effect: 'aim-box',
}

/** OPEN is a tap, never automatic (owner, 2026-10-26). */
export const OPEN: TutorialStep = {
  id: 'open',
  title: 'Open it',
  caption: 'Tap the chest, then OPEN.',
  hint: 'Tap the chest (or NEARBY), then OPEN.',
  explain: "Nothing opens by itself. This chest is locked to the box's region, and standing in the box gave you its key.",
  keepChips: ['nearby'],
  scene: { target: 'keep', highlight: '.nearby__chip' },
  // The chest, its loot and the avatar framed clear of this card (owner, 2026-11-23).
  effect: 'chest-shot',
  wait: 'open-chest',
}

/** TAKE is a tap too. */
export const TAKE: TutorialStep = {
  id: 'take',
  title: 'Take it',
  caption: "What's in the chest is yours, but you must claim each item.",
  hint: 'Tap the chest again, then TAKE ALL.',
  keepChips: ['nearby'],
  scene: { target: 'keep', highlight: '.nearby__chip' },
  explain: 'What you take goes in your ITEMS, in the menu. A shard you take can be placed in the world, built with, or changed in the workshop.',
  effect: 'chest-shot',
  wait: 'take',
  // No SKIP: the moon blossom's DNA must be claimed here, or the plant step has nothing to plant (feedback 2026-11-12, item 8).
  gate: true,
}

/** To the dirt plot (A5): one COMMIT, the cursor already on it. */
export const TO_PLOT: TutorialStep = {
  id: 'to-plot',
  title: 'Planting seeds',
  caption: "Let's plant code that grows into something beautiful. Go stand on that platform.",
  hint: 'Tap COMMIT to move there.',
  // COMMIT glows, as on the box step (owner, 2026-11-13); the course step glows it once the cursor is on its target.
  scene: { target: 'self', highlight: COMMIT, pad: true },
  wait: 'at-plot',
  effect: 'aim-plot',
}

/**
 * Plant it: PLANT THE SEED lines the tutorial tree up in BUILD, where the
 * player stands on the dirt, and HIDE plants it. Planting is the player's,
 * mined on their device.
 */
export const PLANT: TutorialStep = {
  id: 'plant',
  title: 'Plant it',
  caption: `Plant the ${TREE} on the dirt.`,
  hint: 'PLANT THE SEED, then HIDE.',
  action: { label: 'PLANT THE SEED', effect: 'plant-tutorial-seed' },
  explain: 'A seed is yours. You sign it and do a little work for it on this device, and it stays where you plant it. Everyone who finds it grows the same tree, a little more every day.',
  wait: 'plant',
}

/** The bud preview: a reason to come back. */
export const BUD: TutorialStep = {
  id: 'bud',
  title: 'It grows!',
  caption: 'Seeds grow over time. Check back tomorrow.',
  effect: 'leave-build',
  image: { src: TUTORIAL_BUD_PICTURE, alt: `The ${TUTORIAL_DNA.name} as it starts to bud` },
}

/**
 * The items you hold: the menu opens, ITEMS right under IDENTITY by default
 * (feedback item 2; owner, 2026-11-15), and the caption panel keeps clear of
 * it (tutorial/coachPlace.ts).
 */
export const INVENTORY: TutorialStep = {
  id: 'inventory',
  title: 'Your items',
  caption: "Whatever you take from chests appears in ITEMS in the menu. That's your stuff.",
  hint: 'Look in ITEMS in the menu: KEY ITEMS and OTHER LOOT.',
  explain: 'A shard in ITEMS can be placed in the world, built with, or changed in the workshop.',
  // The ITEMS panel by its slot id (its two buttons, KEY ITEMS and OTHER LOOT): DISCOVERED shares the .panel--loot class.
  scene: { target: 'keep', highlight: '[data-panel-id="items"]' },
  effect: 'teach-inventory',
  // NEXT closes the menu, so on a phone the course step is not behind it (feedback 2026-11-12, item 15).
  onNext: 'close-menu',
}

/**
 * The Controls pad's arrow keys, the six that move the cursor (hud/TouchControls.tsx
 * cells away, up, toward, left, right, down): the course step points at them
 * until the cursor is on the target.
 */
export const PAD_ARROWS = ['away', 'up', 'toward', 'left', 'right', 'down'].map((c) => `.touchpad__key--${c}`).join(', ')

/**
 * To the course (owner, 2026-11-13): the player moves the cursor onto the
 * target over the start square themselves, with the Controls pad, and HOPs
 * there. Nothing aims it for them. The arrows glow until the cursor is on the
 * target, then COMMIT does (tutorial/director.ts to-course).
 */
export const TO_COURSE: TutorialStep = {
  id: 'to-course',
  title: 'The course',
  caption: 'HOPs are the basic way to move through cyberspace, but running and jumping is a bit more fun! See the platform course? Use CONTROLS to move your cursor onto the target above it.',
  hint: "The arrows move your cursor. When it's on the target, tap COMMIT.",
  scene: { target: 'self', highlight: PAD_ARROWS, pad: true },
  wait: 'at-target',
  effect: 'to-course',
}

/** WALK: the WALK button in RECALL's slot, with the cursor on your avatar. */
export const WALK: TutorialStep = {
  id: 'walk',
  title: 'Walk',
  caption: 'Switch to WALK. Every step you take is a real move.',
  hint: 'Tap WALK under the pad.',
  explain: 'In WALK you see through your own eyes, and every step is proved and signed like a hop.',
  scene: { target: 'keep', highlight: '.touchops__walk' },
  wait: 'walk',
}

/** GRAVITY in WALK: fall, land, jump. */
export const GRAVITY: TutorialStep = {
  id: 'gravity',
  title: 'Gravity',
  caption: 'Now turn GRAVITY on.',
  hint: 'Tap GRAVITY (or press Z).',
  scene: { target: 'keep', highlight: '.touchpad__key--gravity' },
  wait: 'gravity',
  needsWalk: 'walk',
}

/** The run: three gaps and the trampoline up to the finish deck. */
export const RUN: TutorialStep = {
  id: 'run',
  title: 'Run it',
  caption: 'Jump the gaps to the trampoline. It throws you up to the finish.',
  hint: 'JUMP (Space) to jump, again in the air to jump higher.',
  needsWalk: 'walk',
  explain: 'A jump takes you 5 up and as far as you press forward in the air. Press JUMP again in the air for 3 more. The finish is too high to jump to: land on the trampoline and press forward while it throws you. Fall off and you land on the floor below; walk to the step behind the start to climb back up. Hold Shift, or push the stick to its edge, to run.',
  wait: 'see-finish',
}

/** The finish chest: pieces to build a course of your own. */
export const FINISH: TutorialStep = {
  id: 'finish',
  title: 'You made it!',
  caption: 'Another chest, with pieces to build a course of your own. OPEN it and TAKE them.',
  hint: 'Tap the chest to OPEN it, then again to TAKE ALL.',
  keepChips: ['nearby'],
  scene: { target: 'keep', highlight: '.nearby__chip' },
  // Framed as the welcome chest is, once the player is out of WALK (in WALK the eye is theirs).
  effect: 'finish-shot',
  wait: 'take-finish',
}

/** The workshop: change what you found, or make something new. Opened by its button, never by itself. */
export const WORKSHOP: TutorialStep = {
  id: 'workshop',
  title: 'The workshop',
  caption: 'Change what you found, or make something new.',
  hint: 'OPEN WORKSHOP. Close it when you are done.',
  explain: 'The workshop is where shards are made, on a grid. Anything you make there can go into the world: place it in BUILD.',
  action: { label: 'OPEN WORKSHOP', effect: 'open-workshop' },
  // The shards found copied in, and the workshop opened on one with its MENU up (feedback 2026-11-12, item 10).
  effect: 'workshop-step',
  wait: 'workshop',
}

/**
 * Where next (T9). Each choice is the player's; nothing here costs work or
 * sats. After a route they come back here with it checked off, so they can do
 * the rest (feedback item 10); DONE ends the run.
 */
export const CHOICE: TutorialStep = {
  id: 'choice',
  title: 'Where next?',
  caption: 'That was the basics. Try as many as you like.',
  modal: true,
  go: 'DONE',
  // On a browser that cannot ride (Firefox, Safari: tutorial/earthRoute.ts 'ride-check'), Earth is offered to look at instead of to ride to.
  effect: 'ride-check',
  choices: [
    // First (owner, 2026-11-14): the community, where a newcomer meets the rest of us.
    { id: 'straylight', label: 'JOIN THE COMMUNITY', about: 'Hang out in Straylight Cafe, the cyberspace community.', step: 'straylight' },
    { id: 'hyperspace', label: 'TRAVEL TO EARTH', about: 'Ride hyperspace to a place on Earth.', step: 'earth', unless: 'cannot-ride' },
    { id: 'earth-look', label: 'SEE EARTH', about: 'Look at Earth and its train stops.', step: 'earth-look', when: 'cannot-ride' },
    { id: 'dungeon', label: 'PLAY THE DUNGEON', about: 'A game inside cyberspace, with its own rules.', when: 'dungeon' },
    { id: 'agents', label: 'BRING YOUR AI', about: 'Add your AI to cyberspace and talk to it here.', step: 'agents' },
    { id: 'friend', label: 'SEE A FRIEND', about: 'Add a friend and watch where they have been.', step: 'friend' },
    { id: 'build', label: 'BUILD SOMETHING', about: 'Place a shard from your ITEMS in the world.', step: 'build-place' },
    // Last (owner, 2026-11-26: "add surveying as an optional tutorial item"; "it needs to walk them through mining and building too").
    { id: 'terrain', label: 'SURVEY AND BUILD', about: 'Reveal the ground in TERRAIN (T), then mine it and build with blocks.', step: 'terrain-open' },
  ],
}

/**
 * The hamburger while the menu is shut: a step that teaches a button in the
 * menu glows it until the menu is open, then the button itself (the coach
 * looks again whenever the page changes, and the menu mounts as it opens).
 */
export const MENU_SHUT = '.hamburger-menu[aria-expanded="false"]'

/**
 * HYPERSPACE, one thing per panel (owner, 2026-11-13: "way more hand-holdy").
 * Earth first, the whole planet in view (the 'view-earth' effect frames it);
 * then a stop picked, BOARD, and RIDE. Looking is free; only a ride costs.
 */
export const EARTH: TutorialStep = {
  id: 'earth',
  title: 'Earth',
  caption: "This is Earth! Hyperspace is a train line with stops all over the planet. Let's ride it somewhere.",
  effect: 'view-earth',
  branch: true,
  then: 'earth-pick',
}

/**
 * Earth to look at, on a browser that cannot ride (#896: Firefox and Safari
 * cap a number below what a ride's proof needs, so every ride is refused
 * there, HOSAKA's too). One panel: the planet, why there is no ride, and
 * FINISH back to the choices.
 */
export const EARTH_LOOK: TutorialStep = {
  id: 'earth-look',
  title: 'Earth',
  caption: "This is Earth! Hyperspace is a train line with stops all over the planet. Riding it needs Chrome, Edge or Brave on a computer or an Android phone, so here you can look but not ride.",
  hint: 'Drag to look around. FINISH when you are done.',
  effect: 'view-earth',
  branch: true,
}

/**
 * A short trip picked as the ride's destination: one listed under the
 * caption, or a tap on a stop that is one (tutorial/earthRoute.ts
 * 'pick-stop', tutorial/shortTrip.ts). Never a stop hours away (new-user
 * write-up, 2026-11-21).
 */
export const EARTH_PICK: TutorialStep = {
  id: 'earth-pick',
  title: 'Pick a stop',
  caption: 'Each glowing dot is a stop. Pick a short trip below: a few minutes of computing on this device.',
  explain: 'A trip costs work for every stop the line passes, not for the distance. Stops a few along the line from yours are a short trip, wherever they are on Earth. HOSAKA can do the work for you, for the price shown.',
  panel: 'earth-trips',
  effect: 'pick-stop',
  wait: 'pick-stop',
  branch: true,
  then: 'earth-board',
}

/** The HYPERSPACE panel is first in the menu while the trip is taught, and BOARD glows; a stop not picked yet is asked for first. */
export const EARTH_BOARD: TutorialStep = {
  id: 'earth-board',
  title: 'Board',
  caption: 'Open the menu. Your trip is at the top. Tap BOARD.',
  scene: { target: 'keep', highlight: `${MENU_SHUT}, [data-panel-id="hyperspace"] .hyper__btn--board` },
  // HYPERSPACE first in the menu; while no short trip is picked, the step says so, lists them, and a tap on one picks it (tutorial/earthRoute.ts).
  effect: 'board-step',
  panel: 'earth-trips',
  wait: 'board',
  branch: true,
  then: 'earth-ride',
}

/**
 * RIDE glows (RIDE HERE when HOSAKA offers too). The step is done, and the
 * route checked off, once the ride starts, not when it lands; the choices
 * come back only once the ride arrives at the stop, or is cancelled or fails
 * (owner, 2026-11-14: they used to come back a moment after the start, over
 * the ride).
 */
export const EARTH_RIDE: TutorialStep = {
  id: 'earth-ride',
  title: 'Ride',
  caption: 'Tap RIDE to go!',
  explain: 'Every stop you pass takes work, done on this device, or sats if HOSAKA does it for you. Nothing is spent until you RIDE.',
  scene: { target: 'keep', highlight: `${MENU_SHUT}, [data-panel-id="hyperspace"] .hyper__actions .hyper__btn--ride, [data-panel-id="hyperspace"] .hyper__choicebtn--here` },
  // HYPERSPACE first, and the step says how long the trip takes here (tutorial/earthRoute.ts 'ride-step').
  effect: 'ride-step',
  // Only while the destination is not a short trip (set some other way, or re-priced once the speed is measured): RIDE is not offered then.
  panel: 'earth-trips',
  wait: 'ride',
  advanceOn: 'ride-over',
  branch: true,
}

/** AGENTS: the existing panel, in the menu, open to the key you are on (feedback item 7). */
export const AGENTS: TutorialStep = {
  id: 'agents',
  title: 'Your AI',
  caption: 'Your AI can be in cyberspace with you, and you can give it commands through ONOSENDAI.',
  captionDone: 'Copied. Paste it to your AI, and it can join you here.',
  hint: 'Tap COPY under Invite an agent.',
  // The menu opens on AGENTS by itself, and COPY pulses (owner, 2026-11-23: "this tutorial doesnt require you to do anything").
  scene: { target: 'keep', highlight: `${MENU_SHUT}, [data-panel-id="agents"] .agents__invite-copy` },
  effect: 'teach-agents',
  // Done on the press; FINISH only then, and the step waits for it.
  wait: 'agent-copy',
  stay: true,
  branch: true,
}

/** A friend in cyberspace: add the owner as a TARGET, spectate his chain (feedback item 11a). */
export const FRIEND: TutorialStep = {
  id: 'friend',
  title: 'See a friend',
  caption: "I'm arkinox, the creator of cyberspace. I'm in cyberspace too. I added myself to your TARGET panel. Watch where I have been.",
  // The owner's picture to the left of the caption (feedback 2026-11-12, item 11).
  speaker: OWNER_PUBKEY,
  hint: 'Open TARGET, then tap the chain chip to SPECTATE me.',
  explain: 'A TARGET is anyone you want to keep an eye on. The chain chip walks their moves, oldest to newest. SPECTATE rides along from your own head.',
  keepChips: ['chain'],
  scene: { target: 'keep', highlight: '.hamburger-menu' },
  effect: 'add-friend',
  branch: true,
}

/** BUILD: move a shard from ITEMS to the workshop, then place it with BUILD's OBJECT (feedback item 11b). */
export const BUILD_PLACE: TutorialStep = {
  id: 'build-place',
  title: 'Build something',
  caption: 'Move a shard from ITEMS to your workshop, then place it in BUILD.',
  captionDone: 'It stands in the world now, for everyone who finds it.',
  hint: 'Open the menu.',
  explain: 'BUILD puts what you hold into the world where the cursor is. The workshop is where you change or make a shard; it will not interrupt this.',
  // One press at a time (owner, 2026-11-23): each press's line and its pulsing control, worked out from what the player has done (tutorial/buildRoute.ts).
  scene: { target: 'keep', highlight: MENU_SHUT },
  effect: 'teach-build',
  // FINISH only once something is placed; the step waits for it.
  wait: 'placed',
  stay: true,
  branch: true,
}

/**
 * STRAYLIGHT CAFE (owner, 2026-11-14): the cyberspace community, a community
 * on Armada. Three panels, one thing each: what it is, bringing your identity
 * (by signer: hud/StraylightIdentity.tsx), and the invite, opened in a new
 * tab (tutorial/straylight.ts). FINISH on the last returns to the choices
 * with it checked off.
 */
export const STRAYLIGHT: TutorialStep = {
  id: 'straylight',
  title: 'Straylight Cafe',
  caption: 'Straylight Cafe is the cyberspace community hub. Hang out, ask questions, and show off what you make.',
  explain: 'It is a community on Armada, a chat app built on nostr, the same network cyberspace runs on. One identity works in both.',
  branch: true,
  then: 'straylight-identity',
}

/** Bringing your identity: the same signer, or (a local key) the key itself behind SHOW MY KEY. */
export const STRAYLIGHT_IDENTITY: TutorialStep = {
  id: 'straylight-identity',
  title: 'Bring your identity',
  caption: 'Copy your identity from this app to sign into Armada.',
  explain: 'On nostr, your identity is a key. An app signs with it through a signer that holds the key, or with a copy of the key itself.',
  panel: 'straylight-identity',
  branch: true,
  then: 'straylight-open',
}

/** The invite, in a new tab (tutorial/straylight.ts 'open-straylight'). */
export const STRAYLIGHT_OPEN: TutorialStep = {
  id: 'straylight-open',
  title: 'Open Straylight Cafe',
  caption: 'The invite opens in a new tab. Log in, accept it, and say hi!',
  action: { label: 'OPEN STRAYLIGHT CAFE', effect: 'open-straylight' },
  branch: true,
}

/**
 * SURVEY AND BUILD (owner, 2026-11-26): TERRAIN one thing per panel, each
 * done by the real thing (tutorial/terrainRoute.ts): open it, survey the
 * ground, mine a block, pick it, place it, build a little, and what it all
 * means. Every key is said beside its button for the desktop. TERRAIN is off
 * in the teaching list, so these steps let it through (`allows`); the steps
 * after the first need it open, and go back to the first while it is shut,
 * then on to where they were once it opens. They resume on themselves after a
 * reload (`resumes`). The route back at the choices shuts TERRAIN again. The
 * item is ticked off only once three blocks were placed on the build step.
 */
export const TERRAIN_OPEN: TutorialStep = {
  id: 'terrain-open',
  title: 'Open TERRAIN',
  caption: 'TERRAIN is WALK with block tools. Survey the ground, mine it and build with it. LOCAL keeps your blocks to yourself while you practice.',
  captionDone: "You're in TERRAIN.",
  hint: 'Tap TERRAIN (T) to open it.',
  // No EXPLAIN here: the card's row keeps TERRAIN (T) on one line at 375px beside BACK and SKIP.
  action: { label: 'TERRAIN (T)', effect: 'open-terrain' },
  // The card's own TERRAIN (T) glows: the newcomer view has no mode ring yet (newcomer/reveal.ts pad.modes),
  // so the button is the one way in on a phone; T and the mode button (store/modeOrder.ts TERRAIN_TEACHING_MODES) work too.
  scene: { target: 'keep', highlight: '.tutorial__action' },
  // A LIVE player hears that LOCAL keeps the blocks on the device; TERRAIN opening goes back to where the route was.
  effect: 'terrain-open-step',
  wait: 'terrain-open',
  // No SKIP: every later step needs TERRAIN open. BACK returns to the choices, and the ✕ closes the tutorial.
  gate: true,
  allows: ['terrain'],
  branch: true,
  then: 'terrain-survey',
}

export const TERRAIN_SURVEY: TutorialStep = {
  id: 'terrain-survey',
  title: 'Survey the ground',
  caption: "Hold SURVEY (G) for 5 seconds to reveal the ground. It comes from cyberspace's own structure, so everyone sees the same ground.",
  captionDone: 'The ground here is surveyed.',
  hint: 'Hold SURVEY (G) until the bar fills.',
  explain: 'The ground in a chunk is worked out from where the chunk is in cyberspace, so every player computes the same blocks. Once anyone surveys a chunk, everyone can build in it.',
  scene: { target: 'keep', highlight: '.terrain-act--survey' },
  // Ground someone surveyed already counts at once (tutorial/terrainRoute.ts), and the next step says so.
  effect: 'terrain-step',
  wait: 'terrain-survey',
  allows: ['terrain'],
  resumes: true,
  branch: true,
  then: 'terrain-mine',
}

export const TERRAIN_MINE: TutorialStep = {
  id: 'terrain-mine',
  title: 'Mine a block',
  caption: 'Tap or click a block to mine it (Q). It goes into your hotbar at the bottom.',
  captionDone: "It's in your hotbar now.",
  hint: 'Tap or click a block near you (Q).',
  scene: { target: 'keep', highlight: '.terrain-crosshair' },
  effect: 'terrain-step',
  wait: 'terrain-mine',
  allows: ['terrain'],
  resumes: true,
  branch: true,
  then: 'terrain-pick',
}

export const TERRAIN_PICK: TutorialStep = {
  id: 'terrain-pick',
  title: 'Pick it',
  caption: 'Tap the slot with your block, press 1 to 9, or turn the wheel.',
  captionDone: 'That block is in your hand.',
  hint: 'Tap the glowing slot (1 to 9).',
  // The slot holding a block glows (tutorial/terrainRoute.ts).
  effect: 'terrain-step',
  wait: 'terrain-pick',
  allows: ['terrain'],
  resumes: true,
  branch: true,
  then: 'terrain-place',
}

export const TERRAIN_PLACE: TutorialStep = {
  id: 'terrain-place',
  title: 'Place it',
  caption: 'Tap PLACE (E), or right click, to put your block on the face at the cross.',
  captionDone: 'Placed!',
  hint: 'Aim at a block, then PLACE (E).',
  scene: { target: 'keep', highlight: '.terrain-act--place' },
  effect: 'terrain-step',
  wait: 'terrain-place',
  allows: ['terrain'],
  resumes: true,
  branch: true,
  then: 'terrain-build',
}

export const TERRAIN_BUILD: TutorialStep = {
  id: 'terrain-build',
  title: 'Build a little',
  caption: 'Place 3 blocks to make something: a step, a wall or a tower. The block in your hand shows in the corner.',
  captionDone: 'You built something!',
  hint: 'Place 3 blocks with PLACE (E). Mine more with Q.',
  scene: { target: 'keep', highlight: '.terrain-act--place' },
  // How many are placed so far, and a word when the blocks run out (tutorial/terrainRoute.ts).
  effect: 'terrain-step',
  wait: 'terrain-build',
  allows: ['terrain'],
  resumes: true,
  branch: true,
  then: 'terrain-done',
}

export const TERRAIN_DONE: TutorialStep = {
  id: 'terrain-done',
  title: 'Your blocks',
  caption: 'Your blocks are part of cyberspace, like shards. In LIVE everyone sees them. Crew in your bag (I) lets friends build with you.',
  captionDone: 'Your blocks are part of cyberspace, like shards. In LIVE everyone sees them. Crew in your bag (I) lets friends build with you. FINISH leaves TERRAIN.',
  // Only seen when the build step was skipped (the card then waits, and its button reads SKIP).
  hint: 'Go BACK and place 3 blocks to tick this off.',
  explain: 'The bag is the last slot of the hotbar (I). It holds every block you carry, and Crew is at the bottom of it.',
  scene: { target: 'keep', highlight: '.terrain-slot--bag' },
  // Resumed with TERRAIN shut: open it first (tutorial/terrainRoute.ts).
  effect: 'terrain-step',
  // Done, and the item ticked off, only when the build step really happened this route; skipped to, the button reads SKIP and ticks nothing.
  wait: 'terrain-built',
  stay: true,
  // The bag keeps pulsing once the card is done: it says where Crew is.
  keepPulse: true,
  allows: ['terrain'],
  resumes: true,
  branch: true,
}

/** The last word: how to open the tutorial again (feedback items 10 and 17). */
export const FAREWELL: TutorialStep = {
  id: 'done',
  title: "That's the tour",
  caption: 'Want it again? Open the menu and tap TUTORIAL.',
  modal: true,
  go: 'FINISH',
}

export const TUTORIAL_SCRIPT: TutorialScript = {
  steps: [WELCOME, BOX, OPEN, TAKE, TO_PLOT, PLANT, BUD, INVENTORY, TO_COURSE, WALK, GRAVITY, RUN, FINISH, WORKSHOP, CHOICE, STRAYLIGHT, STRAYLIGHT_IDENTITY, STRAYLIGHT_OPEN, EARTH, EARTH_PICK, EARTH_BOARD, EARTH_RIDE, EARTH_LOOK, AGENTS, FRIEND, BUILD_PLACE, TERRAIN_OPEN, TERRAIN_SURVEY, TERRAIN_MINE, TERRAIN_PICK, TERRAIN_PLACE, TERRAIN_BUILD, TERRAIN_DONE, FAREWELL],
}
