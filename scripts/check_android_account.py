"""Bound the API 35 runner and retain only structured, non-sensitive events."""
from pathlib import Path
from collections import Counter
import json
import os
import re
import subprocess as sp
import sys
import threading
import time

PACKAGE = "ru.krapiva.app.debug"
RUNNER = PACKAGE + ".test/androidx.test.runner.AndroidJUnitRunner"
ACCOUNT = "ru.krapiva.app.account.AccountIntegrationTest#androidAccountFlowAndCacheIsolation"
NEIGHBOR = "ru.krapiva.app.offline.ShareImageTest," + ACCOUNT.split("#")[0]
SHARE_METHODS = {
    "previewFormatAndThemePickerRenderOnDevice",
    "realPngLongTitlesAndContentUriWithoutExternalStorage",
    "allCardFormatsAndThemesUseExactDimensions",
    "privateFieldsChangePixelsOnlyWhenIncludedAndChooserIsGrantedReadAccess",
}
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
    pids = set()
    for name, args in [
        ("adb", ["get-state"]),
        ("process", ["shell", "pidof", PACKAGE]),
        ("threads", ["shell", "ps", "-A", "-T", "-o", "PID,TID,S,NAME"]),
        ("window", ["shell", "dumpsys", "window", "windows"]),
        ("runner", ["shell", "dumpsys", "activity", "instrumentation"]),
    ]:
        try:
            result = sp.run(["adb", *args], capture_output=True, timeout=3, text=True)
            data = result.stdout
            if result.returncode:
                emit(name + " unavailable")
            elif name == "adb":
                emit("adb online " + str(data.strip() == "device"))
            elif name == "threads":
                # AndroidJUnitRunner runs inside the target process. Never emit arbitrary names.
                rows = [line.split(None, 3) for line in data.splitlines()]
                rows = [r for r in rows if len(r) == 4 and r[0].isdigit() and r[1].isdigit()
                        and re.fullmatch("[RSDTZIX]", r[2])]
                for pid, tid, _, command in rows:
                    if pid == tid and pid in pids:
                        states = Counter(r[2] for r in rows if r[0] == pid)
                        emit(f"threads pid={pid} states={dict(states)}")
                        for group, thread, state, title in rows:
                            if group == pid and (group == thread or title.startswith("Instr:")):
                                role = "main" if group == thread else "runner"
                                emit(f"{role} tid={thread} state={state}")
            elif name == "process":
                pids = {token for token in data.split() if token.isdigit()}
                emit("app PID " + (data.strip() if re.fullmatch(r"[0-9 ]+\s*", data) else "missing"))
            elif name == "window":
                focus = next((s for s in data.splitlines() if "mCurrentFocus" in s), "")
                emit("focus " + ("app" if PACKAGE in focus else "external" if focus else "unknown"))
            else:
                emit("runner present " + str(PACKAGE in data))
        except (OSError, sp.TimeoutExpired):
            emit(name + " timeout")

    for service, url in [("api", "53000/health/ready"), ("mailpit", "58025/livez")]:
        try:
            probe = sp.run(["curl", "--noproxy", "*", "-s", "-o", "/dev/null", "-w", "%{http_code}",
                            "http://127.0.0.1:" + url], capture_output=True, timeout=4, text=True)
            code = probe.stdout if re.fullmatch(r"[1-5]\d{2}", probe.stdout) else "unavailable"
            emit(service + " HTTP " + code)
        except (OSError, sp.TimeoutExpired):
            emit(service + " unavailable")


def requests_since(path, start_ms, emit):
    routes = {
        "/v1/organizations/:kind/:id/subscription": "subscription",
        "/v1/organizations/:kind/:id/subscription/preferences": "preferences",
        "/v1/me/subscriptions": "subscriptions",
        "/v1/me/profile": "profile",
        "/v1/me/profile/locations/countries": "countries",
        "/v1/me/profile/locations/cities": "cities",
        "/v1/auth/register": "register",
        "/v1/auth/login": "login",
        "/v1/auth/forgot-password": "forgot",
        "/v1/auth/refresh": "refresh",
        "/v1/auth/handles/:handle": "handle",
        "/v1/auth/resend": "resend",
        "/v1/auth/verify-code": "verify",
        "/v1/auth/reset-password-code": "reset",
    }
    if not path.is_file():
        return
    auth = Counter()
    with path.open(errors="replace") as source:
        for line in source:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if not isinstance(entry, dict) or not isinstance(entry.get("time"), int):
                continue
            elapsed = entry["time"] - start_ms
            route = routes.get(str(entry.get("route")))
            status = entry.get("statusCode")
            method = entry.get("method")
            if elapsed >= 0 and route and method in ("GET", "POST", "PUT", "DELETE", "PATCH") and \
                    isinstance(status, int) and 100 <= status <= 599:
                if route in {"register", "login", "forgot", "refresh", "handle", "verify", "reset", "resend"}:
                    auth[status] += 1
                emit(f"server +{elapsed}ms {method} {route} HTTP {status}")
    if auth:
        emit(f"server auth requests={sum(auth.values())} statuses={dict(auth)}")


def exit_reasons(emit, target_pid):
    try:
        result = sp.run(["adb", "shell", "dumpsys", "activity", "exit-info", PACKAGE],
                        capture_output=True, timeout=4, text=True, errors="replace")
        # Android keeps older records too. A PID match is evidence, not proof of the cause.
        matched = False
        for record in result.stdout.split("ApplicationExitInfo #")[1:]:
            fields = []
            for key in ("pid", "reason", "subreason", "status"):
                match = re.search(rf"\b{key}=(-?\d+)\b", record)
                if match:
                    fields.append(f"{key}={match[1]}")
            if target_pid and f"pid={target_pid}" in fields:
                matched = True
                emit("exit history " + " ".join(fields))
        if not matched:
            emit("exit history no matching PID")
    except (OSError, sp.TimeoutExpired):
        emit("exit history unavailable")


def run(label, target, seconds, stress=False, options=()):
    start_ms = time.time_ns() // 1_000_000
    started = time.monotonic()
    report = Path("work") / ("account-" + label + ".txt")
    report.parent.mkdir(exist_ok=True)
    results, active = {}, set()
    app_crash = threading.Event()
    ok = False
    lock = threading.Lock()
    with report.open("w", buffering=1) as out:
        evidence = []

        def emit(event):
            with lock:
                line = f"{label} +{time.monotonic()-started:.1f}s {event}"
                if event.startswith(("pid=", "server ", "exit history ", "threads ", "main tid=",
                                     "runner tid=", "focus ", "app PID ", "adb ", "api HTTP ", "mailpit HTTP ",
                                     "TIMEOUT", "failure ", "debug process crashed", "Compose measure", "frame ", "crash ")):
                    evidence.append(f"{time.monotonic()-started:.1f} {event}")
                print(line, flush=True)
                print(line, file=out)

        def summary(result):
            # Keep the last observations available via the checks API even without the log archive.
            if os.environ.get("GITHUB_ACTIONS") == "true" and evidence:
                detail = " | ".join(evidence)[-3000:]
                print(f"::notice title={label} {result}::{detail}", flush=True)

        target_pid = None

        def collect_log(stream):
            nonlocal target_pid
            for line in stream:
                sample = re.search(
                    r"KPAccount\s*\(\s*(\d+)\): (sample=[a-z_]+ delay=(?:15|30) thread=(?:main|runner) "
                    r"at=(?:ru\.krapiva\.app|androidx|android|java|kotlinx)\.[\w.$<>-]+:-?\d+)\s*$", line)
                stage = re.search(r"KPAccount\s*\(\s*(\d+)\): (stage=[a-z_-]+ ms=\d+)\s*$", line)
                picker = re.search(
                    r"KP132Profile\s*\(\s*(\d+)\): (phase=[a-z_]+ task=\d+ focus=(?:true|false) ime_px=\d+ frame_ms=\d+"
                    r"|Launching native picker, IME: (?:true|false) → (?:true|false)"
                    r"|Native (?:avatar|cover) picker returned, cancelled: (?:true|false)"
                    r"|Editor lifecycle ON_[A-Z]+, IME visible: (?:true|false))\s*$", line)
                if sample:
                    emit(f"pid={sample[1]} {sample[2]}")
                elif picker:
                    target_pid = picker[1]
                    emit(f"pid={picker[1]} {picker[2]}")
                elif stage:
                    target_pid = stage[1]
                    emit(f"pid={stage[1]} {stage[2]}")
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
                    if "performMeasureAndLayout called during measure layout" in line:
                        emit("Compose measure during layout")
                elif re.match(r"at (?:ru\.krapiva\.app|androidx\.compose|android\.view|android\.os)\.", line):
                    frame = re.match(r"at ([\w.$]+)\([\w.]+:(\d+)\)", line)
                    if frame:
                        emit(f"frame {frame[1]}:{frame[2]}")

        def observe(args, reader):
            proc = sp.Popen(["adb", *args], stdout=sp.PIPE, stderr=sp.DEVNULL,
                            text=True, errors="replace")
            thread = threading.Thread(target=reader, args=(proc.stdout,))
            thread.start()
            return proc, thread

        proc = None
        log, logger = observe(["logcat", "-T", "1", "-b", "main", "-b", "crash", "-v", "brief",
                               "KPAccount:I", "KP132Profile:I", "AndroidRuntime:E", "*:S"], collect_log)
        try:
            flags = ["-e", "p132ProfileTransitions", "true"] if stress else []
            proc, reader = observe(["shell", "am", "instrument", "--user", "0", "-w", "-r",
                                    *flags, *options, "-e", "class", target, RUNNER], collect_status)
            try:
                try:
                    proc.wait(timeout=max(0, seconds - 30))
                except sp.TimeoutExpired:
                    emit("pre-deadline probe")
                    snapshot(emit)
                    proc.wait(timeout=max(0, seconds - (time.monotonic() - started)))
            except sp.TimeoutExpired:
                emit("TIMEOUT before job limit")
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
            requests_since(report.parent / "android-api.log", start_ms, emit)
            if proc is not None and proc.returncode == -9:
                exit_reasons(emit, target_pid)
                summary("killed")
        if app_crash.is_set() or proc.returncode or not ok or active:
            exit_reasons(emit, target_pid)
        skipped = {k for k, v in results.items() if v == -4}
        passed = {k for k, v in results.items() if v == 0}
        emit(f"passed={len(passed)} skipped={len(skipped)} incomplete={len(active)}")
        valid = not app_crash.is_set() and not proc.returncode and ok and not active and len(passed | skipped) == len(results)
        if target in (NEIGHBOR, SUITE):
            order = list(results)
            account = ACCOUNT.split("#")[1]
            if account in order and order.index(account) > 0:
                prior = order[order.index(account) - 1]
                evidence.append("before account: " + (prior if prior in SHARE_METHODS else "other"))
        if target == NEIGHBOR:
            valid = valid and passed == SHARE_METHODS | {account} and order[-1] == account and not skipped
        elif target == SUITE:
            valid = valid and len(results) >= 34 and skipped <= CONDITIONAL and ACCOUNT.split("#")[1] in passed
        else:
            valid = valid and passed == {target.split("#")[1]} and not skipped
        summary(f"passed={len(passed)} skipped={len(skipped)} valid={valid}")
        return valid


if __name__ == "__main__":
    if sys.argv[1:] in (["account"], ["neighbor"]):
        # Match the suite flags before introducing the picker/restore stress factor.
        # Isolate the last two classes in P3. A different execution order is not a valid control.
        controls = [("single-0", ACCOUNT, False), ("share-account", NEIGHBOR, False)]
        # Stress and neighbor controls use separate disposable jobs and independent auth budgets.
        if sys.argv[1] == "account":
            controls = [(f"single-{i}", ACCOUNT, True) for i in range(1, 4)]
        success = True
        for label, target, stress in controls:
            # Only the disposable debug install on the isolated Actions AVD.
            if not run(label, target, 240, stress=stress):
                success = False
            cleared = sp.check_output(["adb", "shell", "pm", "clear", PACKAGE], timeout=15, text=True)
            if cleared.strip() != "Success":
                sys.exit("isolated app data not cleared")
        sys.exit(0 if success else 1)
    elif len(sys.argv) >= 4 and sys.argv[1] == "method":
        label, target, *options = sys.argv[2:]
        if not re.fullmatch(r"[a-z0-9-]+", label) or not re.fullmatch(r"[\w.]+#\w+", target):
            sys.exit("expected label and Class#method")
        seconds = 420 if target == "account.ProfilePhotoRecreationTest#recreatesMainActivityWithTwoPendingNativePhotoSelections" and "p1332Rotate" in options else 180
        sys.exit(0 if run(label, "ru.krapiva.app." + target, seconds, options=options) else 1)
    elif sys.argv[1:] == ["suite"]:
        sys.exit(0 if run("suite", SUITE, 720) else 1)
    else:
        sys.exit("expected account, neighbor, method or suite")
