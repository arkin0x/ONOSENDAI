# The Brawler's gatling sounds

| File | What | Made from |
| --- | --- | --- |
| gun-spin-up.mp3 | FIRE held: the engage clack and hydraulic pressure, the drive whining and grumbling up, the barrel clacks speeding into a buzz at the firing rate, the feed engaging, a swell into the first round (2.0 s) | Mixkit 1665, 2709, 2753, 2646, 1674, 2642, 1679, 2858 and synthesis |
| gun-fire-loop.mp3 | the gun firing: one tearing roar at 65 rounds a second, the loop twice over (6.0 s; the app loops the 3 s from 1.5 s, so the seam is in the middle of the file) | Freesound 205582 (the A-10's GAU-8) and 163119 (a Phalanx), Mixkit 2642, 1674, 2646 and synthesis |
| gun-spin-down.mp3 | FIRE let go: the release clack, pressure venting, the motor falling, the barrels slowing into single clacks, a last settle click (1.5 s) | Mixkit 1659, 1458, 2737, 2646, 1674 and synthesis |
| gun-tail.mp3 | the thunder after you let go: the cannon's ring-out, the burst rolling back darker four times, the GAU-8's growl heard from the ground, thunder under it (4.6 s) | Freesound 163119, DVIDS 151088, Mixkit 1296, 1690 and synthesis |
| gun-hit-1.mp3, gun-hit-2.mp3, gun-hit-3.mp3 | a heavy round on a block: a low punch, a crack, struck metal, falling stone; 2 and 3 with a ricochet (0.62 s each) | Mixkit 2980, 403 (1); 2177, 404 (2); 2183, 400 (3); and synthesis |

**These seven files are not covered by this repository's licence.** They
contain recordings under the
[Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree), not
CC BY-SA 4.0 (`LICENSE`), and are excluded from it (`NOTICE.md`, Third-party
material). They may be used as part of ONOSENDAI, but they may not be
redistributed on their own as sound files, from this repository or from a copy
of it. The public domain and CC0 recordings in them, and the synthesised
layers, carry no such limit.

## Public domain and CC0 recordings

| Source | Title | Author | Licence | Used for |
| --- | --- | --- | --- | --- |
| [Freesound 205582](https://freesound.org/people/qubodup/sounds/205582/) | A-10.ogg | qubodup | CC0 1.0 (from a video by a US Government agency, public domain) | the core of the fire loop: the GAU-8 burst |
| [Freesound 163119](https://freesound.org/people/qubodup/sounds/163119/) | Navy MK 15 Phalanx CIWS Anti-Air Fast Burst | qubodup | CC0 1.0 (from a video by a US Government agency, public domain) | the fire loop's second layer, slowed; its ring-out in the tail |
| [DVIDS video 151088](https://www.dvidshub.net/video/151088/124th-asos-kin-appreciation-day-b-roll) | 124th ASOS Kin Appreciation Day - B-Roll | Staff Sgt. Robert Barney, 124th Fighter Wing (Idaho Air National Guard), 2012 | Public domain (a US military work, marked so on its page) | the tail: an A-10's strafing run heard from the range |

The use of DVIDS material implies no endorsement by the US military
(https://www.dvidshub.net/about/copyright).

## The Mixkit recordings

Free to use in a project, no attribution required; not to be redistributed on
their own. Each is Mixkit sound effect number _n_, downloaded on 2026-12-28 from
`https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3`. None of them
is in this repository as it came: only cut, slowed, pitched, filtered and mixed
into the files above.

| Number | Title | Used for |
| --- | --- | --- |
| 1674 | Revolver chamber spin | barrel clack grains; the last settle click |
| 2642 | Noise of spinning rattle | barrel clack grains; the feed rattle in the loop |
| 1665 | Shotgun hard pump | barrel clack grains; the engage clack |
| 2646 | Spinning electric machine | the motor, wound up, steady in the loop, wound down |
| 2753 | Tank engine working | the grumble in the spin-up |
| 2709 | Hydraulic bus door | the hydraulic pressure at the start of the spin-up |
| 1679 | Sci fi plasma gun power up | the swell in the spin-up, pitched down |
| 2858 | Gear metallic lock sound | the feed engaging |
| 2737 | Spaceship engines slow down | the falling body in the spin-down |
| 1659 | Shotgun pump | the release clack |
| 1458 | Steam swoosh | the pressure venting in the spin-down |
| 1296 | Thunder deep rumble | under the tail |
| 1690 | Distant explosion | the far boom in the tail |
| 2980 | Factory metal hard hit | hit 1's clank |
| 2177 | Metal grill quick hit | hit 2's clank |
| 2183 | Glass hitting a metal | hit 3's clank |
| 403 | Stone debris falling | hit 1's debris |
| 404 | Dusty debris short fall | hit 2's debris |
| 400 | Stones and rocks falling | hit 3's debris |

## How they are made

`node scripts/brawler-gun-sfx-render.mjs <folder of the recordings> <out folder>`
(the folder holds fs-205582.ogg, fs-163119.ogg, dvids-151088-186s-194s.flac and
mixkit/<n>.mp3) renders 48 kHz WAVs, seeded, so a run makes the same files.
Variant A of each is encoded with ffmpeg at 44.1 kHz mono as MP3 (LAME VBR), as
the other recordings here are: quality 6, and quality 2 for the fire loop so
its seam stays clean (encoded as two copies of the loop, so the encoder's
padding falls outside the part that loops). About 145 KB together. They play
through the one audio context (lib/ships/sound/gatlingSound.ts, lib/sfxFiles.ts
GUN_FILES), behind lib/sfx.ts's gates.
