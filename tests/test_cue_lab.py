"""The distributable Cue Lab is deterministic and carries its own notices."""
import html
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

from tools.build_cue_lab import build, ROOT


class CueLabTest(unittest.TestCase):
    def test_offline_html(self):
        page = build()
        self.assertIn("zestlab.cue-lab/1", page)
        self.assertIn("class Conductor", page)
        self.assertIn("function silentPlayer", page)
        self.assertIn("function clipPlan", page)
        self.assertIn("function indexCues", page)
        self.assertIn("function cueLocator", page)
        self.assertIn("default-src 'none'", page)
        self.assertIn(html.escape((ROOT / "LICENSE").read_text(encoding="utf-8"), quote=False), page)
        self.assertEqual(page.count("<script>"), 1)
        self.assertEqual(page.count("</script>"), 1)
        self.assertNotRegex(page, r'(?i)<(?:link|script|iframe|img)[^>]*\s(?:src|href)\s*=')
        script = re.search(r"<script>(.+?)</script>", page, re.S).group(1)
        self.assertNotRegex(script, r"(?m)^\s*(import|export)\s")
        self.assertNotIn("/* TIDE */", page)

    def test_cli_preserves_existing_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            dst = Path(tmp) / "rehearsal.html"
            cmd = [sys.executable, str(ROOT / "tools" / "build_cue_lab.py"), "--output", str(dst)]
            subprocess.run(cmd, check=True, cwd=tmp, capture_output=True)
            self.assertEqual(dst.read_text(encoding="utf-8"), build())
            dst.write_bytes(b"existing")
            self.assertNotEqual(subprocess.run(cmd, cwd=tmp, capture_output=True).returncode, 0)
            self.assertEqual(dst.read_bytes(), b"existing")
            other = Path(tmp) / "unused.txt"
            self.assertNotEqual(subprocess.run(cmd[:-1] + [str(other)], cwd=tmp, capture_output=True).returncode, 0)
            self.assertFalse(other.exists())
