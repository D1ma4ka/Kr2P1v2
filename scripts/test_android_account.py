import io
import subprocess
import tempfile
from pathlib import Path
from unittest.mock import MagicMock
import unittest
from unittest.mock import patch

import check_android_account as runner


class SnapshotTest(unittest.TestCase):
    def test_only_target_thread_states_and_health(self):
        def probe(args, **kwargs):
            output = {
                "get-state": "device",
                "PID,TID,S,NAME": f"11 11 S {runner.PACKAGE}\n11 12 R Instr:secret\n"
                                  "11 13 S secret\n22 22 D secret\n22 23 D Instr:secret",
                "ru.krapiva.app.debug": "11",
                "windows": f"mCurrentFocus secret {runner.PACKAGE}",
                "instrumentation": runner.PACKAGE,
            }.get(args[-1], "204")
            return subprocess.CompletedProcess(args, 0, output)

        events = []
        with patch.object(runner.sp, "run", probe):
            runner.snapshot(events.append)
        for expected in ("adb online True", "main tid=11 state=S", "runner tid=12 state=R",
                         "focus app", "api HTTP 204", "mailpit HTTP 204"):
            self.assertIn(expected, events)
        self.assertNotIn("secret", str(events))
        self.assertNotIn("tid=23", str(events))

    def test_profile_events_are_filtered_and_crash_overrides_ok(self):
        for crash in (False, True):
            with self.subTest(crash=crash), tempfile.TemporaryDirectory() as work:
                log = MagicMock()
                log.stdout = io.StringIO(
                    "I/KP132Profile( 321): phase=before_select task=7 focus=true ime_px=814 frame_ms=123\n"
                    "I/KP132Profile( 321): Native avatar picker returned, cancelled: false\n"
                    "I/KP132Profile( 321): secret\n" +
                    (f"E/AndroidRuntime( 321): Process: {runner.PACKAGE}, PID: 321\n" if crash else ""))
                proc = MagicMock(returncode=0)
                proc.stdout = io.StringIO(
                    "INSTRUMENTATION_STATUS: test=sample\nINSTRUMENTATION_STATUS_CODE: 1\n"
                    "INSTRUMENTATION_STATUS: test=sample\nINSTRUMENTATION_STATUS_CODE: 0\nOK (1 test)\n")
                with patch.object(runner, "Path", return_value=Path(work)), \
                     patch.object(runner.sp, "Popen", side_effect=[log, proc]):
                    self.assertEqual(runner.run("probe", "Test#sample", 90), not crash)
                report = (Path(work) / "account-probe.txt").read_text()
                self.assertIn("pid=321 phase=before_select", report)
                self.assertIn("cancelled: false", report)
                self.assertNotIn("secret", report)

    def test_dead_adb_still_checks_host(self):
        events = []
        with patch.object(runner.sp, "run", side_effect=subprocess.TimeoutExpired("adb", 5)):
            runner.snapshot(events.append)
        self.assertIn("adb timeout", events)
        self.assertIn("api unavailable", events)
        self.assertIn("mailpit unavailable", events)


if __name__ == "__main__":
    unittest.main()
