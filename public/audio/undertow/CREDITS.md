# UNDERTOW's sounds (THE CHOIR)

| File | What | Made from |
| --- | --- | --- |
| hum-loop.mp3 | the hum (the cushion, always on): a power transformer as the root, the same transformer a fifth up, and a building transformer retuned from 60 Hz to 50 Hz so the three sing one chord. A 6 s loop, written twice over (12 s; the app loops the 6 s from 3 s, so the encoder's start is never in the loop). The app pitches it a fifth higher from rest to top speed (src/lib/ships/undertow/undertowVoice.ts) | Freesound 144559 and 125168, both CC0 |
| hum-rough-loop.mp3 | the rough hum (a squeezed cushion): the same two transformers' buzz, everything above about 220 Hz. 6 s, written twice | Freesound 125168 and 144559, both CC0 |
| thrust-loop.mp3 | the thrust: a real rocket launch's roar (NASA's Artemis II) and a gas-fired bronze furnace with its bellows. 6 s, written twice. The app low-passes it and opens it with ACCEL | Freesound 849949 and 173991, both CC0 |
| rush-loop.mp3 | the rush: highway wind through a car's open window, a wind tunnel, a tunnel's ventilation wind. 6 s, written twice | Freesound 685077, 234537 and 453637, all CC0 |
| brake-buffet-loop.mp3 | an airbrake out in the wind: air over a microphone and violent buffeting wind. 6 s, written twice; the app plays it once for each panel, each in its own ear | Freesound 20108 and 819581, both CC0 |
| lip-scrape-loop.mp3 | the hull grinding on a wall's lip: metal scraped on concrete and a metal pipe scraped on concrete, the pauses between strokes taken out. A 4 s loop, written twice (8 s; looped from 2 s) | Freesound 383794 and 104361, both CC0 |
| start.mp3 | getting in: a big breaker thrown, a kill switch's body under it (pitched down a little), a hall's lights powering up as the surge the hum rises out of | Freesound 139970, 131599 and 262509, all CC0 |
| land.mp3 | a landing: a massive structure's collision heard from inside (low-passed), a deep hollow thunk pitched down, a heavy bag dropped on dirt | Freesound 653294, 406493 and 392008, all CC0 |
| jump.mp3 | a jump (the pads kicking): a relay's loud click, the hollow thunk, a short burst of air, the head of an air brake's blast | Freesound 384701, 406493, 131302 and 504865, all CC0 |
| brake-open.mp3 | an airbrake opening: a pneumatic release and the head of an air brake's blast | Freesound 131302 and 504865, both CC0 |

Nothing here is synthesised and nothing is from Mixkit: every file is made only of Creative Commons 0 recordings, so
none of them needs an exclusion from the code license. All made on 2026-12-31 from the original files (Freesound,
through its API; never the preview files), 48 kHz mono, MP3 at 96 kbit/s. What was done to them: each was cut to its
steady part (or its one hit), filtered (high-pass, a low-pass where the table says, and a notch on the Waterloo
transformer's 900 Hz whine), leveled, and mixed; each
loop's ends were crossfaded into each other (the hums at the length where the transformer's wave meets itself in
phase), and nothing else.

## Creative Commons 0 recordings (Freesound)

| ID | Title | Author | URL |
| --- | --- | --- | --- |
| 144559 | Power Transformer Waterloo Station London-2.aiff | kiefspoon | https://freesound.org/people/kiefspoon/sounds/144559/ |
| 125168 | transformer-hum.aif | alienistcog | https://freesound.org/people/alienistcog/sounds/125168/ |
| 849949 | NASA Artemis II Moon Rocket Launch | qubodup | https://freesound.org/people/qubodup/sounds/849949/ |
| 173991 | Furnace.WAV | iankath | https://freesound.org/people/iankath/sounds/173991/ |
| 685077 | Car driving in highway with muffled wind, front window open recorded from the inside | felix.blume | https://freesound.org/people/felix.blume/sounds/685077/ |
| 234537 | Wind Tunnel | Electroviolence | https://freesound.org/people/Electroviolence/sounds/234537/ |
| 453637 | tunnel wind low constant ventilation tonal.flac | kyles | https://freesound.org/people/kyles/sounds/453637/ |
| 20108 | air over mic.wav | cognito perceptu | https://freesound.org/people/cognito%20perceptu/sounds/20108/ |
| 819581 | WINDDsgn_Buffeting Violent Wind_ZAZZ | zazz.sound.design | https://freesound.org/people/zazz.sound.design/sounds/819581/ |
| 383794 | Metal Scraping on Concrete | deleted_user_7146007 | https://freesound.org/people/deleted_user_7146007/sounds/383794/ |
| 104361 | Metal Pipe Scraped on Concrete in Basement.aif | RutgerMuller | https://freesound.org/people/RutgerMuller/sounds/104361/ |
| 139970 | Switch.Big.Power.wav | jessepash | https://freesound.org/people/jessepash/sounds/139970/ |
| 131599 | Kill Switch (Large Breaker Switch) .WAV | EchoCinematics | https://freesound.org/people/EchoCinematics/sounds/131599/ |
| 262509 | Gym Lights Powering Up | OBXJohn | https://freesound.org/people/OBXJohn/sounds/262509/ |
| 653294 | Big Structure Collision Heard from Inside | Osvoldon | https://freesound.org/people/Osvoldon/sounds/653294/ |
| 406493 | hit - metallic - deep hollow thunk.wav | Anthousai | https://freesound.org/people/Anthousai/sounds/406493/ |
| 392008 | HEAVY BAG DROP DIRT.wav | burbujafilms | https://freesound.org/people/burbujafilms/sounds/392008/ |
| 384701 | Relay and loud click | bassmosphere | https://freesound.org/people/bassmosphere/sounds/384701/ |
| 131302 | release_air_pffft.wav | reg7783 | https://freesound.org/people/reg7783/sounds/131302/ |
| 504865 | air_brakes_loud_fade_out.wav | rabbydaw | https://freesound.org/people/rabbydaw/sounds/504865/ |

819581 is a sound designer's wind (its page says no more about how it was made); it is one layer under a plain
recording of wind over a microphone (20108).

849949's page says its audio is taken from a NASA video of the Artemis II launch, which is US government public
domain; it is CC0 on Freesound as well.
