import subprocess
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

    def test_dead_adb_still_checks_host(self):
        events = []
        with patch.object(runner.sp, "run", side_effect=subprocess.TimeoutExpired("adb", 5)):
            runner.snapshot(events.append)
        self.assertIn("adb timeout", events)
        self.assertIn("api unavailable", events)
        self.assertIn("mailpit unavailable", events)


if __name__ == "__main__":
    unittest.main()
