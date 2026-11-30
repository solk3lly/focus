# Undertone

Undertone is a focused web app for background audio during study, work, or reading. A single player displays curated audio categories, independent audio playback with perceptual volume control, and a session clock with Countdown and Stopwatch. The default countdown slots are `15`, `25`, `45`, and `60` minutes; custom durations are whole minutes from 1 to 720.

Open **Preferences** to change the theme or appearance, switch to an audio-only deck, edit the countdown slots and end action, or save up to three reusable session routines. The optional session intention is kept for the current browser tab. Open **Shortcuts** to see the keyboard commands or turn off single-key shortcuts.

## Running locally

```sh
node undertone/server.mjs
```

Open [http://127.0.0.1:4330/](http://127.0.0.1:4330/). Set `PORT`, `HOST`, or `UNDERTONE_AUDIO_ROOT` if you want a different address or local media root. Node.js 22+ is sufficient with zero external runtime dependencies or third-party network requests (fonts are self-hosted in `undertone/public/fonts/`).

## Adding audio

Undertone supports two local audio sources via `undertone/server.mjs` (both streamed with HTTP `Range`, `ETag`, and `If-Range` support):

1. **Categorized catalog (`undertone/audio/catalog.json`):** Maps curated audio categories (`Late Night`, `Study Beats`, `Light Acoustic`, `Piano & Nature`, `Deep Calm`) directly to existing local audio files on disk via `audioRoot` (or `UNDERTONE_AUDIO_ROOT`) and an explicit server allowlist — zero file duplication, with per-track `loudnessLufs` / `truePeakDb` metadata normalized non-destructively in Web Audio to `-18 LUFS`.
2. **Drop-in folder (`undertone/audio/`):** When no `catalog.json` is present, drop `.mp3`, `.m4a`, `.ogg`, `.opus`, `.wav`, `.flac`, `.aac`, or `.webm` files into `undertone/audio/` and refresh.

If you deploy to a static host without the Node server, expose `undertone/audio/` at `/audio/` beside the served contents of `undertone/public/` (so `/audio/manifest.json` and each `/audio/<filename>` are reachable) and list the track filenames in `undertone/audio/manifest.json`. Serving `undertone/public/` alone will not expose its sibling `undertone/audio/` directory.

## Running tests

```sh
node --test undertone/tests/*.test.mjs
```
