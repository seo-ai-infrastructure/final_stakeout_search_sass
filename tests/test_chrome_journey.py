"""Run with python tests/test_chrome_journey.py and the worker's FFmpeg, NumPy and Pillow."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/worker/src"))
import chromeJourney


class RecordingWindowTest(unittest.TestCase):
    def analyze(self, folder, seconds):
        source = folder / "scan.mp4"
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
            f"color=black:size=108x192:rate=5:duration={seconds}",
            "-c:v", "libx264", "-preset", "ultrafast", str(source),
        ], check=True)
        original = source.read_bytes()
        run = chromeJourney.run

        def without_ocr(command, **kwargs):
            # Exercise the real probe, both decode passes and thumbnail generation.
            return b"" if command[0] == "tesseract" else run(command, **kwargs)

        with patch.object(chromeJourney, "run", without_ocr):
            manifest = chromeJourney.analyze(folder, dict(ai=False, keyword="", business=""))
        self.assertEqual(source.read_bytes(), original)
        return manifest

    def test_only_the_index_is_clipped(self):
        for seconds in (4, 180, 180.2, 181.6, 184.2, 210):
            with self.subTest(seconds=seconds), tempfile.TemporaryDirectory() as temp:
                folder = Path(temp)
                index = self.analyze(folder, seconds)
                expected = min(seconds, 180)
                self.assertEqual(index["duration"], expected)
                self.assertEqual(index["times"], list(range(0, expected * 1_000_000, 200_000)))
                self.assertTrue(index["chapters"])
                for mark in index["chapters"]:
                    pts = round(mark["time"] * 1_000_000)
                    self.assertIn(pts, index["times"])
                    self.assertGreater((folder / f"{pts}.webp").stat().st_size, 0)

    def test_source_limits(self):
        for seconds in (0.4, 210.2):
            with self.subTest(seconds=seconds), tempfile.TemporaryDirectory() as temp:
                with self.assertRaisesRegex(ValueError, "unsupported recording"):
                    self.analyze(Path(temp), seconds)


if __name__ == "__main__":
    unittest.main()
