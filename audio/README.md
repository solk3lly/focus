# Focus audio

Start Focus from the repository root with `node server.mjs` and open [Focus](http://127.0.0.1:4327/). Studio and Timer share one audio controller. Brown, Pink, and White noise work without local media. Selecting a source does not start playback unless audio is already playing.

## Curated catalog

The canonical catalog is `audio/catalog.json`. If it is absent, the server can use the retained local `undertone/audio/catalog.json`. A present canonical catalog takes priority even when it is empty, malformed, unreadable, or a dangling symlink. These states keep the server in strict catalog mode. They never enable access to uncatalogued files.

A selected catalog lists categories and tracks. Each track has an ID and a `filePath`. Relative track paths resolve under the catalog's `audioRoot`. A relative `audioRoot` resolves beside that catalog. `FOCUS_AUDIO_ROOT` overrides the catalog root; `UNDERTONE_AUDIO_ROOT` remains the environment fallback. Paths must resolve to supported audio files. Traversal outside a relative root is refused.

The server publishes category and track metadata through `/api/audio` and streams allowlisted tracks through `/audio/*`. It does not publish filesystem paths. Audio streams support HEAD, HTTP Range, ETag, and If-Range. Direct downloads of `catalog.json` and `manifest.json` are denied. The manifest is retained metadata and does not grant access to tracks or replace `/api/audio`.

Optional `loudnessLufs` and `truePeakDb` track fields control Web Audio gain normalization toward -18 LUFS, with a -1.5 dBTP headroom limit. Focus does not re-encode or modify source media.

## Drop-in files

When no selected catalog exists, Focus discovers supported files placed directly in `audio/`. Supported extensions are `.mp3`, `.m4a`, `.ogg`, `.opus`, `.wav`, `.flac`, `.aac`, and `.webm`. Nested directories are not scanned. A symlink cannot expose a file outside this directory.

A retained legacy catalog still selects strict mode while the canonical catalog is absent. Check the selected catalog before expecting drop-in files to appear. Built-in noise remains available in either mode.

## Local migration and Git protection

Both catalog locations and local media remain ignored by Git. Only this guide and the non-private manifest metadata are eligible for tracking inside `audio/`.

Keep the original catalog and media unchanged during migration. Verify that the destination is ignored and untracked. Copy the catalog bytes without replacing an existing destination or rewriting paths. Confirm that both catalog locations resolve the same categories, tracks, and media files before retiring old application source. A relative catalog root needs an explicit mapping if moving it would change its meaning.

An existing identical canonical copy can stay in place. A different destination needs review before any replacement. Keep `undertone/audio/catalog.json` and its media after a verified copy. Only the obsolete tracked application files are retired.

On another computer, transfer local catalogs and media outside Git and configure the audio root for that machine. Do not paste private paths or catalog contents into commits, screenshots, or shared logs.
