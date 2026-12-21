"""Run private Rust regression tests against a temporary copy of the desktop crate."""

import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def fixtures(path):
    shutil.copytree(HERE / "fixtures", path)
    # Exercise the expanded size check without allocating a 512 MiB workbook.
    with zipfile.ZipFile(path / "expanded.xlsx", "w", zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
        with archive.open("zero", "w") as stream:
            block = bytes(1024**2)
            for _ in range(512):
                stream.write(block)
            stream.write(b"x")


def adapters(src):
    # Compile the actual commands against MockRuntime without opening a desktop window.
    for file, start, end, arg in [
        ("settings_file.rs", "pub async fn settings_profile(", "\n#[test]", "tauri::AppHandle"),
        ("window_controls.rs", "pub fn timer_view(", "\n#[tauri::command]", "WebviewWindow"),
    ]:
        source = (src / file).read_text()
        first = source.index(start)
        command = source[first:source.index(end, first)]
        mock = command.replace(arg + ",", arg + "<tauri::test::MockRuntime>,", 1)
        if mock == command:
            raise ValueError(f"Cannot locate the Tauri argument in {file}")
        (src / ("mock_" + file)).write_text(mock)

    # Test the final file checks independently of the native print dialog.
    source = (src / "notes/pdf.rs").read_text()
    end = source.rindex("spawn_blocking(move || -> Result<Value> {")
    body = source[source.index("{", end) + 1:source.index("\n    })", end)]
    (src / "finalize.rs").write_text(
        'fn finalize(dir: tempfile::TempDir, dest: PathBuf, '
        'original: Option<(u64,u64,u64,SystemTime)>) -> Result<Value> {\n'
        'let file = dir.path().join("document.pdf");\n' + body + '\n}\n'
    )


def run(work):
    crate = work / "src-tauri"
    for directory in ("database", "ops", "src"):
        (work / directory).symlink_to(ROOT / directory, target_is_directory=True)
    shutil.copytree(
        ROOT / "src-tauri", crate,
        ignore=shutil.ignore_patterns("node_modules", "target", "web", "gen"),
    )
    modules = Path("notes-ui/node_modules")
    (crate / modules).symlink_to(ROOT / "src-tauri" / modules, target_is_directory=True)
    fixtures(crate / "fixtures")
    src = crate / "src"
    adapters(src)
    # A regression in a path guard must never launch an external application.
    notes = src / "notes/mod.rs"
    notes.write_text(notes.read_text().replace("std::process::Command::new(", "test_command(") +
                     '\nfn test_command(_: &str) -> std::process::Command { '
                     'std::process::Command::new("/usr/bin/true") }\n')
    for test in (HERE / "rust").rglob("*.rs"):
        module = src / test.relative_to(HERE / "rust")
        if not module.is_file():
            raise FileNotFoundError(module)
        with module.open("a") as out:
            out.write('\n#[cfg(test)] mod deep_qa {\n' + test.read_text() + '\n}\n')

    env = os.environ.copy()
    env.setdefault("CARGO_PROFILE_TEST_DEBUG", "0")
    subprocess.run(
        ["cargo", "test", "--locked", "--manifest-path", str(crate / "Cargo.toml"),
         "--", "deep_qa::", "--test-threads=2"],
        cwd=ROOT, env=env, check=True,
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dot-dash-") as tmp:
        run(Path(tmp))
