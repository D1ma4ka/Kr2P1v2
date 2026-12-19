"""Exercise native picker result delivery after killing the background QA process."""

import json
import re
import sys
import time

import check_p132_https_release as ui


def mark(phase, **detail):
    print(json.dumps({"phase": phase, "host_monotonic_ms": round(time.monotonic() * 1000), **detail}), flush=True)


def foreground_task():
    state = ui.adb("shell", "dumpsys", "activity", "activities").decode()
    match = re.search(r"topResumedActivity=ActivityRecord\{[^\n]*? ([\w.]+)/\S+ t(\d+)\}", state)
    return {"package": match[1], "task": int(match[2])} if match else None


def app_pids():
    return ui.adb("shell", f"pidof {ui.PACKAGE} || true").decode().split()


def main(background_task):
    ui.PACKAGE = "ru.krapiva.app.debug"
    ui.ACTIVITY = f"{ui.PACKAGE}/ru.krapiva.app.MainActivity"
    ui.DUMP = "/sdcard/p132-profile-process.xml"
    ui.SCREENSHOTS = ui.WORK / "screenshots" / "profile-process"
    ui.SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    fixture = json.loads((ui.WORK / "p4-android.json").read_text())
    ui.launch()
    width, height = ui.screen_size()
    ui.sign_in(fixture, width, height)
    ui.tap("Профиль")
    ui.tap_after_scrolling("Редактировать профиль", width, height)
    ui.wait_node("Редактирование профиля")

    # Once the editor is ready, an off-screen field cannot appear without scrolling.
    # Four filled links add four separate visibility controls to the form.
    def field(label, *, down=True):
        return ui.find_after_scrolling(label, width, height, down=down, attempts=14, viewport_timeout=1)

    # Use a unique draft value in the first-name field of the disposable profile.
    marker = "ProfileRecoveryQA"
    ui.tap("Имя")
    ui.adb("shell", "input", "keycombination", "113", "29")  # Ctrl+A
    ui.adb("shell", "input", "text", marker)
    ui.wait_node(marker, focused=True)
    ui.hide_keyboard()
    # Unique, unsaved values distinguish local draft restoration from reloading /me.
    links = {}
    if background_task:
        suffix = str(time.monotonic_ns())
        for label, host in [("Telegram", "t.me"), ("YouTube", "youtube.com"),
                            ("VK", "vk.com"), ("Untappd", "untappd.com")]:
            url = f"https://{host}/qa{suffix}"
            ui.tap_node(field(label))
            ui.adb("shell", "input", "keycombination", "113", "29")
            ui.adb("shell", "input", "text", url)
            ui.wait_node(url, focused=True, timeout=6)
            ui.hide_keyboard()
            links[label.lower()] = {"url": url, "visibility": "private"}
        mark("draft_links_entered", count=len(links))
        # Keep a pending cover URI while the avatar result crosses process death.
        ui.tap_node(field("Выбрать обложку"))
        ui.tap_node(ui.wait_node("native picker", resource_suffix=":id/icon_thumbnail"))
        ui.find_after_scrolling("Другая обложка · фото выбрано", width, height)
        ui.tap_node(ui.find_after_scrolling("Выбрать аватар", width, height, down=False))
    else:
        ui.tap_after_scrolling("Выбрать аватар", width, height)
    ui.wait_node("native picker", resource_suffix=":id/icon_thumbnail")
    ui.capture("before-process-death")

    pid = ui.adb("shell", "pidof", ui.PACKAGE).decode().strip()
    if not pid.isdecimal():
        raise RuntimeError("Expected one background app process while the system picker is open")
    task = foreground_task()
    mark("picker_open", pid=int(pid), foreground=task)
    if background_task:
        if task is None or task["package"] == ui.PACKAGE:
            raise RuntimeError("The external picker task could not be identified")
        ui.adb("shell", "input", "keyevent", "KEYCODE_HOME")
        deadline = time.monotonic() + 10
        while (foreground_task() or {}).get("package") != "com.android.launcher3":
            if time.monotonic() >= deadline:
                raise RuntimeError("Launcher never took focus after moving the picker task to the background")
            time.sleep(0.1)
        ui.adb("shell", "am", "kill", "--user", "0", ui.PACKAGE)
    else:
        ui.adb("shell", "run-as", ui.PACKAGE, "kill", "-9", pid)
    kill_method = "am kill" if background_task else "run-as kill"
    deadline = time.monotonic() + 12
    while pid in app_pids():
        if time.monotonic() >= deadline:
            if kill_method != "am kill" or (foreground_task() or {}).get("package") != "com.android.launcher3":
                raise RuntimeError("The target process did not exit while in the expected system state")
            mark("background_kill_did_not_exit", pid=int(pid), foreground=foreground_task())
            # The picker can keep the caller important to Android even with Launcher in front.
            ui.adb("shell", "run-as", ui.PACKAGE, "kill", "-9", pid)
            kill_method = "run-as kill"
            deadline = time.monotonic() + 12
        time.sleep(0.1)
    mark("process_killed", pid=int(pid), background_task=background_task, method=kill_method)
    if background_task:
        ui.adb("shell", "am", "task", "focus", str(task["task"]))
        mark("task_refocused", foreground=foreground_task(), pids=app_pids())
    try:
        thumbnail = ui.wait_node("native picker", resource_suffix=":id/icon_thumbnail", timeout=15)
    except RuntimeError:
        mark("pending_picker_unavailable", foreground=foreground_task(), pids=app_pids())
        ui.capture("pending-picker-unavailable")
        raise
    ui.tap_node(thumbnail)
    mark("picker_thumbnail_tapped", bounds=thumbnail.get("bounds"))

    try:
        ui.wait_node("Редактирование профиля", timeout=25)
    except RuntimeError as error:
        mark("editor_unavailable", pids=app_pids(), foreground=foreground_task())
        ui.capture("editor-unavailable")
        if not str(error).startswith("Timed out waiting"):
            raise
        ui.wait_node("Привет, ", prefix=True, timeout=12)
        mark("returned_home_without_editor")
        ui.capture("returned-home")
        raise RuntimeError("Process restart preserved sign-in but dropped the profile editor and pending selection") from error

    new_pid = ui.adb("shell", "pidof", ui.PACKAGE).decode().strip()
    if not new_pid.isdecimal() or new_pid == pid:
        raise RuntimeError("Expected a new app PID after returning from the system picker")
    mark("editor_restored", pid=int(new_pid))
    field(marker, down=False)
    mark("name_restored")
    field("Другой аватар · фото выбрано")
    mark("avatar_restored")
    if background_task:
        field("Другая обложка · фото выбрано")
    ui.capture("restored-editor")
    mark("draft_and_selection_restored")
    ui.tap_after_scrolling("Сохранить", width, height)
    ui.find_after_scrolling("Редактировать профиль", width, height)
    saved = ui.read_fixture_api(fixture, "me")
    if saved.get("firstName") != marker or not saved.get("avatarAssetId"):
        raise RuntimeError("The isolated API did not return the saved draft and avatar")
    if background_task and (not saved.get("coverAssetId") or saved["coverAssetId"] == saved["avatarAssetId"]):
        raise RuntimeError("The restored cover and avatar must have distinct saved assets")
    for network, expected in links.items():
        if saved.get("socialLinks", {}).get(network) != expected:
            raise RuntimeError(f"Lost {network} draft or changed visibility after process death")
    mark("saved_profile_confirmed_by_api", links=len(links))


if __name__ == "__main__":
    main(background_task="--background-task" in sys.argv[1:])
