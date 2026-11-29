# Full-band community imports (v146)

Add a Song can search RhythmVerse's Clone Hero, Phase Shift, and YARG-compatible community listings by title and artist. The fallback requires actual authored Guitar, Bass, Drums and pitched Vocals tracks; catalog labels alone never qualify a package. Audio comes from the same package. Uploaded audio remains subject to the existing alignment checks.

Automatic downloads currently support single-song ZIP and SNG packages on validated first-party RhythmVerse/Encore download URLs. Other hosts, RAR/7z/CON and native YARG packages require manual download and a compatible permitted export. The official YARG setlist is excluded because its permission is exclusive to YARG.

The server endpoints perform bounded, exact-identity catalog searches and revalidate a selected entry before downloading. They do not accept arbitrary download URLs or receive uploaded song audio. The browser checks archive bounds, ZIP CRCs, song metadata and actual MIDI tracks before accepting a package.

The game source now lives in public/. Vinext serves the catalog endpoints; the build emits game assets to dist/client and the Worker to dist/server. Build using the Sites build helper. Regression coverage is in tests/full-band-sources.test.cjs; it includes desktop/mobile flows, malformed packages, incomplete instruments and server download validation.
