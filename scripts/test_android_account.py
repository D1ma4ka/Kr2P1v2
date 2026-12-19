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
                     patch.object(runner.sp, "run", return_value=subprocess.CompletedProcess(
                         [], 0, "ApplicationExitInfo #0: pid=321 reason=4 (CRASH) status=0 description=secret")), \
                     patch.object(runner.sp, "Popen", side_effect=[log, proc]):
                    self.assertEqual(runner.run("probe", "Test#sample", 90), not crash)
                report = (Path(work) / "account-probe.txt").read_text()
                self.assertIn("pid=321 phase=before_select", report)
                self.assertIn("cancelled: false", report)
                self.assertEqual("exit history pid=321 reason=4 status=0" in report, crash)
                self.assertNotIn("secret", report)

    def test_server_log_uses_relative_time_and_fixed_routes_only(self):
        events = []
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "api.log"
            path.write_text(
                'invalid\n{"time":90,"route":"/v1/me/profile","statusCode":200,"method":"GET"}\n'
                '{"time":101,"route":"/v1/secret","statusCode":200,"method":"GET"}\n'
                '{"time":104,"route":"/v1/organizations/:kind/:id/subscription",'
                '"method":"PUT","statusCode":503,"token":"secret"}\n')
            runner.requests_since(path, 100, events.append)
        self.assertEqual(events, ["server +4ms PUT subscription HTTP 503"])

    def test_neighbor_requires_all_four_shares_then_account(self):
        account = runner.ACCOUNT.split("#")[1]
        shares = sorted(runner.SHARE_METHODS)
        for methods, expected in [(shares + [account], True), ([account] + shares, False),
                                  (shares[:-1] + [account], False)]:
            with self.subTest(methods=methods), tempfile.TemporaryDirectory() as work:
                log = MagicMock(stdout=io.StringIO(""))
                statuses = "".join(
                    f"INSTRUMENTATION_STATUS: test={method}\nINSTRUMENTATION_STATUS_CODE: {code}\n"
                    for method in methods for code in (1, 0))
                proc = MagicMock(returncode=0, stdout=io.StringIO(statuses + f"OK ({len(methods)} tests)\n"))
                with patch.object(runner, "Path", return_value=Path(work)), \
                     patch.object(runner.sp, "Popen", side_effect=[log, proc]):
                    self.assertEqual(runner.run("pair", runner.NEIGHBOR, 240), expected)

    def test_auth_budget_does_not_count_prior_logins_or_profile_reads(self):
        events = []
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "api.log"
            path.write_text(
                '{"time":1,"route":"/v1/auth/login","statusCode":200,"method":"POST"}\n'
                '{"time":2,"route":"/v1/me/profile","statusCode":200,"method":"PATCH"}\n'
                '{"time":3,"route":"/v1/auth/reset-password-code","statusCode":204,"method":"POST"}\n'
                '{"time":4,"route":"/v1/auth/login","statusCode":429,"method":"POST"}\n')
            runner.requests_since(path, 2, events.append)
        self.assertIn("server +2ms POST login HTTP 429", events)
        self.assertEqual(events[-1], "server auth requests=2 statuses={204: 1, 429: 1}")

    def test_only_exit_of_observed_process_is_retained(self):
        history = ("ApplicationExitInfo #0: pid=41 reason=10 status=0 description=secret\n"
                   "ApplicationExitInfo #1: pid=410 reason=4 status=1 description=secret")
        with patch.object(runner.sp, "run", return_value=subprocess.CompletedProcess([], 0, history)):
            for pid, expected in [("410", "pid=410 reason=4 status=1"), ("4", "no matching PID"),
                                  (None, "no matching PID")]:
                events = []
                runner.exit_reasons(events.append, pid)
                self.assertEqual(events, ["exit history " + expected])

    def test_stalled_worker_and_compose_stack_are_sanitized(self):
        with tempfile.TemporaryDirectory() as work:
            log = MagicMock(stdout=io.StringIO(
                "I/KPAccount( 21): stage=query_country ms=1000\n"
                "I/KPAccount( 21): sample=query_country delay=15 thread=runner at=java.lang.Thread.sleep:11\n"
                "I/KPAccount( 21): sample=query_country delay=15 thread=main at=android.os.Looper.loop:12 secret\n"))
            proc = MagicMock(returncode=1, stdout=io.StringIO(
                "INSTRUMENTATION_STATUS: stack=java.lang.IllegalArgumentException: "
                "performMeasureAndLayout called during measure layout\n"
                " at androidx.compose.ui.node.MeasureAndLayoutDelegate.measureAndLayout(MeasureAndLayoutDelegate.kt:781)\n"
                " at example.secret.Other(Other.kt:1)\nINSTRUMENTATION_RESULT: shortMsg=Process crashed.\n"))
            with patch.object(runner, "Path", return_value=Path(work)), \
                 patch.object(runner.sp, "Popen", side_effect=[log, proc]), \
                 patch.object(runner.sp, "run", return_value=subprocess.CompletedProcess([], 0, "")):
                self.assertFalse(runner.run("probe", "Test#sample", 90))
            report = (Path(work) / "account-probe.txt").read_text()
            self.assertIn("pid=21 sample=query_country delay=15 thread=runner at=java.lang.Thread.sleep:11", report)
            self.assertIn("Compose measure during layout", report)
            self.assertIn("MeasureAndLayoutDelegate.measureAndLayout:781", report)
            self.assertNotIn("secret", report)

    def test_deadline_keeps_last_activity_and_does_not_accept_incomplete_suite(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            (folder / "android-api.log").write_text(
                '{"time":1012,"route":"/v1/me/profile/locations/countries",'
                '"method":"GET","statusCode":200,"query":"secret"}\n')
            log = MagicMock(stdout=io.StringIO(
                "I/KPAccount( 21): stage=query_country ms=1000\n"
                "I/KPAccount( 21): sample=query_country delay=15 thread=main at=android.os.Looper.loop:12\n"
                "I/KPAccount( 21): sample=query_country delay=30 thread=runner at=java.lang.Thread.sleep:11\n"))
            proc = MagicMock(returncode=-9, stdout=io.StringIO(
                "INSTRUMENTATION_STATUS: test=androidAccountFlowAndCacheIsolation\n"
                "INSTRUMENTATION_STATUS_CODE: 1\n"))
            proc.wait.side_effect = [subprocess.TimeoutExpired("adb", 60), subprocess.TimeoutExpired("adb", 30), -9]
            with patch.object(runner, "Path", return_value=folder), \
                 patch.object(runner.time, "time_ns", return_value=1_000_000_000), \
                 patch.object(runner.sp, "Popen", side_effect=[log, proc]), \
                 patch.object(runner.sp, "run", return_value=subprocess.CompletedProcess([], 0, "")), \
                 patch.object(runner, "snapshot") as snapshot:
                self.assertFalse(runner.run("deadline", runner.SUITE, 90))
            snapshot.assert_called_once()
            proc.kill.assert_called_once()
            report = (folder / "account-deadline.txt").read_text()
            for item in ("pre-deadline probe", "TIMEOUT before job limit", "stage=query_country",
                         "thread=main", "thread=runner", "server +12ms GET countries HTTP 200"):
                self.assertIn(item, report)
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
