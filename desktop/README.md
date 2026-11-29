Windows Preview 0.1.1 fixes the shutdown error. Run this installer over your existing installation; installed drum support is kept. New installations and repair open the bundled setup wizards interactively. Close Riffbound before updating.

# Riffbound Windows preview 0.1.0

Windows 10/11 x64 desktop wrapper for the hosted Riffbound game, with RB4InstrumentMapper controlled inside Controllers / drums. Internet is required for the game. This is a first test build: Windows installation, physical adapter pairing, and physical pad inputs have not been verified on hardware.

## Setup and use

1. Run the Riffbound Windows installer. It installs the mapper (including GameInput) and ViGEmBus. Approve Windows administrator prompts; restart if requested. Shared components appear separately in Installed apps and are retained when Riffbound is uninstalled.
2. Connect an Xbox Wireless Adapter for Windows and pair the PDP Rock Band 4 kit. An Xbox 360 receiver is incompatible. If ordinary pairing fails, use Windows Add device > Everything else, as documented by RB4InstrumentMapper.
3. Open Riffbound > Controllers / drums > Start drum support if it is not already running. Installed drum support starts automatically with Riffbound. The mapper runs with no separate application window. It stops when Riffbound closes.
4. Hit a pad. Select the new virtual Xbox controller in Device to configure, then choose Apply Rock Band 4 preset to selected device. The preset maps Red, Yellow, Blue, Green, and Kick. Existing custom bindings take precedence; use Restore built-in layout if needed. Test each pad before a song.
5. If setup is incomplete, use Install / repair drum support. Details shows mapper startup errors. A running mapper alone does not establish that a drum kit is paired or sending hits.

The wrapper has its own browser profile: browser-saved songs are not automatically shared with Edge. Export/import .riffpack backups to move your songs. This app does not add support to Xbox Edge.

## Build

Use Node 22+ and npm ci in this directory, then npm test and npm run dist on Windows. Restore the pinned upstream installers in vendor using the URLs and SHA-256 hashes in vendor/manifest.json. Windows code signing requires a publisher certificate; this preview installer is unsigned. Do not bypass Windows driver signature enforcement.

## Integration boundaries

Main Riffbound origin only; sandboxed renderer, context isolation, no Node API exposed. Four fixed native commands (status/start/stop/setup). Driver repair prompts in native UI, then elevates only bundled hash-verified installers. External navigation and popup windows are blocked. RB4InstrumentMapper stays an upstream-installed dependency, controlled by Riffbound, rather than a source fork. Version 5.3.0 CLI and ViGEmBus 1.22.0 are pinned. Upstream licenses are included. The installer does not bundle an Xbox Wireless Adapter driver; Windows must recognize that adapter normally. ViGEmBus is an archived third-party driver; the installer does not change Windows security settings to force it to load.
