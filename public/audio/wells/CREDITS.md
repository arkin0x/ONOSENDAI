# The gravity wells' sounds

| File | What | Made from |
| --- | --- | --- |
| well-enter.mp3 | a well's pull takes you: a low rumble throbbing and rising, a woosh and air over it (2.7 s) | synthesis (the sub, its saw body, the air) and Mixkit 1486 |
| well-enter-wild.mp3 | a wild well's pull: the rumble lurching, under a jungle twisted out of shape (2.9 s) | synthesis and Mixkit 2414, 322, 2419, 2436, 105 |
| well-land.mp3 | two feet landing on a placed well's core, the soles grinding on the metal as the weight settles, then the core ringing like a struck plate (3.0 s) | Mixkit 753, 1270, 200, 3158 and synthesis (the body thumps, the plate's partials) |
| well-land-wild.mp3 | two feet landing on a wild well's core: it cracks, dirt crumbles and trickles away, a flame whooshes up, and under it a deep bell is struck and rings on out of tune, beating, the dark mirror of the placed core's ring (3.5 s) | Mixkit 753, 1270, 1273, 756, 404, 402, 1345 and synthesis (the body thumps, the bell's partials) |

**These four files are not covered by this repository's licence.** They
contain recordings under the
[Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree), not
CC BY-SA 4.0 (`LICENSE`), and are excluded from it (`NOTICE.md`, Third-party
material). They may be used as part of ONOSENDAI, but they may not be
redistributed on their own as sound files, from this repository or from a copy
of it. The synthesised layers in them are our own.

## The Mixkit recordings

Free to use in a project, no attribution required; not to be redistributed on
their own. Each is Mixkit sound effect number _n_, downloaded on 2026-12-28 (200 later the same day) from
`https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3`. None of them
is in this repository as it came: only cut, slowed, filtered and mixed into the
four files above.

| Number | Title | Used for |
| --- | --- | --- |
| 753 | Heavy fall into mud | the two feet (its two hits, slowed and warmed) |
| 1270 | Footsteps on stones loop | the scuff of each sole |
| 200 | Industrial metal sliding door | the soles grinding on the placed core (slowed, narrowed, juddering) |
| 3158 | Thin metal plate drop | the metal of the contact under the ring |
| 1486 | Cinematic tunnel reverb woosh | the woosh over the rumble |
| 2414 | Night forest with insects | the insect bed, slowed, through a phaser |
| 322 | Futuristic Sci Fi insect plague sounds | the chitters, scattered as grains through a comb filter |
| 2419 | Jungle ape sound | the distant call, pitched far down |
| 2436 | Bird screeching in the jungle | the wail, pitched down, swelling out of a reverse reverb |
| 105 | Monkey excited screech | the far-off screech, late, through a comb filter |
| 1273 | Gravel stones small avalanche | the crack |
| 756 | Falling hit on gravel | the crunch under the second foot |
| 404 | Dusty debris short fall | the dirt crumbling |
| 402 | Dirt debris falling | the dirt trickling away |
| 1345 | Short fire whoosh | the flame |

## How they are made

`node scripts/well-sfx-render.mjs <folder of the recordings> public/audio/wells`
with the recordings downloaded as `<n>.mp3`. Each sound is rendered at 44.1 kHz
mono, faded out, normalised to a peak of -1 dBFS and encoded as MP3 (LAME VBR
quality 6) with ffmpeg, as the other recordings here are; the noise and the
grains are seeded, so a run makes the same files. About 80 KB together.

The rumble's sub (30 to 48 Hz) carries a sawtooth body and its own harmonics up
to about 900 Hz, so a phone's small speaker, which cannot play the sub, still
hears it and its throb. They play through lib/sfx.ts (lib/sfxFiles.ts
WELL_FILES), behind its gates; until they have come, lib/sfxWell.ts plays a
plainer synthesised sound in their place.
