"""Verify an installed, minified QA Release with the stock Android UI."""

import json
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "ru.krapiva.app"
ACTIVITY = f"{PACKAGE}/{PACKAGE}.MainActivity"
WORK = Path("work")
SCREENSHOTS = WORK / "screenshots" / "https-release"
DUMP = "/sdcard/p132-https-release.xml"


def adb(*args, timeout=20):
    result = subprocess.run(["adb", *args], capture_output=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError(f"ADB failed during {args[0]} (status {result.returncode})")
    return result.stdout


def wait_node(label, *, edit=False, prefix=False, timeout=45):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            adb("shell", "uiautomator", "dump", DUMP)
            nodes = list(ET.fromstring(adb("shell", "cat", DUMP)).iter("node"))
        except (RuntimeError, subprocess.TimeoutExpired, ET.ParseError):
            continue
        if any(node.get("resource-id") == "android:id/aerr_close" for node in nodes):
            raise RuntimeError("Android displayed an application error dialog")
        for node in nodes:
            if node.get("package") != PACKAGE or node.get("enabled") != "true":
                continue
            if edit and node.get("class") != "android.widget.EditText":
                continue
            values = (node.get("text", ""), node.get("content-desc", ""), node.get("hint", ""))
            if any(value.startswith(label) if prefix else value == label for value in values):
                return node
        time.sleep(0.3)
    raise RuntimeError(f"Timed out waiting for {label!r}")


def tap(label, *, edit=False):
    node = wait_node(label, edit=edit)
    left, top, right, bottom = map(int, re.findall(r"\d+", node.attrib["bounds"]))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def enter(label, value):
    tap(label, edit=True)
    adb("shell", "input", "text", shlex.quote(value.replace(" ", "%s")))


def capture(name):
    (SCREENSHOTS / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def launch():
    result = adb("shell", "am", "start", "-W", "-n", ACTIVITY).decode()
    if "Status: ok" not in result:
        raise RuntimeError("Release did not start")
    match = re.search(r"^TotalTime: (\d+)", result, re.MULTILINE)
    if match is None:
        raise RuntimeError("Missing am start startup time")
    return int(match.group(1))


def main():
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    fixture = json.loads((WORK / "p4-android.json").read_text())
    launch()
    tap("Войти")
    enter("Почта или никнейм", fixture["email"])
    enter("Пароль — от 8 символов", fixture["password"])
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    login_started = time.monotonic()
    tap("Войти")
    wait_node("Привет, ", prefix=True)
    wait_node("Чекин")
    print(f"PASS HTTPS sign-in and Home, observed_ms={round((time.monotonic() - login_started) * 1000)}")
    capture("authenticated-home")
    tap("Профиль")
    wait_node("Редактировать профиль")
    capture("profile")
    tap("Редактировать профиль")
    wait_node("Редактирование профиля")
    capture("profile-editor")

    cold = []
    for _ in range(5):
        adb("shell", "am", "force-stop", PACKAGE)
        started = time.monotonic()
        activity_ms = launch()
        wait_node("Привет, ", prefix=True)
        wait_node("Чекин")
        cold.append({"activity_ms": activity_ms, "observed_home_ms": round((time.monotonic() - started) * 1000)})
    print("Release Android 35 x86_64 cold start samples", json.dumps(cold))
    tap("Профиль")
    wait_node("Редактировать профиль")
    print("PASS Release restores the authenticated session after force-stop")


if __name__ == "__main__":
    main()
