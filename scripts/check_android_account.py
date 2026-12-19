"""Bound the API 35 runner and retain only structured, non-sensitive events."""
from pathlib import Path
import re
import subprocess as sp
import sys
import threading
import time

PACKAGE = "ru.krapiva.app.debug"
RUNNER = PACKAGE + ".test/androidx.test.runner.AndroidJUnitRunner"
ACCOUNT = "ru.krapiva.app.account.AccountIntegrationTest#androidAccountFlowAndCacheIsolation"
SUITE = "ru.krapiva.app.P3AcceptanceSuite"
# These methods run with separate fixtures/flags. Any other skip fails the suite.
CONDITIONAL = {
    "cancelsAnInFlightSearchAndRendersTheNewerQuery",
    "publishesAnUnratedCheckinWithTasteVenueAndCompanion",
    "measuresRepeatedPublicationsWithoutPhotos",
    "tasteComparisonRespectsSharingAndOpensDetails",
    "trainingOffersPreferencesAfterConfirmationAndRemembersCompletion",
    "contextualHintsSupportBothThemesDismissalAndReplay",
}


def snapshot(emit):
    for name, args in [
        ("process", ["shell", "pidof", PACKAGE]),
        ("window", ["shell", "dumpsys", "window", "windows"]),
        ("runner", ["shell", "dumpsys", "activity", "instrumentation"]),
    ]:
        try:
            result = sp.run(["adb", *args], capture_output=True, timeout=5, text=True)
            data = result.stdout
            if name == "process":
                emit("app PID " + (data.strip() if re.fullmatch(r"[0-9 ]+\s*", data) else "missing"))
            elif name == "window":
                focus = next((s for s in data.splitlines() if "mCurrentFocus" in s), "")
                emit("focus " + ("app" if PACKAGE in focus else "external" if focus else "unknown"))
            else:
                emit("runner present " + str(PACKAGE in data))
        except sp.TimeoutExpired:
            emit(name + " timeout")


def run(label, target, seconds, stress=False, options=()):
    started = time.monotonic()
    report = Path("work") / ("account-" + label + ".txt")
    report.parent.mkdir(exist_ok=True)
    results, active = {}, set()
    app_crash = threading.Event()
    ok = False
    lock = threading.Lock()
    with report.open("w", buffering=1) as out:
        def emit(event):
            with lock:
                line = f"{label} +{time.monotonic()-started:.1f}s {event}"
                print(line, flush=True)
                print(line, file=out)

        def collect_log(stream):
            for line in stream:
                stage = re.search(r"KPAccount\s*\(\s*\d+\): (stage=[a-z_-]+ ms=\d+)\s*$", line)
                picker = re.search(
                    r"KP132Profile\s*\(\s*\d+\): (Launching native picker, IME: (?:true|false) → (?:true|false)"
                    r"|Native (?:avatar|cover) picker returned, cancelled: (?:true|false)"
                    r"|Editor lifecycle ON_[A-Z]+, IME visible: (?:true|false))\s*$", line)
                if picker:
                    emit(picker[1])
                elif stage:
                    emit(stage[1])
                elif "AndroidRuntime" in line and "FATAL EXCEPTION" in line:
                    emit("fatal exception")
                elif "AndroidRuntime" in line and f"Process: {PACKAGE}," in line:
                    app_crash.set()
                    emit("debug process crashed")
                elif "AndroidRuntime" in line and "performMeasureAndLayout" in line:
                    emit("Compose measure during layout")
                elif "AndroidRuntime" in line:
                    frame = re.search(r"\bat ((?:ru\.krapiva\.app|androidx\.compose)\.[\w.$]+)\([\w.]+:(\d+)\)", line)
                    if frame:
                        emit(f"crash {frame[1]}:{frame[2]}")

        def collect_status(stream):
            nonlocal ok
            method = None
            for line in stream:
                line = line.strip()
                if re.fullmatch(r"INSTRUMENTATION_STATUS: test=\w+", line):
                    method = line.split("=")[1]
                elif re.fullmatch(r"INSTRUMENTATION_STATUS_CODE: -?\d+", line) and method:
                    code = int(line.split()[-1])
                    emit(f"{method} status={code}")
                    if code == 1 and method not in active and method not in results:
                        active.add(method)
                    elif code != 1 and method in active:
                        active.remove(method)
                        results[method] = code
                    else:
                        results["invalid"] = -1
                    method = None
                elif re.fullmatch(r"INSTRUMENTATION_STATUS: p132DiaryTiming=sample=\d+ confirmation_to_screen_ms=\d+", line):
                    emit(line.split(": ", 1)[1])
                elif re.fullmatch(r"OK \(\d+ tests?\)", line):
                    ok = True
                elif "Process crashed" in line:
                    app_crash.set()
                    emit("instrumentation process crashed")
                elif line.startswith("INSTRUMENTATION_STATUS: stack="):
                    error = re.search(r"stack=([\w.]+)(?::|$)", line)
                    emit("failure " + (error[1] if error else "unknown"))
                elif re.match(r"at ru\.krapiva\.app\.", line):
                    frame = re.match(r"at ([\w.$]+)\([\w.]+:(\d+)\)", line)
                    if frame:
                        emit(f"frame {frame[1]}:{frame[2]}")

        def observe(args, reader):
            proc = sp.Popen(["adb", *args], stdout=sp.PIPE, stderr=sp.DEVNULL,
                            text=True, errors="replace")
            thread = threading.Thread(target=reader, args=(proc.stdout,))
            thread.start()
            return proc, thread

        log, logger = observe(["logcat", "-T", "1", "-b", "main", "-b", "crash", "-v", "brief",
                               "KPAccount:I", "KP132Profile:I", "AndroidRuntime:E", "*:S"], collect_log)
        try:
            flags = ["-e", "p132ProfileTransitions", "true"] if stress else []
            proc, reader = observe(["shell", "am", "instrument", "--user", "0", "-w", "-r",
                                    *flags, *options, "-e", "class", target, RUNNER], collect_status)
            try:
                proc.wait(timeout=seconds)
            except sp.TimeoutExpired:
                emit("TIMEOUT before job limit")
                snapshot(emit)
                proc.kill()
                proc.wait()
                return False
            finally:
                reader.join()
                proc.stdout.close()
        finally:
            log.terminate()
            try:
                log.wait(timeout=3)
            except sp.TimeoutExpired:
                log.kill()
                log.wait()
            logger.join()
            log.stdout.close()
        skipped = {k for k, v in results.items() if v == -4}
        passed = {k for k, v in results.items() if v == 0}
        emit(f"passed={len(passed)} skipped={len(skipped)} incomplete={len(active)}")
        valid = not app_crash.is_set() and not proc.returncode and ok and not active and len(passed | skipped) == len(results)
        if target == SUITE:
            return valid and len(results) >= 34 and skipped <= CONDITIONAL and ACCOUNT.split("#")[1] in passed
        return valid and passed == {target.split("#")[1]} and not skipped


if __name__ == "__main__":
    if sys.argv[1:] == ["account"]:
        for repeat in range(1, 4):
            # Only the disposable debug install on the isolated Actions AVD.
            if not run(f"single-{repeat}", ACCOUNT, 240, stress=True):
                sys.exit(1)
            sp.run(["adb", "shell", "pm", "clear", PACKAGE], check=True, timeout=15)
    elif len(sys.argv) >= 4 and sys.argv[1] == "method":
        label, target, *options = sys.argv[2:]
        if not re.fullmatch(r"[a-z0-9-]+", label) or not re.fullmatch(r"[\w.]+#\w+", target):
            sys.exit("expected label and Class#method")
        seconds = 420 if target == "account.ProfilePhotoRecreationTest#recreatesMainActivityWithTwoPendingNativePhotoSelections" and "p1332Rotate" in options else 180
        sys.exit(0 if run(label, "ru.krapiva.app." + target, seconds, options=options) else 1)
    elif sys.argv[1:] == ["suite"]:
        sys.exit(0 if run("suite", SUITE, 720) else 1)
    else:
        sys.exit("expected account or suite")
