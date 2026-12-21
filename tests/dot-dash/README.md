# Dot & Dash regression tests

Run these commands at the repository root on Linux with the desktop build dependencies, Node 22 and Python 3. Install the dependencies in `src-tauri/notes-ui` first, including development and optional packages for JSDOM, esbuild and PDF rendering.

```sh
node --test tests/notes-*.test.mjs tests/dot-dash-*.test.mjs
python3 tests/dot-dash/run.py
```

The Node tests exercise settings, account switching, title extraction, restore, navigation, large inputs, viewer data and rendered markup. Seeded tests report the failing seed. The WebKit print test also needs a display backend and a compiled `tests/notes-print.c` named `print` in `NOTES_PRINT_PROBE`. The other tests can run headlessly without that variable.

The Python launcher runs 33 additional Rust cases. It copies the desktop crate into a temporary directory, attaches the modules under `rust/` to their private counterparts, and runs Cargo with the `deep_qa::` filter. It never edits the checkout. Set `CARGO_TARGET_DIR` to an absolute cache directory outside the temporary tree to reuse compiled dependencies. The tests use local fixtures and do not need an account, database or login keyring.

Two command tests use the Tauri mock runtime. The PDF finalization test uses the closure from the desktop implementation. The launcher locates those functions by source markers. If the command signatures or the print flow change, update `adapters()` in `run.py`. The copy stubs desktop process launches. The canonical external path, PDF setup and response-header checks include source assertions because they also cover branches that ordinary file operations cannot reliably reach.

The three small workbooks in `fixtures/` contain synthetic data. They exercise a mixed-type spreadsheet, empty and sparse sheets, a wide sheet, an oversized string, and older XLS and ODS readers. The launcher generates the expanded-size ZIP fixture in temporary storage, writing a single 1 MiB buffer repeatedly. A separate stream test uses a sparse file, so the test filesystem must support sparse files, FIFOs and symbolic links.
