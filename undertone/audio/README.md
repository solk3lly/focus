# Undertone Audio Folder

Undertone loads local audio from this directory (`undertone/audio/`) using either a curated catalog or drop-in audio files.

Supported formats:
- `.mp3`
- `.m4a`
- `.ogg`
- `.opus`
- `.wav`
- `.flac`
- `.aac`
- `.webm`

## 1. Curated catalog (`catalog.json`)

When `undertone/audio/catalog.json` is present, `undertone/server.mjs` validates and caches the catalog (`mtime` + `size`), resolves relative `filePath` entries against `audioRoot` (or `UNDERTONE_AUDIO_ROOT`), and serves tracks through a strict allowlist with HTTP `Range`, `ETag`, and `If-Range` support.

Optional per-track `loudnessLufs` and `truePeakDb` fields enable non-destructive Web Audio normalization to `-18 LUFS` (capped at `-1.5 dBTP`) without re-encoding source files.

## 2. Drop-in folder (without `catalog.json`)

- **Local Node server (`node undertone/server.mjs`)**: Automatically discovers every supported audio file placed directly in `undertone/audio/` via `GET /api/audio` and streams it with HTTP `Range` support.
- **Static hosting (without Node)**: List relative filenames inside `manifest.json`, for example:

```json
{
  "tracks": [
    "track-01.mp3",
    "track-02.ogg"
  ]
}
```
