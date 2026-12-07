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


def wait_node(label, *, password=None, prefix=False, timeout=45, focused=False):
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
            if focused and node.get("focused") != "true":
                continue
            if password is not None:
                if node.get("class") == "android.widget.EditText" and (node.get("password") == "true") == password:
                    return node
                continue
            values = (node.get("text", ""), node.get("content-desc", ""), node.get("hint", ""))
            if any(value.startswith(label) if prefix else value == label for value in values):
                return node
        time.sleep(0.3)
    raise RuntimeError(f"Timed out waiting for {label!r}")


def tap(label, *, password=None):
    node = wait_node(label, password=password)
    left, top, right, bottom = map(int, re.findall(r"\d+", node.attrib["bounds"]))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def enter(label, value, *, password):
    tap(label, password=password)
    wait_node(label, password=password, focused=True)
    adb("shell", "input", "text", shlex.quote(value.replace(" ", "%s")))


def hide_keyboard():
    if "mInputShown=true" in adb("shell", "dumpsys", "input_method").decode():
        adb("shell", "input", "keyevent", "KEYCODE_BACK")


def capture(name):
    (SCREENSHOTS / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def launch(*flags):
    result = adb("shell", "am", "start", "-W", *flags, "-n", ACTIVITY).decode()
    if "Status: ok" not in result:
        raise RuntimeError("Release did not start")
    match = re.search(r"^TotalTime: (\d+)", result, re.MULTILINE)
    state = re.search(r"^LaunchState: (\w+)", result, re.MULTILINE)
    return {
        "state": state.group(1) if state else "unknown",
        "activity_ms": int(match.group(1)) if match else None,
    }


def main():
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    fixture = json.loads((WORK / "p4-android.json").read_text())
    launch()
    tap("Войти")
    wait_node("Вход")
    capture("sign-in-form")
    enter("Поле входа", fixture["email"], password=False)
    email = wait_node("Поле входа", password=False, focused=True)
    if email.get("text") != fixture["email"]:
        raise RuntimeError("The Android input command did not populate the fixture email")
    hide_keyboard()
    enter("Поле пароля", fixture["password"], password=True)
    password = wait_node("Поле пароля", password=True, focused=True)
    if len(password.get("text", "")) < len(fixture["password"]):
        raise RuntimeError("The Android input command did not populate the full fixture password")
    hide_keyboard()
    bounds = adb("shell", "wm", "size").decode()
    width, height = map(int, re.findall(r"(\d+)x(\d+)", bounds)[-1])
    adb("shell", "input", "swipe", str(width // 2), str(height * 4 // 5),
        str(width // 2), str(height // 3), "300")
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
        sample = launch()
        wait_node("Привет, ", prefix=True)
        wait_node("Чекин")
        cold.append({**sample, "observed_home_ms": round((time.monotonic() - started) * 1000)})
    print("Release Android 35 x86_64 cold start samples", json.dumps(cold))
    memory = adb("shell", "dumpsys", "meminfo", PACKAGE).decode()
    pss = re.search(r"TOTAL PSS:\s+(\d+)", memory)
    if pss:
        print(f"Authenticated Home total PSS: {pss.group(1)} KiB")
    tap("Профиль")
    wait_node("Редактировать профиль")
    print("PASS Release restores the authenticated session after force-stop")

    recreations = []
    for _ in range(5):
        pid = adb("shell", "pidof", PACKAGE)
        started = time.monotonic()
        # FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TASK creates a new Activity.
        sample = launch("-f", "0x10008000")
        wait_node("Привет, ", prefix=True)
        wait_node("Чекин")
        recreations.append({
            **sample,
            "observed_home_ms": round((time.monotonic() - started) * 1000),
            "same_process": pid == adb("shell", "pidof", PACKAGE),
        })
    print("Release Android 35 x86_64 Activity recreation samples", json.dumps(recreations))


if __name__ == "__main__":
    main()
