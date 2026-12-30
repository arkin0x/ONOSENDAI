# The Cyber Hornet's sounds

| File | What | Made from |
| --- | --- | --- |
| engine-loop.mp3 | the engine, "Turbine" (the owner's pick, 2026-12-29): a jet turbine idling, a grinder, a rotor, a hub motor and a tram's traction motor in one 6 s loop, written twice over (12 s; the app loops the 6 s from 3 s, so the encoder's start is never in the loop). The app pitches it and filters it by speed (src/lib/ships/hornet/hornetVoice.ts) | Freesound 187734, 347446, 188242, 697379, 693444, 390162 and 547960, all CC0 |

| accel-press.mp3 | ACCEL pressed: a short surge (a 40 ms rise so it never clicks against the engine) | Freesound 390162 and 386229 (CC0), Mixkit 2608, a quiet synthesised thump |
| accel-release.mp3 | ACCEL let go: the ease-off (not played since 2026-12-30: the loop's own fall carries the release) | Freesound 390162, 386229 and 185515 (CC0), Mixkit 1811 |
| fans-open.mp3 | the heat sink fans opening: unlatch, actuator, blades sliding out, four ticks, lock, a puff | Freesound 481789, 188821, 520514, 448418, 759976 (only its lock, 8.4 to 8.9 s) and 848819 (CC0), Mixkit 2857 and 2858, a quiet synthesised thump under the lock |
| fans-fold.mp3 | the fans folding: actuator, blades sliding home, a softer lock | Freesound 188821 and 217173 (CC0), Mixkit 2857 and 2853 |
| jump-launch.mp3 | the leap | Freesound 390162, 386229 and 848819 (CC0), Mixkit 2604, a quiet synthesised thump |
| landing-thump.mp3 | the landing | Freesound 188821, 217173, 185515 and 392008 (CC0), Mixkit 201, a quiet synthesised thump |
| engine-start.mp3 | the start on getting on (2026-12-31): the key's quarter turn, the button, the starter's contactor and whine, the turbine spooling up to the loop | Freesound 818298, 668118, 524908 and 491407, all CC0 (nothing synthesised, nothing from Mixkit) |

engine-loop.mp3 holds nothing synthesised and nothing from Mixkit: it is covered by Creative Commons 0 alone, as its
recordings are. The one-shots each hold a little Mixkit under their recordings (below), so they are excluded from the
code license (NOTICE.md); the synthesised thump in four of them is one quiet layer, never the sound. All made on
2026-12-29 from the original files (Freesound) and the Mixkit preview files, 48 kHz mono.

## Creative Commons 0 recordings (Freesound)

| ID | Title | Author | URL |
| --- | --- | --- | --- |
| 187734 | Idle F-22 Jet Plane.flac | qubodup | https://freesound.org/people/qubodup/sounds/187734/ |
| 347446 | Angle grinder on/off grinding | Kinoton | https://freesound.org/people/Kinoton/sounds/347446/ |
| 188242 | Toy Drone Engine Close | qubodup | https://freesound.org/people/qubodup/sounds/188242/ |
| 697379 | Electric Scooter | IENBA | https://freesound.org/people/IENBA/sounds/697379/ |
| 693444 | Tram accelerating decelerating (contact mic) | AppleCorey | https://freesound.org/people/AppleCorey/sounds/693444/ |
| 390162 | DeWalt 18V Cordless Combi Drill 170427_1452.wav | megashroom | https://freesound.org/people/megashroom/sounds/390162/ |
| 547960 | Dryer Exhaust Jet RX.wav | greysound | https://freesound.org/people/greysound/sounds/547960/ |
| 386229 | Pneumatic angle grinder - Uryu uag50 - Start 4 | ldezem | https://freesound.org/people/ldezem/sounds/386229/ |
| 818298 | Key Turn without Ignition | microman502 | https://freesound.org/people/microman502/sounds/818298/ |
| 668118 | button_sound.wav | TheIronGod | https://freesound.org/people/TheIronGod/sounds/668118/ |
| 524908 | Starter_75hp.wav | Engineer_815 | https://freesound.org/people/Engineer_815/sounds/524908/ |
| 491407 | Jet engine startup | SamsterBirdies | https://freesound.org/people/SamsterBirdies/sounds/491407/ |
| 848819 | Air from compressor 100psi | andrewfordham | https://freesound.org/people/andrewfordham/sounds/848819/ |
| 188821 | Servo noises | peridactyloptrix | https://freesound.org/people/peridactyloptrix/sounds/188821/ |
| 520514 | Small servo (arduino) | gpag1 | https://freesound.org/people/gpag1/sounds/520514/ |
| 448418 | Metal Slide 2 | LordForklift | https://freesound.org/people/LordForklift/sounds/448418/ |
| 217173 | Metal Till Cash Drawer Slide In And Out.wav | lolamadeus | https://freesound.org/people/lolamadeus/sounds/217173/ |
| 759976 | Motors_SUV_Trunk_autoclose | SoundsofTheMachine | https://freesound.org/people/SoundsofTheMachine/sounds/759976/ |
| 481789 | Metallic latch release.wav | Crinkem | https://freesound.org/people/Crinkem/sounds/481789/ |
| 185515 | Air compressor valve | soneproject | https://freesound.org/people/soneproject/sounds/185515/ |
| 392008 | HEAVY BAG DROP DIRT.wav | burbujafilms | https://freesound.org/people/burbujafilms/sounds/392008/ |

187734's page says its audio comes from a US government agency's video, which is public domain; it is CC0 on
Freesound as well.

## Mixkit (Mixkit Sound Effects Free License)

https://mixkit.co/license/#sfxFree : free to use in this project, not to be passed on as stand-alone sound files. Each
is `https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3`.

| Number | Title | In |
| --- | --- | --- |
| 2608 | Air zoom vacuum | accel-press.mp3 |
| 1811 | Electric kitchen mixer stop | accel-release.mp3 |
| 2857 | Gear fast lock tap | fans-open.mp3, fans-fold.mp3 |
| 2858 | Gear metallic lock sound | fans-open.mp3 |
| 2853 | Safe lock | fans-fold.mp3 |
| 2604 | Deep air woosh | jump-launch.mp3 |
| 201 | Prison metal door close | landing-thump.mp3 |
