"""Verify an installed, minified QA Release with the stock Android UI."""

import csv
import json
import math
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import Request, urlopen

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


def wait_node(label, *, password=None, prefix=False, timeout=45, focused=False, clickable=False, resource_suffix=None):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            adb("shell", "uiautomator", "dump", DUMP)
            tree = ET.fromstring(adb("shell", "cat", DUMP))
            nodes = list(tree.iter("node"))
        except (RuntimeError, subprocess.TimeoutExpired, ET.ParseError):
            continue
        if any(node.get("resource-id") == "android:id/aerr_close" for node in nodes):
            raise RuntimeError("Android displayed an application error dialog")
        for node in nodes:
            if resource_suffix is not None:
                if node.get("package") != PACKAGE and node.get("resource-id", "").endswith(resource_suffix):
                    return node
                continue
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
                if clickable and node.get("clickable") != "true":
                    parents = {child: parent for parent in nodes for child in parent}
                    action = parents.get(node)
                    while action is not None and action.get("package") == PACKAGE:
                        if action.get("enabled") == "true" and action.get("clickable") == "true":
                            return action
                        action = parents.get(action)
                    # The stock accessibility dump can keep only the label's visible bounds.
                return node
        time.sleep(0.3)
    raise RuntimeError(f"Timed out waiting for {label!r}")


def tap(label, *, password=None):
    tap_node(wait_node(label, password=password))


def tap_node(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node.attrib["bounds"]))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def tap_after_scrolling(label, width, height):
    tap_node(find_after_scrolling(label, width, height))


def find_after_scrolling(label, width, height, *, down=True, attempts=7, viewport_timeout=4):
    top, bottom = height // 3, height * 7 // 10
    start, end = (bottom, top) if down else (top, bottom)
    for attempt in range(attempts):
        try:
            return wait_node(label, timeout=viewport_timeout)
        except RuntimeError as error:
            if not str(error).startswith("Timed out waiting") or attempt + 1 == attempts:
                raise
            adb("shell", "input", "swipe", str(width // 2), str(start),
                str(width // 2), str(end), "350")


def enter(label, value, *, password):
    tap(label, password=password)
    wait_node(label, password=password, focused=True)
    adb("shell", "input", "text", shlex.quote(value.replace(" ", "%s")))


def hide_keyboard():
    def keyboard_visible():
        return "mInputShown=true" in adb("shell", "dumpsys", "input_method").decode()

    if keyboard_visible():
        adb("shell", "input", "keyevent", "KEYCODE_BACK")
        deadline = time.monotonic() + 5
        while keyboard_visible():
            if time.monotonic() >= deadline:
                raise RuntimeError("Android did not hide the keyboard")
            time.sleep(0.1)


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

def summarize_frame_phases(stats):
    fields = {
        "frame": ("IntendedVsync", "FrameCompleted"),
        "vsync_delay": ("IntendedVsync", "Vsync"),
        "input_animation_layout": ("HandleInputStart", "DrawStart"),
        "record_draw": ("DrawStart", "SyncQueued"),
        "render_queue": ("SyncQueued", "SyncStart"),
        "render_to_complete": ("SyncStart", "FrameCompleted"),
    }
    rows = []
    for block in re.findall(r"---PROFILEDATA---(.*?)---PROFILEDATA---", stats, re.DOTALL):
        lines = block.strip().splitlines()
        rows.extend(csv.DictReader(lines))

    samples = []
    for row in rows:
        if row.get("Flags") != "0":
            continue
        frame = {}
        for phase, (start, end) in fields.items():
            try:
                before, after = int(row[start]), int(row[end])
            except (KeyError, TypeError, ValueError):
                continue
            if 0 < before <= after < (1 << 63) - 1:
                frame[phase] = round((after - before) / 1_000_000, 3)
        if "frame" in frame:
            samples.append(frame)

    def percentile(values, fraction):
        return sorted(values)[math.ceil(len(values) * fraction) - 1]

    summary = {}
    for phase in fields:
        values = [sample[phase] for sample in samples if phase in sample]
        if values:
            summary[phase] = {"n": len(values), "p50": percentile(values, .5), "p95": percentile(values, .95)}
    return {"reported_rows": len(rows), "valid_frames": len(samples), "phases_ms": summary,
            "slowest_frames_ms": sorted(samples, key=lambda frame: frame["frame"], reverse=True)[:5]}


def catalog_frame_sample(width, height):
    pss_samples = []
    adb("shell", "dumpsys", "gfxinfo", PACKAGE, "reset")
    for iteration in range(3):
        for start, end in [(3 * height // 4, height // 4), (height // 4, 3 * height // 4)]:
            adb("shell", "input", "swipe", str(width // 2), str(start), str(width // 2), str(end), "320")
        memory = adb("shell", "dumpsys", "meminfo", PACKAGE).decode()
        pss = re.search(r"TOTAL PSS:\s+(\d+)", memory)
        pss_samples.append(int(pss.group(1)) if pss else None)
    stats = adb("shell", "dumpsys", "gfxinfo", PACKAGE).decode()
    fields = ("Total frames rendered:", "Janky frames:", "50th percentile:", "95th percentile:")
    print("Release Android 35 catalog scroll", json.dumps({
        "swipes": 6,
        "pss_kib": pss_samples,
        "gfxinfo": [line.strip() for line in stats.splitlines() if line.strip().startswith(fields)],
    }))
    frame_stats = adb("shell", "dumpsys", "gfxinfo", PACKAGE, "framestats").decode()
    (WORK / "p132-catalog-framestats.txt").write_text(frame_stats)
    print("Release Android 35 catalog frame phases", json.dumps(summarize_frame_phases(frame_stats)))


def sign_in(fixture, width, height, *, record=False):
    tap("Войти")
    wait_node("Вход")
    if record:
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
    try:
        submit = wait_node("Войти", clickable=True, timeout=6)
    except RuntimeError as error:
        if not str(error).startswith("Timed out waiting"):
            raise
        adb("shell", "input", "swipe", str(width // 2), str(height * 4 // 5),
            str(width // 2), str(height // 3), "300")
        submit = wait_node("Войти", clickable=True)
    login_started = time.monotonic()
    tap_node(submit)
    wait_node("Привет, ", prefix=True)
    wait_node("Чекин")
    return round((time.monotonic() - login_started) * 1000)


def screen_size():
    bounds = adb("shell", "wm", "size").decode()
    return tuple(map(int, re.findall(r"(\d+)x(\d+)", bounds)[-1]))


def read_fixture_api(fixture, path):
    endpoint = "http://127.0.0.1:53000/v1"
    credentials = json.dumps({key: fixture[key] for key in ("email", "password")}).encode()
    with urlopen(Request(f"{endpoint}/auth/login", data=credentials,
                         headers={"Content-Type": "application/json"}), timeout=10) as response:
        token = json.load(response)["accessToken"]
    with urlopen(Request(f"{endpoint}/{path}", headers={"Authorization": f"Bearer {token}"}), timeout=10) as response:
        return json.load(response)


def main():
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    fixture = json.loads((WORK / "p4-android.json").read_text())
    launch()
    width, height = screen_size()
    login_ms = sign_in(fixture, width, height, record=True)
    print(f"PASS HTTPS sign-in and Home, observed_ms={login_ms}")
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

    tap("Поиск")
    enter("Пиво, пивоварни и места", "Synthetic", password=False)
    hide_keyboard()
    tap("Найти")
    tap_after_scrolling("Synthetic Android Тёмный Ёж", width, height)
    wait_node("Сделать чекин")
    capture("catalog-position")
    print("PASS HTTPS catalog search and position detail")
    tap("Сделать чекин")
    tap_after_scrolling("Бутылка", width, height)
    tap_after_scrolling("Проверить пиво и сохранить", width, height)
    try:
        confirm = wait_node("Это другое пиво", timeout=4)
    except RuntimeError as error:
        if not str(error).startswith("Timed out waiting"):
            raise
        confirm = wait_node("Подтвердить проверку")
    tap_node(confirm)
    wait_node("Чекин сохранён!")
    capture("checkin-confirmation")
    items = read_fixture_api(fixture, "checkins?limit=2")["items"]
    if len(items) != 1 or items[0]["positionId"] != fixture["positionId"]:
        raise RuntimeError("The isolated server does not contain the expected check-in")
    print("PASS HTTPS check-in stored and confirmed on screen")
    tap("Посмотреть чекин")
    tap("Поиск")
    tap_after_scrolling("Synthetic Android Тёмный Ёж", width, height)
    wait_node("Сделать чекин")
    catalog_frame_sample(width, height)


if __name__ == "__main__":
    main()
