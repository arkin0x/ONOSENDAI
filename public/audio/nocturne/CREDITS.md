# NOCTURNE's sounds (THE SECTION)

| File | What | Made from |
| --- | --- | --- |
| bass-loop.mp3 | the bass (the cushion, always on): a double bass section holding the low E, built from single takes of one double bass (two on E; three on F sharp, brought down a tone), with the octave above from two more takes and a cello section. A 6 s loop, written twice over (12 s; the app loops the 6 s from 3 s, so the encoder's start is never in the loop). The app raises it a fifth from rest to top speed (src/lib/ships/nocturne/nocturneVoice.ts) | Freesound 373120, 373106, 373123, 373149, 373109, 373121, 373147 and 372835, all CC0 |
| fifth-loop.mp3 | the second note, the B a fifth above: the double bass on B flat (two takes, brought up a semitone) and on C (three takes, brought down a semitone), the cello section's low C brought down a semitone, and its B an octave up. 6 s, written twice. The app brings it in at half speed and lowers it to meet the bass at the top speed | Freesound 373114, 373141, 373118, 373145, 373132, 372831 and 372829, all CC0 |
| tremolo-loop.mp3 | the tremolo (ACCEL, and a squeezed cushion): the double bass and the cello section with the bows shaking, everything above about 150 Hz, brought onto E (the bass's two takes are on B flat: one brought down to the low E, one up to the E above; the cellos' G brought down to E, and their E). 6 s, written twice | Freesound 373156, 373164, 372864, 373157 and 372847, all CC0 |
| thrust-loop.mp3 | the thrust: a bass drum roll, two gong rolls, a suspended cymbal roll. 6 s, written twice. The app low-passes it and opens it with ACCEL | Freesound 375283, 375547, 375546 and 375522, all CC0 |
| rush-loop.mp3 | the rush: a strong wind (two parts of one recording), and a double bass's harmonics played tremolo. 6 s, written twice | Freesound 376534 and 846668, both CC0 |
| brake-woosh-loop.mp3 | an airbrake out in the air (the woosh, deep and smooth): smooth muffled rushing air, low-passed at about 2200 Hz, and a strong wind's low end. 6 s, written twice; the app plays it once for each panel, each in its own ear, low-passed, its pitch, its low-pass and its level following how far the panel is out (src/lib/ships/undertow/undertowVoice.ts brakeWoosh, with NOCTURNE's own numbers) | Freesound 454072 and 376534, both CC0 |
| lip-scrape-loop.mp3 | the hull grinding on a wall's lip: a cello scraped, the pauses between strokes taken out. A 4 s loop, written twice (8 s; looped from 2 s) | Freesound 571173, CC0 |
| start.mp3 | getting in: a short bow stroke on the double bass's low E, a soft bass drum under it, a suspended cymbal roll swelling | Freesound 373075, 375275 and 375519, all CC0 |
| land.mp3 | a landing: a bass drum struck hard, the double bass's low E plucked, a gong low-passed | Freesound 375260, 373054 and 373430, all CC0 |
| jump.mp3 | a jump (the cape kicking): a plucked double bass string and a short bow stroke, both brought onto B, and cloth snapping | Freesound 373046, 373069 and 391945, all CC0 |
| brake-chunk.mp3 | an airbrake opening (the chunk): a struck metal pipe, an octave down and low-passed, as the latch; then a heavy car door shut, a truck's door and a soft bass drum stroke as the panel seats; all of it low-passed at 2400 Hz | Freesound 96137, 50698, 538947 and 375275, all CC0 |

Nothing here is synthesised and nothing is from Mixkit: every file is made only of Creative Commons 0 recordings, so
none of them needs an exclusion from the code license. All made on 2027-01-01 from the original files (Freesound,
through its API; never the preview files), 48 kHz mono, MP3 at 96 kbit/s. What was done to them: each was cut to its
steady part (or its one hit), filtered (a high-pass, a low-pass where the table says), brought onto its note where the table says (by playing it faster or slower), leveled, and mixed; each
loop's ends were crossfaded into each other, and the layers of a loop were turned round against each other so their
joins do not fall together; nothing else.

## Creative Commons 0 recordings (Freesound)

| ID | Title | Author | URL |
| --- | --- | --- | --- |
| 373120 | Solo Contrabass - non-vibrato sustain - E1 (BKCtbss_SusNV_E0_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373120/ |
| 373106 | Solo Contrabass - non-vibrato sustain - E1 (BKCtbss_SusNV_E0_v1_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373106/ |
| 373123 | Solo Contrabass - non-vibrato sustain - F1 (BKCtbss_SusNV_F#0_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373123/ |
| 373149 | Solo Contrabass - vibrato sustain - F1 (BKCtbss_SusVib_F#0_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373149/ |
| 373109 | Solo Contrabass - non-vibrato sustain - F1 (BKCtbss_SusNV_F#0_v1_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373109/ |
| 373121 | Solo Contrabass - non-vibrato sustain - E2 (BKCtbss_SusNV_E1_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373121/ |
| 373147 | Solo Contrabass - vibrato sustain - E2 (BKCtbss_SusVib_E1_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373147/ |
| 372835 | Cello Section - vibrato sustain - E2 (susvib_E1_v3_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/372835/ |
| 373114 | Solo Contrabass - non-vibrato sustain - A#1 (BKCtbss_SusNV_A#0_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373114/ |
| 373141 | Solo Contrabass - vibrato sustain - A#1 (BKCtbss_SusVib_A#0_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373141/ |
| 373118 | Solo Contrabass - non-vibrato sustain - C2 (BKCtbss_SusNV_C1_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373118/ |
| 373145 | Solo Contrabass - vibrato sustain - C2 (BKCtbss_SusVib_C1_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373145/ |
| 373132 | Solo Contrabass - vibrato sustain - C2 (BKCtbss_SusVib_C1_v1_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373132/ |
| 372831 | Cello Section - vibrato sustain - C2 (susvib_C1_v3_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/372831/ |
| 372829 | Cello Section - vibrato sustain - B2 (susvib_B1_v3_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/372829/ |
| 373156 | Solo Contrabass - tremolo - E1 (BKCtbss_Trem_E0_v1_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373156/ |
| 373164 | Solo Contrabass - tremolo - E1 (BKCtbss_Trem_E0_v2_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373164/ |
| 372864 | Cello Section - tremolo - F#2 (trem_G1_v2_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/372864/ |
| 373157 | Solo Contrabass - tremolo - E2 (BKCtbss_Trem_E1_v1_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373157/ |
| 372847 | Cello Section - tremolo - E2 (trem_E1_v1_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/372847/ |
| 375283 | Bass drum (bdrum_roll_long1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375283/ |
| 375547 | Gong (gong_roll_long_ff.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375547/ |
| 375546 | Gong (gong_roll_long_f.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375546/ |
| 375522 | Cymbals (susp_hit_softmall_roll5_long_p.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375522/ |
| 376534 | Strong Wind Recorded with Soundfield Microphone Manchester 2 | keirofinch | https://freesound.org/people/keirofinch/sounds/376534/ |
| 846668 | Cb harmonics tremolo | NikoletB | https://freesound.org/people/NikoletB/sounds/846668/ |
| 571173 | Concrete Cello_18_Scrapes_low_level.wav | PLukx | https://freesound.org/people/PLukx/sounds/571173/ |
| 373075 | Solo Contrabass - spiccato - E1 (BKCtbss_Spic_E0_v3_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373075/ |
| 375275 | Bass drum (bdrum_p_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375275/ |
| 375519 | Cymbals (susp_hit_softmall_roll2_cresc.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375519/ |
| 375260 | Bass drum (bdrum_fff_1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/375260/ |
| 373054 | Solo Contrabass - pizzicato - E1 (BKCtbss_Pizz_E0_v3_rr2.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373054/ |
| 373430 | Percussion - A#2 (gongHit_f.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373430/ |
| 373046 | Solo Contrabass - pizzicato - E3 (BKCtbss_Pizz_E2_v1_rr2.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373046/ |
| 373069 | Solo Contrabass - spiccato - G2 (BKCtbss_Spic_G#1_v1_rr1.wav) | sgossner | https://freesound.org/people/sgossner/sounds/373069/ |
| 391945 | cloth flap | ssierra1202 | https://freesound.org/people/ssierra1202/sounds/391945/ |
| 454072 | loop smooth muffled rushing air tone skyline traffic distant wind trees forest.flac | kyles | https://freesound.org/people/kyles/sounds/454072/ |
| 96137 | Thud2.wav | BMacZero | https://freesound.org/people/BMacZero/sounds/96137/ |
| 50698 | Car Door Porter Closing Muffled.wav | RutgerMuller | https://freesound.org/people/RutgerMuller/sounds/50698/ |
| 538947 | Truck door closed. | SubwaySandwitch420 | https://freesound.org/people/SubwaySandwitch420/sounds/538947/ |

Every sgossner recording is from the VSCO 2 Community Edition orchestra (Versilian Studios), which its makers gave
to the public domain (CC0). Some titles on Freesound name a different note from the one played; the notes in the
table above are the ones measured from the recordings.

The double bass "section" is one player recorded many times: different takes, bowings with and without vibrato, and
neighboring notes brought onto the same pitch, layered. The cello section is a real section.

The airbrake's two files (brake-woosh-loop.mp3 and brake-chunk.mp3) were made on 2027-01-02, in place of the ones before them (brake-buffet-loop.mp3 and brake-open.mp3), the same way and from original files. Where the table says a recording is a third or an octave down, it is played that much slower; the chunk is leveled under a soft ceiling, which rounds off the very top of its hit. The woosh is low-passed in the file (nothing of it is left above about 3 kHz), and again by the app as it plays.
