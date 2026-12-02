#!/usr/bin/env python3
"""Send one progress-evidence image to the configured local import service."""

import argparse
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

MAX_BYTES = 8 * 1024 * 1024
CODE_RE = re.compile(r"^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])[A-Za-z0-9]{16}$")


def import_settings(parser):
    names = ("STUDY_IMPORT_TOKEN", "STUDY_IMPORT_URL")
    config = Path(os.getenv("STUDY_ENV_FILE", Path(__file__).resolve().parents[3] / ".env"))
    settings = {}
    if config.is_file() and not all(name in os.environ for name in names):
        # Use the same Node parser as the server; never execute shell contents.
        script = """
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
const config = parseEnv(readFileSync(process.argv[1], 'utf8'));
process.stdout.write(JSON.stringify({STUDY_IMPORT_TOKEN: config.STUDY_IMPORT_TOKEN, STUDY_IMPORT_URL: config.STUDY_IMPORT_URL}));
"""
        try:
            result = subprocess.run(["node", "--input-type=module", "-e", script, str(config)],
                                    check=True, capture_output=True, text=True, timeout=5)
            settings = json.loads(result.stdout)
        except (OSError, ValueError, subprocess.SubprocessError):
            parser.error("Konfigurasi impor lokal tidak bisa dibaca. Periksa Node.js dan berkas .env.")
    return {name: os.environ.get(name, settings.get(name)) for name in names}


class LocalRequest(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args):
        return None


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("results", type=Path, help="JSON array of observed results, or - to read stdin")
    parser.add_argument("--code", help="Optional 16-character upload code to reuse on internal retry")
    return parser, parser.parse_args()


def is_local_import_url(parsed):
    local_host = parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
    clean_parts = not any((parsed.username, parsed.query, parsed.fragment))
    return local_host and parsed.path == "/api/import" and clean_parts


def validate_endpoint(parser, token, url, code):
    if not token:
        parser.error("STUDY_IMPORT_TOKEN belum dikonfigurasi.")
    if code is not None and not CODE_RE.match(code):
        parser.error("Format --code harus 16 karakter kombinasi huruf besar, huruf kecil, dan angka.")
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1"}:
        parser.error("Gunakan URL layanan impor lokal.")
    if not is_local_import_url(parsed):
        parser.error("Endpoint URL harus /api/import.")


def load_payload(parser, image_path, results_path, code):
    try:
        with image_path.open("rb") as image:
            raw = image.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            parser.error("Ukuran bukti maksimal 8 MB.")
        items = json.load(sys.stdin) if str(results_path) == "-" else json.loads(results_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        parser.error("Gambar atau JSON hasil tidak bisa dibaca.")
    if not isinstance(items, list) or not items:
        parser.error("JSON hasil harus berupa array non-kosong.")
    body = {"image": base64.b64encode(raw).decode("ascii"), "items": items}
    if code is not None:
        body["code"] = code
    return json.dumps(body).encode("utf-8")


def send_request(url, token, data):
    request = urllib.request.Request(url, data, {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    })
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), LocalRequest())
    try:
        with opener.open(request, timeout=100) as response:
            print(response.read().decode("utf-8"))
            return 0
    except urllib.error.HTTPError as error:
        print(error.read().decode("utf-8", errors="replace"))
    except (OSError, urllib.error.URLError):
        print(json.dumps({"status": "unconfirmed", "error": "Layanan impor lokal belum dapat dihubungi."}))
    return 1


def main():
    parser, args = parse_args()
    settings = import_settings(parser)
    token = settings["STUDY_IMPORT_TOKEN"]
    url = settings["STUDY_IMPORT_URL"] or "http://127.0.0.1:4327/api/import"
    validate_endpoint(parser, token, url, args.code)
    data = load_payload(parser, args.image, args.results, args.code)
    return send_request(url, token, data)


if __name__ == "__main__":
    raise SystemExit(main())
