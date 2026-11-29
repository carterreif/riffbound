# Riffbound v257 backup

This backup records the working game at version 257 and the corrected drum samples confirmed by the player. Source snapshot: `2c1546126c3d99a648c89b2408ea4d9cb7c6933f` from the hosted Riffbound source repository.

## Contents

- Browser game and source assets: `public/`.
- Chart search, package lookup and lyrics API routes: `app/api/` and `lib/`.
- Windows preview app: `desktop/`; background drum helper: `drum-helper/`.
- Tests, development/build scripts, project configuration and documentation.
- Corrected six-color kit: `backups/drum-kits/My-reusable-drum-kit-corrected.riffkit`.

The kit fixes cuts that had assigned repeated hi-hat strikes and quiet handling noise to other drum colors. Colors are Red Snare, Yellow Hi-hat, Blue Tom, Orange Cymbal, Green Floor tom and Purple Kick. Version 257 rejects automatic splitting when more or fewer than six possible hits are found and keeps manual ranges available. Version 256 makes the enabled reusable kit control Play Track, recording and previews.

## Restore the project

Use Node.js 22.13 or later. Run `npm ci`, then `npm run build`. The framework project serves `public/` assets together with its API routes. See `desktop/README.md` and `drum-helper/README.md` for their separate Windows builds and vendor requirements. Historical `dist/` files from earlier GitHub backups are retained; they are not the current source.

## Restore the drum kit

Download the `.riffkit` file, then open Controllers / Drums → Reusable drum sound kit → Import drum kit backup. Choose the file, preview each color, then choose Replace saved kit & use on every song. Keep Use saved kit on every song checked and try Play Track.

Songs, custom charts, videos, controller settings and other device-local saves are not automatically exported by a source backup. Use their normal Riffpack/video and settings export options when moving devices.

## Verification

The v257 changes passed 110 relevant tests and the production build. A playback integration check compared each corrected sample against the exact PCM emitted by Play Track. Public game assets are restored by the one-time import workflow only after matching their recorded SHA-256 hashes. The manifest `tools/github-backup-v257.json` records source and asset hashes for this snapshot.
