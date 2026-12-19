# Third-Party Licenses and Attributions

**语键 VoiceKey** incorporates open-source vocal synthesis components, pronunciation dictionaries, and fonts under their respective licenses:

1. **CHIMERA Vocal Tract Synthesis Engine & Renderer**
   - Upstream: https://github.com/jamesondh/chimera-vocal-synth
   - License: MIT License (`credits/CHIMERA-LICENSE.txt`)
   - Copyright (c) 2026 Jameson Hodge

2. **Mandarin Pinyin Lexicon (`public/data/mandarin.txt.gz`)**
   - License & notice: `public/data/MANDARIN-PINYIN-LICENSE.txt`

3. **CMU Pronouncing Dictionary (`public/data/cmudict.txt.gz`)**
   - License & notice: `public/data/CMUDICT-LICENSE.txt`

4. **Fonts (`public/fonts/`)**
   - **Archivo** (`archivo-latin.woff2`, `archivo-latin-ext.woff2`): SIL Open Font License 1.1 (`public/fonts/OFL.txt`)
   - **AVHershey Simplex** (`AVHersheySimplexLight.otf`, `AVHersheySimplexMedium.otf`): License in `public/fonts/AVHERSHEY-LICENSE.txt`

5. **Three.js**
   - Upstream: https://threejs.org/
   - License: MIT License (`dist/credits/THREE-LICENSE.txt` in the built site and offline package)

6. **WanaKana**
   - Upstream: https://github.com/WaniKani/WanaKana
   - MIT License, Copyright (c) 2013 WaniKani Community Github. Full notice in `dist/credits/WANAKANA-LICENSE.txt`.

7. **to-jyutping 3.1.1**
   - [CanCLID/to-jyutping](https://github.com/CanCLID/to-jyutping) provides offline Cantonese romanization and IPA conversion.
   - BSD-2-Clause, Copyright (c) 2024 Cantonese Computational Linguistics Infrastructure Development Workgroup. Full notice in `dist/credits/TO-JYUTPING-LICENSE.txt`.

VoiceKey reuses CHIMERA's bundled language front ends, its English and Japanese practice scores, and the traditional Korean melody and note alignment from [CHIMERA PR #243](https://github.com/jamesondh/chimera-vocal-synth/pull/243). The source snapshot for the shared engine is the local CHIMERA `unified-local` branch at `7ff38b2` (including upstream `bd269c5`). No sibling checkout is required to build VoiceKey.

The interactive creature cross-sections, pressure lanes and phosphor display adapt [CHIMERA's CreatureView, CreatureTubes, creatureLive and usePhosphor](https://github.com/jamesondh/chimera-vocal-synth/tree/bd269c5d13e9dd04c099eec5fff769ccc5f52c43/src/ui). Pitch-range transposition, the held-key return, bass articulation and worklet sequencing follow its `store.ts` and `BeatboxPanel.tsx`. These parts use the CHIMERA license above. Labels, direct pitch/pressure gestures and the shared VoiceKey performance controls are integrated locally.
