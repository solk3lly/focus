"""Release only newer stable desktop builds, with a resumable draft for this commit."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tomllib

REPO = "solk3lly/focus"
ASSETS = ("focus-linux-x86_64", "focus-linux-x86_64.sig", "latest.json")


def version(value):
    if not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", value):
        raise ValueError("Expected a stable major.minor.patch version")
    return tuple(map(int, value.split(".")))


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True).strip()


def api(route, *args):
    return json.loads(gh("api", f"repos/{REPO}/{route}", *args))


def latest():
    tag = api("releases/latest")["tag_name"]
    if not tag.startswith("v"):
        raise ValueError("Unexpected latest release tag")
    return version(tag[1:])


def check_assets(release, expected, partial=False):
    names = set()
    for asset in release["assets"]:
        name = asset["name"]
        if (name not in expected or name in names or asset["state"] != "uploaded"
                or asset["digest"] != expected[name]):
            raise ValueError("Unexpected or incomplete release asset")
        names.add(name)
    if not partial and names != set(expected):
        raise ValueError("Missing release assets")
    return names


def changelog_notes(number, changelog=Path("CHANGELOG.md")):
    if not changelog.exists():
        return None
    text = changelog.read_text()
    pattern = re.compile(rf"^### v{re.escape(number)}(?:\s|$).*$", re.MULTILINE)
    match = pattern.search(text)
    if not match:
        return None
    start = match.end()
    next_heading = re.search(r"^#{2,3} ", text[start:], re.MULTILINE)
    body = text[start:start + next_heading.start()] if next_heading else text[start:]
    body = body.strip()
    return body or None


def release_body(number, manifest_notes, sha256_hex, changelog=Path("CHANGELOG.md")):
    editorial = changelog_notes(number, changelog)
    footer = (f"Update for existing Focus and Odd Subject Linux x86-64 installations. "
              f"Requires local PostgreSQL.\n\n`{ASSETS[0]}` SHA-256: `{sha256_hex}`")
    if editorial:
        return f"{editorial}\n\n---\n\n{manifest_notes}\n\n{footer}"
    return f"{manifest_notes}\n\n{footer}"


def publish(number, commit):
    tag = "v" + number
    title = f"Focus Desktop {tag} · Linux x86-64"
    files = [Path("verified") / name for name in ASSETS]
    expected = {f.name: "sha256:" + hashlib.sha256(f.read_bytes()).hexdigest() for f in files}
    manifest = json.loads(files[2].read_text())
    target = manifest["platforms"]["linux-x86_64-native"]
    if (manifest["version"] != number or target["signature"] != files[1].read_text().strip()
            or target["url"] != f"https://github.com/{REPO}/releases/download/{tag}/{ASSETS[0]}"):
        raise ValueError("Inconsistent update manifest")
    matches = [r for r in api("releases?per_page=100") if r["tag_name"] == tag]
    if not matches:
        notes = release_body(number, manifest["notes"], expected[ASSETS[0]][7:])
        draft = api("releases", "-X", "POST", "-f", "tag_name=" + tag, "-f",
                    "target_commitish=" + commit, "-f", "name=" + title,
                    "-f", "body=" + notes, "-F", "draft=true")
    else:
        draft, = matches
    if (not draft["draft"] or draft["prerelease"] or draft["target_commitish"] != commit
            or draft["name"] != title or draft["author"]["login"] != "github-actions[bot]"):
        raise ValueError("Refusing to modify another release")
    have = check_assets(draft, expected, partial=True)
    missing = [str(f) for f in files if f.name not in have]
    if missing:
        gh("release", "upload", tag, *missing, "--repo", REPO)
    route = f'releases/{draft["id"]}'
    ready = api(route)
    check_assets(ready, expected)
    if (not ready["draft"] or ready["target_commitish"] != commit or ready["tag_name"] != tag
            or version(number) <= latest() or api("git/ref/heads/desktop")["object"]["sha"] != commit):
        raise ValueError("Release changed or a newer push superseded this build")
    refs = api("git/matching-refs/tags/" + tag)
    if any(r["ref"] == "refs/tags/" + tag and r["object"]["sha"] != commit for r in refs):
        raise ValueError("Tag already points to another commit")
    release = api(route, "-X", "PATCH", "-F", "draft=false", "-f", "make_latest=true")
    print(release["html_url"])
    if api("git/ref/tags/" + tag)["object"]["sha"] != commit:
        raise ValueError("Published tag does not match source")


def main(action):
    if os.environ["GITHUB_REPOSITORY"] != REPO or os.environ["GITHUB_REF"] != "refs/heads/desktop":
        raise ValueError("Wrong release channel")
    number = tomllib.loads(Path("src-tauri/Cargo.toml").read_text())["package"]["version"]
    current = version(number)
    previous = latest()
    if current < previous:
        raise ValueError("Refusing a downgrade")
    if action == "plan":
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            print("version=" + number, file=output)
            print("new=" + str(current > previous).lower(), file=output)
        print(f"Desktop {number}, latest {'.'.join(map(str, previous))}")
    elif action == "publish" and current > previous:
        publish(number, os.environ["GITHUB_SHA"])
    else:
        raise ValueError("Only a newer version can be published")


if __name__ == "__main__":
    main(sys.argv[1])
