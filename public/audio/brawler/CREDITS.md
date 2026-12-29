# The Brawler's gatling sounds

| File | What | Made from |
| --- | --- | --- |
| gun-spin-up.mp3 | FIRE held: the engage clack and hydraulic pressure, the drive whining and grumbling up, the barrel clacks speeding into a buzz at the firing rate, the feed engaging, a swell into the first round (2.0 s) | Mixkit 1665, 2709, 2753, 2646, 1674, 2642, 1679, 2858 and synthesis |
| gun-fire-loop.mp3 | the gun firing: one tearing roar at 65 rounds a second, the loop twice over (6.0 s; the app loops the 3 s from 1.5 s, so the seam is in the middle of the file) | Freesound 205582 (the A-10's GAU-8) and 163119 (a Phalanx), Mixkit 2642, 1674, 2646 and synthesis |
| gun-spin-down.mp3 | FIRE let go: the release clack, pressure venting, the motor falling, the barrels slowing into single clacks, a last settle click (1.5 s) | Mixkit 1659, 1458, 2737, 2646, 1674 and synthesis |
| gun-tail.mp3 | the thunder after you let go: the cannon's ring-out, the burst rolling back darker four times, the GAU-8's growl heard from the ground, thunder under it (4.6 s) | Freesound 163119, DVIDS 151088, Mixkit 1296, 1690 and synthesis |
| gun-hit-1.mp3, gun-hit-2.mp3, gun-hit-3.mp3 | a heavy round on a block: a low punch, a crack, struck metal, falling stone; 2 and 3 with a ricochet (0.62 s each) | Mixkit 2980, 403 (1); 2177, 404 (2); 2183, 400 (3); and synthesis |

**These seven files, and the eighteen below (block breaks, tractor beam, ULTRASURVEY, work pad, Ammo Can, the gun run dry), are not covered by this repository's licence.** They
contain recordings under the
[Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree), not
CC BY-SA 4.0 (`LICENSE`), and are excluded from it (`NOTICE.md`, Third-party
material). They may be used as part of ONOSENDAI, but they may not be
redistributed on their own as sound files, from this repository or from a copy
of it. The public domain and CC0 recordings in them, and the synthesised
layers, carry no such limit.

## The Freesound recordings are used from their originals (2026-12-29)

Every Freesound recording named in this file (the gatling's, the block breaks', the Ammo Can's and the dry spin's) was
downloaded as its original file through the Freesound API (`/apiv2/sounds/<id>/download/`) on 2026-12-29, its licence
read through the API first: each is Creative Commons 0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/). The
gatling's fire loop and tail, the block breaks, the Ammo Can and the dry spin and clack were rendered again from those
originals (the same render, the same level) and encoded as before; the files that hold no Freesound recording are as
they were. The Mixkit recordings are Mixkit's own downloads, as said below.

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
mixkit/<n>.mp3; since 2026-12-29 the two fs- files hold the Freesound originals' audio under those names) renders 48 kHz WAVs, seeded, so a run makes the same files.
Variant A of each is encoded with ffmpeg at 44.1 kHz mono as MP3 (LAME VBR), as
the other recordings here are: quality 6, and quality 2 for the fire loop so
its seam stays clean (encoded as two copies of the loop, so the encoder's
padding falls outside the part that loops). About 145 KB together. They play
through the one audio context (lib/ships/sound/gatlingSound.ts, lib/sfxFiles.ts
GUN_FILES), behind lib/sfx.ts's gates.

# The Brawler's other sounds (2026-12-29)

| File | What |
| --- | --- |
| block-break-c-1.mp3 to block-break-c-5.mp3 | a block the gatling breaks loose: a soft thud into a spill of gravel and crumbling stone (0.29 to 0.34 s) |
| ammo-loaded.mp3 | an Ammo Can fed to the gun: the can's latch, the belt feeding, the handle's clunk, a ready ping (1.25 s) |
| tractor-start.mp3 | GATHER on: the emitter switch, a transformer winding up, the beam opening (1.2 s) |
| tractor-loop.mp3 | GATHER held: a deep hum pulling 2.5 times a second, glass shimmer, air, crackle; a 4 s seamless loop three times over (the app loops the middle copy) |
| tractor-stop.mp3 | GATHER let go: the beam falling and darkening, the emitter shutting (1.1 s) |
| tractor-catch-1.mp3, tractor-catch-2.mp3, tractor-catch-3.mp3 | a block docking: an in-rush of air, a heavy clunk with a latch (0.42 s) |
| ultrasurvey-charge.mp3 | ULTRASURVEY held: clamps locking, a ratchet winding faster, a rocket engine building (10 s) |
| ultrasurvey-burst.mp3 | ULTRASURVEY's burst: a sub drop, an underground blast, ground collapsing, stones raining down (5.6 s) |
| workpad-on.mp3, workpad-off.mp3 | the work pad set down (a glass chord, glass pings, two guard latches) and folded away (2.5 s, 2.0 s) |

Each is real recordings first, with a synthesised layer under them (a sub or a thump). Rendered as 48 kHz WAVs and
encoded as the gatling's are: 44.1 kHz mono MP3, LAME VBR quality 6, quality 2 for the loop.

## Freesound recordings, CC0 1.0

| Source | Title | Author | Used for |
| --- | --- | --- | --- |
| [Freesound 270589](https://freesound.org/people/michorvath/sounds/270589/) | Anvil Hit 1 | michorvath | the work pad guards |
| [Freesound 478038](https://freesound.org/people/bozerikje/sounds/478038/) | Glass and chrystal ping ding | bozerikje | the work pad tiles |
| [Freesound 745014](https://freesound.org/people/tix99/sounds/745014/) | Glass Ping | tix99 | the work pad tiles |
| [Freesound 435223](https://freesound.org/people/dersinnsspace/sounds/435223/) | Tube hit 08, high+ringing | dersinnsspace | metal resonance: tractor start, catches, clamps, guards; the Ammo Can's ready ping |
| [Freesound 189217](https://freesound.org/people/Starvolt/sounds/189217/) | Axe Drop 1 Rear.wav | Starvolt | the catch clunk |
| [Freesound 349688](https://freesound.org/people/thaighaudio/sounds/349688/) | 070916 Machine room transformer hum 1.wav | thaighaudio | the hum of the tractor beam, the charge and the work pad; the Ammo Can's energy swell |
| [Freesound 547900](https://freesound.org/people/nicotep/sounds/547900/) | EDF_Electrical_substation.wav | nicotep | the tractor loop and the work pad |
| [Freesound 362975](https://freesound.org/people/follytowers/sounds/362975/) | Big Tesla coil sound cut.wav | follytowers | crackle: tractor loop, charge, burst, the Ammo Can |
| [Freesound 396293](https://freesound.org/people/BJCurlee/sounds/396293/) | Wine Glass Ringing/Singing | BJCurlee | shimmer: tractor loop, charge, the work pad bloom |
| [Freesound 723700](https://freesound.org/people/HECKFRICKER/sounds/723700/) | Ventilation Ouput, Large, Airy | HECKFRICKER | the air in the tractor loop |
| [Freesound 392008](https://freesound.org/people/burbujafilms/sounds/392008/) | HEAVY BAG DROP DIRT.wav | burbujafilms | the block break's thud |
| [Freesound 319222](https://freesound.org/people/worthahep88/sounds/319222/) | Single Rock hit Dirt.wav | worthahep88 | the block break's thud |
| [Freesound 319229](https://freesound.org/people/worthahep88/sounds/319229/) | Single Rock hit dirt 2.wav | worthahep88 | the block break's thud |
| [Freesound 570970](https://freesound.org/people/dichardson/sounds/570970/) | Gravel Drop 1.wav | dichardson | the block break's gravel |
| [Freesound 179341](https://freesound.org/people/lolamadeus/sounds/179341/) | Gravel Impacts and Falls.wav | lolamadeus | the block break's gravel |
| [Freesound 521956](https://freesound.org/people/Kastenfrosch/sounds/521956/) | Stone Crumble 2 | Kastenfrosch | the block break's crumbling stones |
| [Freesound 586544](https://freesound.org/people/DanielPickens/sounds/586544/) | Ammo Box, Open-Close, Moving Handle.wav | DanielPickens | the Ammo Can's latch and lid |
| [Freesound 875288](https://freesound.org/people/Eoghan_HS/sounds/875288/) | Metal case with latches | Eoghan_HS | the Ammo Can's latch |
| [Freesound 881369](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/881369/) | An M60 machine gun being fully reloaded with the chain being replaced and top clamped shut // one take (foley) | serøutōnin//deprivəd | the Ammo Can's belt and clunk |
| [Freesound 734608](https://freesound.org/people/Vrymaa/sounds/734608/) | Chains - heavy | Vrymaa | the Ammo Can's belt |
| [Freesound 128157](https://freesound.org/people/ibirdfilm/sounds/128157/) | Rifle Cartridges clanging.mp3 | ibirdfilm | the rounds feeding from the Ammo Can |
| [Freesound 737219](https://freesound.org/people/areniporgen/sounds/737219/) | Browning M2 chamber | areniporgen | the Ammo Can's handle, clunk and feed |
| [Freesound 855598](https://freesound.org/people/qubodup/sounds/855598/) | Pulling and Releasing Barrett M82A1 Charging Handle to Load Round 1 (from a US National Guard video, public domain) | qubodup | the Ammo Can's handle and clunk |

With thanks to every author above; HECKFRICKER, dersinnsspace and serøutōnin//deprivəd asked for a mention.

## Mixkit recordings (Mixkit Sound Effects Free License)

Each is Mixkit sound effect number _n_, downloaded on 2026-12-29 from
`https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3`, only cut, pitched, filtered and mixed into the files
above.

| Number | Title | Used for |
| --- | --- | --- |
| 904 | Electricity reactor buzz | the body of the tractor loop |
| 2138 | Electricity intense hum | the edge of the tractor loop |
| 1808 | Electric switch | the emitter switch |
| 2857 | Gear fast lock tap | the emitter switch; the charge's ratchet; the work pad settling; the Ammo Can's feed |
| 3201 | Electric charge hum | the tractor start |
| 1465 | Vacuum swoosh transition | the in-breath of the tractor start and the end of the charge |
| 1811 | Electric kitchen mixer stop | the tractor stop's motor |
| 2604 | Deep air woosh | the tractor stop's air |
| 1458 | Steam swoosh | the tractor stop's air |
| 2853 | Safe lock | the emitter shutting; catch 1's latch; a clamp |
| 2608 | Air zoom vacuum | the in-rush before each catch; the end of the work pad folding |
| 201 | Prison metal door close | the low end of catches, clamps and guards; the weight of the Ammo Can's clunk |
| 3154 | Mechanical crate pick up | catch 2's latch |
| 2849 | Shut and lock | catch 3's latch |
| 2858 | Gear metallic lock sound | clamps; a guard |
| 2856 | Gear lock sound | clamps; a guard |
| 2850 | Robotic metallic lock process | a clamp |
| 1715 | Rocket engine ignition rumble | the charge's building bed |
| 1720 | Space rocket full power turbine | the charge from 4 s |
| 2603 | Electric welding and sparkles | the charge's last 4 s |
| 1686 | Underground explosion impact echo | the burst's low blast |
| 783 | Submarine metal impact | the hull taking the burst |
| 1703 | Explosion with rocks debris | the burst |
| 2958 | Collapsing structure | the burst |
| 2599 | Heavy electric shockwave impact | the burst's pulse |
| 1296 | Thunder deep rumble | under the burst's tail |
| 403, 400, 404 | Stone debris falling; Stones and rocks falling; Dusty debris short fall | earth and stones burying the ship; 404 is also the fine dust in the block break |
| 2936 | Wine glass clink | the work pad bloom |
| 1665 | Shotgun hard pump | a layer of the Ammo Can's clunk |
| 1679 | Sci fi plasma gun power up | the Ammo Can's energy swell |

How they are made: the sound designer's render script and notes, kept with the owner's project files (not in this
repository), from the recordings above.

# The gatling run dry (2026-12-29, round 11)

| File | What |
| --- | --- |
| gun-dry-spin-a.mp3 | FIRE held with no rounds: the same gun spinning dry, its drive and whine in the open, a drill press running free on the whine, wrench teeth ticking per round, a light knock of the empty feed once a turn; a 3 s seamless loop three times over (9.0 s; the app loops the middle copy). Set A, the owner's pick |
| gun-dry-clack.mp3 | the last round gone: the bolt closing on nothing (0.24 s) |

Real recordings first, with the approved gun's own synthesised drive and whine under them (what makes it the same gun)
and two small synthesised layers in the clack (a thump, a hollow ring). Rendered as 48 kHz WAVs by the sound
designer's render script (kept with the owner's project files, not in this repository) and encoded as the gatling's
are: 44.1 kHz mono MP3, LAME VBR quality 2 for the loop, quality 6 for the clack.

## Freesound recordings, CC0 1.0

Each page's licence read as CC0 1.0 (creativecommons.org/publicdomain/zero/1.0), downloaded 2026-12-29.

| Source | Title | Author | Used for |
| --- | --- | --- | --- |
| [Freesound 386179](https://freesound.org/people/ldezem/sounds/386179/) | Drill press - Free run | ldezem | the dry spin's real whine |
| [Freesound 591529](https://freesound.org/people/Rudmer_Rotteveel/sounds/591529/) | Ratchet Wrench Fast Multiple | Rudmer_Rotteveel | the teeth ticking once per round |
| [Freesound 411981](https://freesound.org/people/Stefan021/sounds/411981/) | Film Projector - Reel Runs Out | Stefan021 | the mechanical ticking bed (the steady run) |
| [Freesound 842989](https://freesound.org/people/Sadiquecat/sounds/842989/) | Airsoft MP5 Empty fire - NT5 Split mono | Sadiquecat | the empty feed's knock once a turn; one knock in the clack |
| [Freesound 460852](https://freesound.org/people/MPierluissi/sounds/460852/) | GUNRif_M1 GARAND DRY FIRE_MP.wav | MPierluissi | the dry clack |

## Mixkit recordings (Mixkit Sound Effects Free License)

The same recordings as the gatling's above, only cut, pitched, filtered and mixed in: 1674 (Revolver chamber spin),
2642 (Noise of spinning rattle) and 1665 (Shotgun hard pump), the barrel clack grains; 2642, the rattle bed; 2646
(Spinning electric machine), the gun's motor; 1659 (Shotgun pump), the body of the dry clack.
