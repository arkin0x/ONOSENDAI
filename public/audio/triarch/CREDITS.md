# TRIARCH's sounds

Its engine and its PRISM laser (src/lib/ships/sound/triarchSound.ts, prismSound.ts). Every file is made only of
recordings, and every recording is Creative Commons 0: each is cut, played faster or slower to tune it, filtered,
evened and mixed (scripts/triarch-sfx-render.mjs). Nothing is synthesised and nothing is from Mixkit, so these files
are covered by Creative Commons 0 alone, as their recordings are. Made on 2027-01-02, 48 kHz mono.

Everything is tuned to A. The cores hum on A; the pods' whine stands on A5, C sharp 6, E6 and A6 at the four throttle
steps; the laser's five bowls are a stack of fifths (G3, D4, A4, E5, B5) that slides onto A4.

## The engine

| File | What | Made from |
| --- | --- | --- |
| engine-core.mp3 | the deep drone: a 40 m ship's engines heard from a cabin, a ferry below deck, an engine room from its stairs; the drone's own overtones brought out so a phone's speaker keeps it. An 8 s loop | Freesound 274490, 398851, 74915 |
| engine-turbine.mp3 | one engine pod's whine, on E6: an F-16's turbine at idle (its one clean line near 8.6 kHz, played far slower), its octave over and under, an engine room's turbine line, a jet's breath. A 6 s loop; the app plays it three times, a hair apart, and pitches it by the throttle | Freesound 322178, 675727, 205581 |
| engine-cores.mp3 | the two Singularity cores: a transformer's hum on A, a substation's overtones, a large crystal bowl held on A3 (its own overtone is the C sharp above), a singing wine glass on that C sharp. An 8 s loop, never re-pitched | Freesound 155834, 395223, 194434, 447778 |
| engine-air.mp3 | the air over the hull, and the thrusters: the hiss at a cruise ship's funnel, the steady air inside a jet. A 6 s loop | Freesound 338041, 437922 |
| engine-boost.mp3 | the overboost held: an F-4 in full afterburner and two rocket launches, and over them two rubbed crystal bowls, on A6 and C sharp 7. A 6 s loop | Freesound 104883, 182794, 150452, 150457 |
| boost-in.mp3 | the overboost catching: a rocket's ignition, a contactor's thunk played low, two crystal bowls struck (A5, E6) | Freesound 182794, 262509, 150453, 150454 |
| boost-out.mp3 | the overboost letting go: the rocket's roar falling and closing, a hatch's hiss played low, the turbine's line gliding down | Freesound 182794, 402500, 322178 |
| seat-in.mp3 | getting in: the hatch seals, a contactor closes, the cores spin up from far below their note (the turbine's line, played at a rising speed), a hum wakes, and the ship's two notes rise: A, then C sharp | Freesound 402500, 262509, 322178, 194434, 150453, 150454 |
| seat-out.mp3 | getting out: the two notes fall, C sharp then A, the cores spin down, the hatch breathes out | Freesound 150454, 150453, 194434, 322178, 402500 |

A loop's file holds a second of the loop's end, then the loop, then a second of its start, so the app loops well
inside the file (from 1 s) and an encoder's own start and end are never in the loop.

## The PRISM laser

| File | What | Made from |
| --- | --- | --- |
| prism-bowl-a.mp3 | a large crystal bowl struck, on A3: the red, yellow and green rays' notes, by how fast the app plays it | Freesound 194434 |
| prism-bowl-b.mp3 | a singing bowl struck with a soft mallet, on E5: the blue and violet rays' notes | Freesound 415141 |
| prism-chimes.mp3 | wind chimes over the open fan, played a little fast so their strongest note is an A | Freesound 437337 |
| prism-glass.mp3 | the locked beam: a wet finger round a wine glass, on A5, the same glass an octave under it, and a second glass. A 4 s loop | Freesound 447778, 447799 |
| prism-hum.mp3 | the low hum under the locked beam: the transformer on A, the substation's overtones, a 20 kV arc's buzz. A 4 s loop | Freesound 155834, 395223, 210878 |
| prism-arc.mp3 | the crackle where the locked beam lands: an arc welder on steel, and the 20 kV arc's spit. A 3 s loop | Freesound 256915, 210878 |
| prism-release.mp3 | let go: a wine glass tapped, on A5, and one wind chime tube two octaves over the unison | Freesound 566925, 398494 |

## Creative Commons 0 recordings (Freesound)

Each was downloaded as its original file through the Freesound API (`/apiv2/sounds/<id>/download/`) on 2027-01-02,
its licence read through the API first: each is Creative Commons 0 1.0
(http://creativecommons.org/publicdomain/zero/1.0/). No preview file is used.

| ID | Title | Author | URL |
| --- | --- | --- | --- |
| 274490 | Large ship engine running recorded in cabin | timsc | https://freesound.org/people/timsc/sounds/274490/ |
| 398851 | 170722_MediumFerry_BelowDeck_R.wav | blaukreuz | https://freesound.org/people/blaukreuz/sounds/398851/ |
| 74915 | ferry engine room2.wav | mrmayo | https://freesound.org/people/mrmayo/sounds/74915/ |
| 322178 | F16 fighter jet start up.aif | ikbenraar | https://freesound.org/people/ikbenraar/sounds/322178/ |
| 675727 | S28-19 Engine room; high whine from turbines.wav | craigsmith | https://freesound.org/people/craigsmith/sounds/675727/ |
| 205581 | Jet Turbine Noise.flac | qubodup | https://freesound.org/people/qubodup/sounds/205581/ |
| 155834 | Electrical vibration of an electric transformer box | felix.blume | https://freesound.org/people/felix.blume/sounds/155834/ |
| 395223 | substation1.wav | AGC66 | https://freesound.org/people/AGC66/sounds/395223/ |
| 194434 | CrystalBowl_96Khz24bit.wav | psuess | https://freesound.org/people/psuess/sounds/194434/ |
| 447778 | glass - singing wine glass - full 02.wav | Anthousai | https://freesound.org/people/Anthousai/sounds/447778/ |
| 447799 | glass - singing wine glass - half full 05.wav | Anthousai | https://freesound.org/people/Anthousai/sounds/447799/ |
| 338041 | Cruiseship - outside, at the funnel next to main engine intake | Alcappuccino | https://freesound.org/people/Alcappuccino/sounds/338041/ |
| 437922 | G10-07-Constant Jet Noise - Interior.wav | craigsmith | https://freesound.org/people/craigsmith/sounds/437922/ |
| 104883 | Afterburner sound.wav | StoneyJ | https://freesound.org/people/StoneyJ/sounds/104883/ |
| 182794 | Rocket Launch.flac | qubodup | https://freesound.org/people/qubodup/sounds/182794/ |
| 150452 | Crystal Bowl A4 1.wav | caiogracco | https://freesound.org/people/caiogracco/sounds/150452/ |
| 150457 | Crystal bowl Ab4 1.wav | caiogracco | https://freesound.org/people/caiogracco/sounds/150457/ |
| 150453 | Crystal bowl hit F3 1.wav | caiogracco | https://freesound.org/people/caiogracco/sounds/150453/ |
| 150454 | Crystal bowl F#3 1.wav | caiogracco | https://freesound.org/people/caiogracco/sounds/150454/ |
| 262509 | Gym Lights Powering Up | OBXJohn | https://freesound.org/people/OBXJohn/sounds/262509/ |
| 402500 | door, open, space hatch, hydraulic.wav | pointparkcinema | https://freesound.org/people/pointparkcinema/sounds/402500/ |
| 415141 | singing bowl - single strike 6 | s-light | https://freesound.org/people/s-light/sounds/415141/ |
| 437337 | Wind chimes 1 | giddster | https://freesound.org/people/giddster/sounds/437337/ |
| 210878 | highvoltagearc.wav | Sclolex | https://freesound.org/people/Sclolex/sounds/210878/ |
| 256915 | Arc Welding.wav | squashy555 | https://freesound.org/people/squashy555/sounds/256915/ |
| 566925 | 20180325_Wine glass.wav | cabled_mess | https://freesound.org/people/cabled_mess/sounds/566925/ |
| 398494 | wind chimes - single 01.wav | Anthousai | https://freesound.org/people/Anthousai/sounds/398494/ |

205581's and 182794's pages say their audio comes from a US government agency's video, which is public domain; they
are CC0 on Freesound as well. 402500's page says it is a tripod's hydraulics, recorded and then pitched and equalised
by its author.
