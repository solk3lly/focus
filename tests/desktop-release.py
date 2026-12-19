from pathlib import Path
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch

release = runpy.run_path(str(Path(__file__).parents[1] / "scripts/github-release.py"))
version = release["version"]
check = release["check_assets"]


class DesktopRelease(unittest.TestCase):
    def test_plan_uses_only_desktop_and_does_not_republish(self):
        main = release["main"]
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "plan"
            with patch.dict(os.environ, GITHUB_REPOSITORY="solk3lly/focus",
                            GITHUB_REF="refs/heads/desktop", GITHUB_OUTPUT=str(output)), \
                    patch.object(Path, "read_text", return_value='[package]\nversion = "0.1.2"'):
                for previous, expected in [((0, 1, 1), "true"), ((0, 1, 2), "false")]:
                    with patch.dict(main.__globals__, latest=lambda: previous):
                        main("plan")
                        with output.open() as log:
                            self.assertEqual(log.read().splitlines()[-1], "new=" + expected)
                with patch.dict(main.__globals__, latest=lambda: (0, 1, 3)):
                    with self.assertRaisesRegex(ValueError, "downgrade"):
                        main("plan")
                with patch.dict(os.environ, GITHUB_REF="refs/heads/main"):
                    with self.assertRaisesRegex(ValueError, "channel"):
                        main("plan")

    def test_stable_versions_only(self):
        self.assertGreater(version("1.10.0"), version("1.9.99"))
        for value in ("1.2", "01.0.0", "v1.0.0", "1.2.3-rc.1", "1.0.0\n"):
            with self.assertRaises(ValueError):
                version(value)

    def test_partial_draft_can_resume_but_cannot_publish(self):
        expected = dict.fromkeys(release["ASSETS"], "sha256:abcd")
        assets = [{"name": name, "state": "uploaded", "digest": digest}
                  for name, digest in expected.items()]
        self.assertEqual(check({"assets": assets}, expected), set(expected))
        partial = {"assets": assets[:1]}
        self.assertEqual(check(partial, expected, partial=True), {assets[0]["name"]})
        with self.assertRaises(ValueError):
            check(partial, expected)
        for override in ({"digest": "wrong"}, {"state": "starter"}, {"name": "extra"}):
            with self.assertRaises(ValueError):
                check({"assets": [assets[0] | override]}, expected, partial=True)
        with self.assertRaises(ValueError):
            check({"assets": assets + assets}, expected)


    def test_release_body_uses_changelog_when_available(self):
        body_fn = release["release_body"]
        with tempfile.TemporaryDirectory() as temp:
            changelog = Path(temp) / "CHANGELOG.md"
            changelog.write_text(
                "## Focus Desktop\n\n"
                "### v0.1.6 — 2026-12-20 00:00:00 UTC\n\n"
                "**Headline.**\n\n#### Fixed\n- Item one.\n\n"
                "### v0.1.5 — 2026-12-19 17:06:58 UTC\n\nOlder notes.\n"
            )
            body = body_fn("0.1.6", "Updater compat note.", "deadbeef", changelog)
            self.assertIn("**Headline.**", body)
            self.assertIn("Item one.", body)
            self.assertNotIn("Older notes.", body)
            self.assertIn("Updater compat note.", body)
            self.assertIn("deadbeef", body)
            fallback = body_fn("0.1.7", "Updater compat note.", "deadbeef", changelog)
            self.assertTrue(fallback.startswith("Updater compat note."))
            self.assertIn("deadbeef", fallback)


if __name__ == "__main__":
    unittest.main()
