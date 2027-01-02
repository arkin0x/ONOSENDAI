# APSIS's sounds (THE ROUND)

| File | What | Made from |
| --- | --- | --- |
| swell-loop.mp3 | the swell (the cushion, always on; no engine note): the hall of a copper mine's main ventilation system at full power as the body, a large industrial fan's blades, a hydroelectric turbine. A 6 s loop, written twice over (12 s; the app loops the 6 s from 3 s, so the encoder's start is never in the loop). The app turns it up and down in beats that quicken with speed until they run together (src/lib/ships/apsis/apsisVoice.ts) | Freesound 440123, 453476 and 512496, all CC0 |
| swell-rough-loop.mp3 | the rough swell (a squeezed cushion): the upper air of a large ventilation outlet and of the turbine, everything above about 260 Hz. 6 s, written twice | Freesound 723701 and 512496, both CC0 |
| thrust-loop.mp3 | the thrust: the ventilation hall again, a dam's spillway, the ventilation outlet's low end. 6 s, written twice. The app low-passes it and opens it with ACCEL | Freesound 440123, 399511 and 723701, all CC0 |
| rush-loop.mp3 | the rush: strong wind howling in the Atacama desert, two parts of one recording. 6 s, written twice | Freesound 146914, CC0 |
| brake-woosh-loop.mp3 | an airbrake out in the air (the woosh, turbine air): an air vent, low-passed at about 3000 Hz, and the middle of a large ventilation outlet. 6 s, written twice; the app plays it once for each panel, each in its own ear, low-passed, its pitch, its low-pass and its level following how far the panel is out (src/lib/ships/undertow/undertowVoice.ts brakeWoosh, with APSIS's own numbers) | Freesound 85716 and 723701, both CC0 |
| lip-scrape-loop.mp3 | the hull grinding on a wall's lip: a steel shed door scraped, the pauses between strokes taken out. A 4 s loop, written twice (8 s; looped from 2 s) | Freesound 337829, CC0 |
| start.mp3 | getting in: a big fan starting as the surge the swell rises out of, a helicopter's turbine spooling up (nine seconds of it played in three, its pitch kept), a burst of compressed air at the head | Freesound 181172, 81454 and 753113, all CC0 |
| land.mp3 | a landing: a heavy hit on metal recorded through the ground, and a booming collision, low-passed | Freesound 583306 and 812593, both CC0 |
| jump.mp3 | a jump (the rings kicking): a second hit from the same ground recording, pitched up a little, and a short burst of compressed air | Freesound 583306 and 753138, both CC0 |
| brake-chunk.mp3 | an airbrake opening (the chunk): a mechanical clank, most of an octave down and low-passed, as the latch; then a car's boot shut and a boot opening on its strut as the panel seats; all of it low-passed at 2800 Hz | Freesound 94120, 136535 and 629316, all CC0 |

Nothing here is synthesised and nothing is from Mixkit: every file is made only of Creative Commons 0 recordings, so
none of them needs an exclusion from the code license. All made on 2027-01-01 from the original files (Freesound,
through its API; never the preview files), 48 kHz mono, MP3 at 96 kbit/s. What was done to them: each was cut to its
steady part (or its one hit), filtered (a high-pass, a low-pass where the table says), leveled, and mixed; each
loop's ends were crossfaded into each other, and the layers of a loop were turned round against each other so their
joins do not fall together; nothing else.

## Creative Commons 0 recordings (Freesound)

| ID | Title | Author | URL |
| --- | --- | --- | --- |
| 440123 | MiningVentilator_ST.wav | blaukreuz | https://freesound.org/people/blaukreuz/sounds/440123/ |
| 453476 | motor industrial turbine large fan blades spin sorta.flac | kyles | https://freesound.org/people/kyles/sounds/453476/ |
| 512496 | hydroelectric turbine.wav | ProdMultimediasHQI | https://freesound.org/people/ProdMultimediasHQI/sounds/512496/ |
| 723701 | Ventilation Ouput, Large, Rich | HECKFRICKER | https://freesound.org/people/HECKFRICKER/sounds/723701/ |
| 399511 | 2017-08-12 MS-Stereo: Dam Spillway | chromakei | https://freesound.org/people/chromakei/sounds/399511/ |
| 146914 | Strong wind blowing and howling in the middle of the desert of Atacama, in the "moon valley" (Chile) | felix.blume | https://freesound.org/people/felix.blume/sounds/146914/ |
| 337829 | long-metal-scrape-03.wav | newagesoup | https://freesound.org/people/newagesoup/sounds/337829/ |
| 181172 | Starting the fan.mp3 | graveyard love | https://freesound.org/people/graveyard%20love/sounds/181172/ |
| 81454 | eurocopter b2.wav | joly1 | https://freesound.org/people/joly1/sounds/81454/ |
| 753113 | Compressed Air-Burst Group-9 | wavecal22 | https://freesound.org/people/wavecal22/sounds/753113/ |
| 583306 | FX SaSc Low Heavy Metal Impacts 02 Hits Metallic Geofon.wav | Profispiesser | https://freesound.org/people/Profispiesser/sounds/583306/ |
| 812593 | Collision | qubodup | https://freesound.org/people/qubodup/sounds/812593/ |
| 753138 | Compressed Air-Short-9 | wavecal22 | https://freesound.org/people/wavecal22/sounds/753138/ |
| 85716 | air_vent.aif | tmkappelt | https://freesound.org/people/tmkappelt/sounds/85716/ |
| 94120 | Mechanical1.wav | BMacZero | https://freesound.org/people/BMacZero/sounds/94120/ |
| 136535 | CarBootClose.wav | jmdh | https://freesound.org/people/jmdh/sounds/136535/ |
| 629316 | car boot open.wav | greatsoundstube | https://freesound.org/people/greatsoundstube/sounds/629316/ |

337829's page says it was cut from another Freesound recording, 264889 (SFX Metal Shed Door - Hits, Clangs, Rattle,
by EpicWizard, https://freesound.org/people/EpicWizard/sounds/264889/), which is CC0 as well.

812593's page says its author made it by layering his own recording of a clang.

753113 and 753138 are from a pack of compressed air sounds; their pages say no more about how they were made. Each is
one short layer beside plain recordings.

181172 is an MP3 on Freesound (its original file); every other source is WAV, AIFF or FLAC.

The airbrake's two files (brake-woosh-loop.mp3 and brake-chunk.mp3) were made on 2027-01-02, in place of the ones before them (brake-buffet-loop.mp3 and brake-open.mp3), the same way and from original files. Where the table says a recording is a third or an octave down, it is played that much slower; the chunk is leveled under a soft ceiling, which rounds off the very top of its hit. The woosh is low-passed in the file (nothing of it is left above about 3 kHz), and again by the app as it plays.
