/**
 * script.ts: the first-arrival tutorial, as data (first-arrival tutorial
 * design, 2026-11-10, §3; owner feedback 2026-11-11).
 *
 * Captions are in the owner's voice, short and plain. The welcome line and the
 * course line are the owner's own (feedback 2026-11-11, items 5 and 13).
 */

import type { TutorialScript, TutorialStep } from './types'
import { CONTROLS as C, CROSS, MINE_KEY, VIEW_SLOT } from './controls'

/**
 * arkinox's pubkey (npub1arkn0x...), the owner: offered as a friend to add and
 * spectate (feedback item 11a), and the face beside that step's caption. The
 * decoded hex, the same key demo/script.ts curates under.
 */
export const OWNER_PUBKEY = 'e8ed3798c6ffebffa08501ac39e271662bfd160f688f94c45d692d8767dd345a'

/**
 * The tutorial stands on MAIN and VIEW, the controls every player has (owner, 2026-12-04; 2026-12-22: "the tutorial has
 * controls/ui that isnt in the app anymore"). A hop is made in VIEW: the step lines the cursor up and HOP HERE is held.
 * Blocks and the course are MAIN's. Each control's word, key and place on the page come from tutorial/controls.ts.
 */
const HOLD_HOP = {
  hint: `Hold ${C.hop.word} (or Space) until the bar is full.`,
  hintFinger: `Hold ${C.hop.word} until the bar is full.`,
}
/** Back to MAIN: the lit VIEW. */
const TAP_VIEW = { hint: `Click ${C.recall.word} (${C.recall.key}), then press ${C.view.key} for ${C.view.word}.`, hintFinger: `Tap ${C.recall.word}, then ${C.view.word}.` }

export const WELCOME: TutorialStep = {
  id: 'welcome',
  title: 'Welcome to cyberspace!',
  caption: "A treasure chest has appeared near your location. Go see what's in it! 👀",
  modal: true,
  go: 'FIND IT',
  // Behind the card already: VIEW at your avatar, where the first hop is made.
  home: 'view',
  holdsGravity: true,
}

/** Move into the green box: being there reveals the chest (the scan does it, no button). */
export const BOX: TutorialStep = {
  id: 'box',
  title: 'The green box',
  caption: "The chest is in the green box. Being somewhere is how you find what's hidden there.",
  captionDone: "You're in.",
  ...HOLD_HOP,
  explain: 'Every place in cyberspace has a key, and the only way to get it is to be there or to do the work of being there. Things are hidden at a place under its key, so you find them by going there. The box is one region, 8 gibsons on a side.',
  // HOP HERE glows so a newcomer knows where to press; the camera
  // idles a slow spin around the cursor (tutorial/director.ts aim-box).
  // To walk into the box instead (asked of the owner, 2026-12-22): home 'main', effect 'face-box' (tutorial/mainView.ts)
  // and a hint naming the stick, or W A S D; the wait is the same.
  home: 'view',
  holdsGravity: true,
  scene: { target: 'self', highlight: C.hop.at, pad: true },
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
  explain: "Nothing opens by itself. This chest is locked to the box's region, and standing in the box gave you its key.",
  // No NEARBY chip on the chest cards (owner item #53, 2026-12-10: "in tutorial, the found nearby chip looks out of
  // place. should be hidden"): the chest itself is the thing to tap. It comes back as the tutorial ends. With NEARBY
  // gone the hint ("Tap the chest (or NEARBY), then OPEN.") would only say the caption again, so the line is the
  // coach's own "Your turn.".
  scene: { target: 'keep' },
  // The chest, its loot and the avatar framed clear of this card (owner, 2026-11-23).
  effect: 'chest-shot',
  holdsGravity: true,
  wait: 'open-chest',
}

/** TAKE is a tap too. */
export const TAKE: TutorialStep = {
  id: 'take',
  title: 'Take it',
  caption: "What's in the chest is yours, but you must claim each item.",
  hint: 'Tap the chest again, then TAKE ALL.',
  scene: { target: 'keep' },
  explain: 'What you take goes in your ITEMS, in the menu. A shard you take can be placed in the world, built with, or changed in the workshop.',
  effect: 'chest-shot',
  holdsGravity: true,
  wait: 'take',
  // No SKIP: the chest's moon blossom DNA is taken here (feedback 2026-11-12, item 8); TAKE ALL takes it with the rest.
  gate: true,
}

/** How many blocks the mine and place steps ask for (tutorial/terrainRoute.ts counts them). */
export const TERRAIN_BLOCKS = 3

/**
 * The blocks steps (owner, 2026-12-01: "replace planting a moon blossom with
 * hopping out a chunk and surveying and mining a few blocks, placing them,
 * then going to the WALK section. the end tutorial followup can teach them
 * how to place a shard"). One thing per card, each done by the real thing
 * (tutorial/terrainRoute.ts). First a hop out to the dig chunk, a chunk the
 * course never reaches (tutorial/layout.ts digChunk), lined up in VIEW so one
 * held HOP HERE gets there (tutorial/mainView.ts view-aim-chunk).
 */
export const TO_CHUNK: TutorialStep = {
  id: 'to-chunk',
  title: 'Find some blocks',
  caption: 'Cyberspace is made of blocks you can dig up and build with. Hop out to a chunk of open space to find some.',
  ...HOLD_HOP,
  explain: 'A chunk is a cube of space 32 gibsons on a side. This one is clear of the course, so dig all you like.',
  // HOP HERE glows, as on the box step.
  home: 'view',
  holdsGravity: true,
  scene: { target: 'self', highlight: C.hop.at, pad: true },
  wait: 'at-chunk',
  effect: 'view-aim-chunk',
  // SKIP passes every blocks card: digging anywhere else could reach the course.
  skipTo: 'back-to-course',
}

/**
 * The block tools are MAIN's: the lit VIEW, one press, goes back to MAIN with
 * them out (store/viewToggle.ts pressView). Until 2026-12-22 a BLOCK TOOLS (T)
 * button on the card opened them; T is SAVED now, and MAIN always has them.
 */
export const OPEN_TERRAIN: TutorialStep = {
  id: 'open-terrain',
  onFoot: true,
  title: 'Block tools',
  caption: 'Get your block tools out. You can still walk while you hold them.',
  captionDone: 'Ready to dig.',
  ...TAP_VIEW,
  scene: { target: 'keep', highlight: VIEW_SLOT },
  // In MAIN again, back to where the cards were, after a reload or a look through VIEW mid-way.
  effect: 'terrain-open-step',
  wait: 'terrain-open',
  // SKIP passes every blocks card, as on the hop: each later one needs the tools out, and they may not open
  // (something lined up to place, a ride, a look at the scene), so this card is never a wall.
  skipTo: 'back-to-course',
  allows: ['terrain'],
}

export const SURVEY: TutorialStep = {
  id: 'survey',
  onFoot: true,
  title: 'Survey',
  // With a mouse MAIN has no SURVEY button, only its key.
  caption: `Hold ${C.survey.key} for 5 seconds to reveal the ground. Everyone who comes here sees the same ground.`,
  captionFinger: `Hold ${C.survey.word} for 5 seconds to reveal the ground. Everyone who comes here sees the same ground.`,
  captionDone: 'The ground here is surveyed.',
  hint: `Hold ${C.survey.key} until the ring is full.`,
  hintFinger: `Hold ${C.survey.word} until the bar is full.`,
  explain: 'The ground in a chunk is worked out from where the chunk is in cyberspace, so every player computes the same blocks. Once anyone surveys a chunk, everyone can build in it.',
  scene: { target: 'keep', highlight: C.survey.at },
  // Ground someone surveyed already counts at once (tutorial/terrainRoute.ts), and the next card says so.
  effect: 'terrain-step',
  wait: 'terrain-survey',
  allows: ['terrain'],
  resumes: true,
}

export const MINE: TutorialStep = {
  id: 'mine',
  onFoot: true,
  title: 'Mine',
  caption: `Click a block to mine it (or ${MINE_KEY}). Mine ${TERRAIN_BLOCKS}.`,
  captionFinger: `Tap a block to mine it. Mine ${TERRAIN_BLOCKS}.`,
  captionDone: 'They are in your hotbar at the bottom.',
  hint: `Click blocks near you (or ${MINE_KEY}).`,
  hintFinger: 'Tap blocks near you.',
  scene: { target: 'keep', highlight: CROSS },
  // How many so far (tutorial/terrainRoute.ts).
  effect: 'terrain-step',
  wait: 'terrain-mine',
  allows: ['terrain'],
  resumes: true,
}

export const PLACE_BLOCKS: TutorialStep = {
  id: 'place-blocks',
  onFoot: true,
  title: 'Place them',
  // With a mouse MAIN has no PLACE button: a right click, or its key.
  caption: `Place your ${TERRAIN_BLOCKS} blocks with a right click (or ${C.place.key}). Make a step, a wall or a tower.`,
  captionFinger: `Place your ${TERRAIN_BLOCKS} blocks with ${C.place.word}. Make a step, a wall or a tower.`,
  captionDone: 'You built something!',
  hint: `Aim at a block or open air, then right click (or ${C.place.key}).`,
  hintFinger: `Aim at a block or open air, then ${C.place.word}.`,
  scene: { target: 'keep', highlight: C.place.at },
  // How many so far, and the slot to pick or a word to mine more when the hand is empty (tutorial/terrainRoute.ts).
  effect: 'terrain-step',
  wait: 'terrain-place',
  allows: ['terrain'],
  resumes: true,
}

/** Back by the course: VIEW opens on the plot beside it, one held HOP HERE away (tutorial/mainView.ts view-aim-plot). */
export const BACK_TO_COURSE: TutorialStep = {
  id: 'back-to-course',
  title: 'Back to the course',
  caption: 'Your blocks stay where you put them. Now hop back to the course.',
  ...HOLD_HOP,
  home: 'view',
  holdsGravity: true,
  scene: { target: 'self', highlight: C.hop.at, pad: true },
  wait: 'at-plot',
  effect: 'view-aim-plot',
}

/**
 * Steps a saved run may name that are gone, and where such a run picks up
 * (store/useTutorial.ts start): the moon blossom's (planted or not, the next
 * thing was ITEMS), and the old SURVEY AND BUILD route's, whose players had
 * done the basics (the choices card). A card taken out later goes here too,
 * mapped to where its run should pick up.
 */
export const RETIRED_STEPS: Readonly<Record<string, string>> = {
  'to-plot': 'inventory',
  plant: 'inventory',
  bud: 'inventory',
  'terrain-open': 'choice',
  'terrain-survey': 'choice',
  'terrain-mine': 'choice',
  'terrain-pick': 'choice',
  'terrain-place': 'choice',
  'terrain-build': 'choice',
  'terrain-done': 'choice',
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
  explain: 'Tap KEY ITEMS or OTHER LOOT and your BAG opens on them: tap a thing there to PLACE it in the world or EQUIP it on your hotbar.',
  // The ITEMS panel by its slot id (its two buttons, KEY ITEMS and OTHER LOOT): DISCOVERED shares the .panel--loot class.
  scene: { target: 'keep', highlight: '[data-panel-id="items"]' },
  effect: 'teach-inventory',
  holdsGravity: true,
  // NEXT closes the menu, so on a phone the course step is not behind it (feedback 2026-11-12, item 15).
  onNext: 'close-menu',
}

/**
 * To the course (owner, 2026-11-13): the player moves the cursor onto the
 * target over the start square themselves, with NUDGE (or a tap on it), and
 * HOPs there. Nothing aims it for them. NUDGE glows, then its arrows until the
 * cursor is on the target, then HOP HERE (tutorial/director.ts to-course).
 */
export const TO_COURSE: TutorialStep = {
  id: 'to-course',
  title: 'The course',
  caption: 'HOPs are the basic way to move through cyberspace, but running and jumping is a bit more fun! See the platform course? Use NUDGE to move your cursor onto the target above it.',
  hint: `${C.nudge.word} (${C.nudge.key}) opens the arrows. On the target, hold ${C.hop.word} (or Space).`,
  hintFinger: `Tap ${C.nudge.word}. On the target, hold ${C.hop.word}.`,
  home: 'view',
  holdsGravity: true,
  scene: { target: 'self', highlight: C.nudge.at, pad: true },
  wait: 'at-target',
  effect: 'to-course',
}

/** Walking is MAIN's: the lit VIEW goes back to it. */
export const WALK: TutorialStep = {
  id: 'walk',
  onFoot: true,
  title: 'Walk',
  caption: 'Now walk. Every step you take is a real move.',
  ...TAP_VIEW,
  explain: 'Walking, you see through your own eyes, and every step is proved and signed like a hop.',
  scene: { target: 'keep', highlight: VIEW_SLOT },
  // With the cursor off your avatar VIEW's slot is RECALL: said, and it glows (tutorial/mainView.ts back-to-main).
  effect: 'back-to-main',
  holdsGravity: true,
  wait: 'main',
}

/** GRAVITY in MAIN: fall, land, jump. */
export const GRAVITY: TutorialStep = {
  id: 'gravity',
  onFoot: true,
  title: 'Gravity',
  // DOWN doubles as GRAVITY (store/downGravity.ts): with gravity off the button reads DOWN, and a double tap turns it on.
  // With a mouse there is no DOWN, and GRAVITY stands beside the hotbar.
  caption: `Now press ${C.gravity.key} to turn ${C.gravity.word} on.`,
  captionFinger: `Now double tap ${C.down.word} to turn ${C.gravity.word} on.`,
  hint: `${C.gravity.word} (${C.gravity.key}), by your hotbar.`,
  hintFinger: `Double tap ${C.down.word}.`,
  scene: { target: 'keep', highlight: `${C.down.at}, ${C.gravity.at}` },
  effect: 'face-course',
  wait: 'gravity',
  needsMain: 'walk',
}

/** The run: three gaps and the trampoline up to the finish deck. */
export const RUN: TutorialStep = {
  id: 'run',
  onFoot: true,
  title: 'Run it',
  caption: 'Jump the gaps to the trampoline. It throws you up to the finish.',
  hint: `${C.jump.key} to jump, again in the air to jump higher.`,
  hintFinger: `${C.jump.word} to jump, again in the air to jump higher.`,
  needsMain: 'walk',
  explain: 'A jump takes you 5 up and as far as you press forward in the air. Press JUMP again in the air for 3 more. The finish is too high to jump to: land on the trampoline and press forward while it throws you. Fall off and you land on the floor below; walk to the step behind the start to climb back up. Hold Shift, or push the stick to its edge, to run.',
  wait: 'see-finish',
}

/** The finish chest: pieces to build a course of your own. */
export const FINISH: TutorialStep = {
  id: 'finish',
  title: 'You made it!',
  caption: 'Another chest, with pieces to build a course of your own. OPEN it and TAKE them.',
  // The mouse is held by MAIN's look: the cross is what clicks.
  hint: 'Look at the chest and click to OPEN it, then again to TAKE ALL.',
  hintFinger: 'Tap the chest to OPEN it, then again to TAKE ALL.',
  scene: { target: 'keep' },
  // Framed as the welcome chest is, once the player is in VIEW (in MAIN the eye is theirs).
  effect: 'finish-shot',
  wait: 'take-finish',
}

/** The workshop: change what you found, or make something new. Opened by its button, never by itself. */
export const WORKSHOP: TutorialStep = {
  id: 'workshop',
  title: 'The workshop',
  caption: 'Change what you found, or make something new.',
  hint: 'OPEN WORKSHOP. Close it when you are done.',
  explain: 'The workshop is where shards are made, on a grid. Anything you make there can go into the world: put it on your hotbar and PLACE it.',
  action: { label: 'OPEN WORKSHOP', effect: 'open-workshop' },
  // The shards found copied in, and the workshop opened on one with its MENU up (feedback 2026-11-12, item 10).
  effect: 'workshop-step',
  wait: 'workshop',
}

/**
 * The Cyber City (owner, 2026-12-10: "the cyber city is an incredible sight
 * to behold. make sure its in the tutorial"): right after the first chest,
 * whose shards it is made of, so nobody has to dig, walk and build to see it
 * (it was the last card of the basics until 2026-12-30). A free look through
 * the view (tutorial/director.ts 'view-city'), which ends with the card.
 */
export const CITY_FIRST: TutorialStep = {
  id: 'city-first',
  title: 'The Cyber City',
  caption: 'This is the Cyber City, at block 500,000 in the middle of hyperspace. Every piece of it is a shard like the ones you just found. You can travel here through hyperspace someday.',
  explain: 'Hyperspace is a train line with a stop for every bitcoin block, and block 500,000 is near its middle. Looking is free. Riding here takes work, or sats if HOSAKA does it for you.',
  effect: 'view-city',
  holdsGravity: true,
}

/**
 * The city again, from "Where next?": the same look, and FINISH back to the
 * choices. It keeps the old card's id, so a run saved on that card, whose
 * basics were done, picks up here and goes on to the choices.
 */
export const CITY: TutorialStep = {
  id: 'city',
  title: CITY_FIRST.title,
  caption: 'This is the Cyber City, at block 500,000 in the middle of hyperspace. You can travel here through hyperspace someday.',
  explain: CITY_FIRST.explain,
  hint: 'Drag to look around. FINISH when you are done.',
  effect: 'view-city',
  onMain: true,
  branch: true,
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
  // Every route starts from MAIN at your own head, the layout the player keeps after the tour (owner, 2026-12-08): out
  // of the course's WALK, an Earth view, a friend watched (tutorial/mainView.ts standInMain).
  home: 'main',
  onMain: true,
  // On a browser that cannot ride (Firefox, Safari: tutorial/earthRoute.ts 'ride-check'), Earth is offered to look at instead of to ride to.
  effect: 'ride-check',
  choices: [
    // First (owner, 2026-11-14): the community, where a newcomer meets the rest of us.
    { id: 'straylight', label: 'JOIN THE COMMUNITY', about: 'Hang out in Straylight Cafe, the cyberspace community.', step: 'straylight' },
    { id: 'city', label: 'SEE THE CYBER CITY', about: 'Look at the city at block 500,000.', step: 'city' },
    { id: 'hyperspace', label: 'TRAVEL TO EARTH', about: 'Ride hyperspace to a place on Earth.', step: 'earth', unless: 'cannot-ride' },
    { id: 'earth-look', label: 'SEE EARTH', about: 'Look at Earth and its train stops.', step: 'earth-look', when: 'cannot-ride' },
    { id: 'dungeon', label: 'PLAY THE DUNGEON', about: 'A game inside cyberspace, with its own rules.', when: 'dungeon' },
    { id: 'agents', label: 'BRING YOUR AI', about: 'Add your AI to cyberspace and talk to it here.', step: 'agents' },
    { id: 'friend', label: 'SEE A FRIEND', about: 'Add a friend and watch where they have been.', step: 'friend' },
    { id: 'build', label: 'BUILD SOMETHING', about: 'Place a shard from your hotbar in the world.', step: 'build-place' },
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
  branch: true,
}

/** A friend in cyberspace: the owner added as a TARGET, then SPECTATE on his row (feedback item 11a; owner, 2026-12-08). */
export const FRIEND: TutorialStep = {
  id: 'friend',
  title: 'See a friend',
  caption: "I'm arkinox, the creator of cyberspace. I'm in cyberspace too. I added myself to your TARGETS. Watch where I have been.",
  captionDone: 'You are watching my moves, oldest to newest. FINISH when you are done.',
  // The owner's picture to the left of the caption (feedback 2026-11-12, item 11).
  speaker: OWNER_PUBKEY,
  hint: 'Tap SPECTATE next to my name.',
  explain: 'A TARGET is anyone you want to keep an eye on: a marker points at them wherever they are. SPECTATE rides along with them, walking their moves from oldest to newest.',
  keepChips: ['chain'],
  // The menu opens with TARGETS first in it, and SPECTATE on the owner's row pulses (director.ts 'add-friend').
  scene: { target: 'keep', highlight: `${MENU_SHUT}, [data-panel-id="targets"] .targets__row[data-pubkey="${OWNER_PUBKEY}"] .targets__spectate` },
  effect: 'add-friend',
  // Done on the press; FINISH only then, and the step waits for it (as the AI step does).
  wait: 'spectate-friend',
  stay: true,
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
  branch: true,
}

/**
 * BUILD: a shard of yours on the hotbar, placed where you look (owner, 2026-12-08: "putting an owned shard into the
 * hotbar to place, and showing the right interface"; tutorial/buildRoute.ts). In MAIN, where the hotbar is.
 */
export const BUILD_PLACE: TutorialStep = {
  id: 'build-place',
  title: 'Build something',
  caption: 'Put a shard in the world. One of yours is in your hotbar.',
  captionDone: 'It stands in the world now, for everyone who finds it.',
  hint: 'Tap PLACE.',
  explain: 'Your hotbar holds anything you can place: blocks, shards, items and blueprints. EQUIP puts one there from your BAG. PLACE puts what is in your hand where you look; in VIEW, PLACE HERE puts it at the cursor. The workshop is where you change a shard or make a new one.',
  home: 'main',
  onMain: true,
  // One press at a time (owner, 2026-11-23): each press's line and its pulsing control, worked out from what the player has done (tutorial/buildRoute.ts).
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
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
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
  branch: true,
  then: 'straylight-open',
}

/** The invite, in a new tab (tutorial/straylight.ts 'open-straylight'). */
export const STRAYLIGHT_OPEN: TutorialStep = {
  id: 'straylight-open',
  title: 'Open Straylight Cafe',
  caption: 'The invite opens in a new tab. Log in, accept it, and say hi!',
  action: { label: 'OPEN STRAYLIGHT CAFE', effect: 'open-straylight' },
  // Past the basics the routes stand on MAIN (onMain), where the player will be after the tour (owner, 2026-12-08).
  onMain: true,
  branch: true,
}

/** The last word: how to open the tutorial again (feedback items 10 and 17). */
export const FAREWELL: TutorialStep = {
  id: 'done',
  title: "That's the tour",
  caption: 'Want it again? Open the menu and tap TUTORIAL.',
  modal: true,
  onMain: true,
  go: 'FINISH',
}

export const TUTORIAL_SCRIPT: TutorialScript = {
  steps: [WELCOME, BOX, OPEN, TAKE, CITY_FIRST, INVENTORY, TO_CHUNK, OPEN_TERRAIN, SURVEY, MINE, PLACE_BLOCKS, BACK_TO_COURSE, TO_COURSE, WALK, GRAVITY, RUN, FINISH, WORKSHOP, CHOICE, STRAYLIGHT, STRAYLIGHT_IDENTITY, STRAYLIGHT_OPEN, CITY, EARTH, EARTH_PICK, EARTH_BOARD, EARTH_RIDE, EARTH_LOOK, AGENTS, FRIEND, BUILD_PLACE, FAREWELL],
}
