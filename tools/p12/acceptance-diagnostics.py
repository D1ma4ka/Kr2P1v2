"""Controlled app-process failures on the isolated Android CI emulator."""
import json
import re
import subprocess
import time

PACKAGE = "ru.krapiva.app.debug"
RUNNER = PACKAGE + ".test/androidx.test.runner.AndroidJUnitRunner"
TEST = "ru.krapiva.app.support.DiagnosticsAcceptanceTest"
LOG = "work/p12-7-diagnostics-result.txt"


def execute(*command, check=True):
    return subprocess.run(command, capture_output=True, text=True, timeout=50, check=check).stdout.strip()


def adb(*args, check=True):
    return execute("adb", *args, check=check)


def trace(message):
    print(message, flush=True)
    with open(LOG, "a", encoding="utf-8") as stream:
        stream.write(message + "\n")


def await_value(action, timeout, description):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = action()
        if value:
            return value
        time.sleep(1)
    raise RuntimeError(description)


def count(kind):
    return int(execute("docker", "compose", "exec", "-T", "db", "psql", "-U",
                       "krapiva_owner", "-d", "krapiva", "-Atc",
                       f"SELECT count(*) FROM support_failure_events WHERE kind='{kind}'"))


def queue():
    value = adb("shell", "run-as", PACKAGE, "cat", "no_backup/anonymous-diagnostics.json", check=False)
    return json.loads(value).get("events", []) if value else []


def launch():
    adb("shell", "am", "start", "-W", "-n", PACKAGE + "/ru.krapiva.app.MainActivity")


def process_crashes():
    records = adb("logcat", "-b", "events", "-d", "-s", "am_crash")
    return sum(PACKAGE in line for line in records.splitlines())


def crash():
    started = adb("shell", "pidof", PACKAGE)
    before = process_crashes()
    adb("shell", "am", "crash", PACKAGE)
    await_value(lambda: process_crashes() > before, 25, "Android did not record the controlled crash")
    # The framework may keep the crashed process alive while its dialog is visible.
    # The app's handler has already persisted the event before Android reports the crash.
    if adb("shell", "pidof", PACKAGE, check=False) == started:
        adb("shell", "am", "force-stop", PACKAGE)
    await_value(lambda: adb("shell", "pidof", PACKAGE, check=False) != started, 15, "crash process did not exit")

def close_error():
    adb("shell", "uiautomator", "dump", "/data/local/tmp/p127-error.xml", check=False)
    xml = adb("shell", "cat", "/data/local/tmp/p127-error.xml", check=False)
    match = re.search(
        r'resource-id="android:(?:id/)?aerr_close"[^>]+bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml)
    if not match:
        return False
    x1, y1, x2, y2 = map(int, match.groups())
    adb("shell", "input", "tap", str((x1+x2)//2), str((y1+y2)//2))
    return True


if adb("shell", "getprop", "ro.kernel.qemu") != "1":
    raise RuntimeError("The controlled failures require the isolated CI emulator")
adb("shell", "settings", "put", "global", "show_first_crash_dialog", "0")
launch()
crash()
assert not queue() and count("crash") == 0
trace("Crash without consent produced no report")
adb("shell", "am", "force-stop", PACKAGE)
result = adb("shell", "am", "instrument", "-w", "-r", "-e", "class", TEST + "#grantConsent", RUNNER)
if "OK (1 test)" not in result:
    raise RuntimeError(result)
launch()
time.sleep(4)
try:
    adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
    crash()
    saved = await_value(queue, 15, "crash event was not persisted")
    crash_event = next(item for item in saved if item["kind"] == "crash")
    assert set(crash_event) == {"id", "kind", "section", "appVersion", "osVersion", "exceptionType", "frames", "time"}
    assert not any("shell-induced crash" in json.dumps(item) for item in saved)
    launch()
    time.sleep(4)
    assert any(item["id"] == crash_event["id"] for item in queue()) and count("crash") == 0
    trace("Crash persisted across offline restart with only allowlisted fields")
finally:
    adb("shell", "cmd", "connectivity", "airplane-mode", "disable")
await_value(lambda: count("crash") == 1 and not any(item["kind"] == "crash" for item in queue()), 35,
            "network restoration did not flush the saved report")
time.sleep(2)
crash()
launch()
await_value(lambda: count("crash") == 2, 35, "second crash did not flush after restart")
trace("Offline and online restarts delivered exactly two crash events")

adb("shell", "am", "force-stop", PACKAGE)
adb("shell", "settings", "put", "global", "show_first_crash_dialog", "0")
adb("shell", "settings", "put", "secure", "anr_show_background", "1")
with open("work/p12-7-anr-instrument.txt", "w", encoding="utf-8") as log:
    runner = subprocess.Popen(["adb", "shell", "am", "instrument", "-w", "-r", "-e", "class",
                               TEST + "#stallMainThreadForSystemAnr", RUNNER], stdout=log, stderr=subprocess.STDOUT)
    try:
        await_value(lambda: "ANR receiver ready" in adb("logcat", "-d", "-s", "P127Acceptance:I"),
                    25, "instrumentation did not register the test receiver")
        stalled = adb("shell", "pidof", PACKAGE)
        broadcast = subprocess.Popen(
            ["adb", "shell", "am", "broadcast", "-f", "0x10000000",
             "-a", "ru.krapiva.app.ACCEPTANCE_ANR", "-p", PACKAGE], stdout=log, stderr=subprocess.STDOUT)
        try:
            await_value(lambda: PACKAGE in adb("logcat", "-b", "events", "-d", "-s", "am_anr"), 35,
                        "Android did not record the foreground broadcast timeout")
            trace("Android recorded a system ANR for the test process")
            await_value(lambda: adb("shell", "pidof", PACKAGE, check=False) != stalled or close_error(), 25,
                        "Android ANR dialog did not close the stalled process")
            runner.wait(timeout=20)
        finally:
            if broadcast.poll() is None:
                broadcast.terminate()
    finally:
        if runner.poll() is None:
            runner.terminate()
await_value(lambda: re.search(r"reason=(?:6 \(ANR\)|ANR)", adb("shell", "dumpsys", "activity", "exit-info", PACKAGE)),
            20, "Android exit history did not classify the termination as ANR")
trace("Android exit history classified the process termination as ANR")
launch()
await_value(lambda: count("anr") == 1, 35, "historical ANR was not delivered after restart")
adb("shell", "am", "force-stop", PACKAGE)
launch()
time.sleep(5)
assert count("crash") == 2 and count("anr") == 1
trace("System ANR delivered once; relaunch did not duplicate stored events")
