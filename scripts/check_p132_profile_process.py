"""Exercise native picker result delivery after killing the background QA process."""

import json
import time

import check_p132_https_release as ui


def mark(phase, **detail):
    print(json.dumps({"phase": phase, "host_monotonic_ms": round(time.monotonic() * 1000), **detail}), flush=True)


def window():
    state = ui.adb("shell", "dumpsys", "window", "windows").decode()
    return next((line.strip() for line in state.splitlines() if "mCurrentFocus=" in line), "focus unavailable")


def app_pids():
    return ui.adb("shell", f"pidof {ui.PACKAGE} || true").decode().split()


def main():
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

    # Use a unique draft value in the first-name field of the disposable profile.
    marker = "ProfileRecoveryQA"
    ui.tap("Имя")
    ui.adb("shell", "input", "keycombination", "113", "29")  # Ctrl+A
    ui.adb("shell", "input", "text", marker)
    ui.wait_node(marker, focused=True)
    ui.hide_keyboard()
    ui.tap_after_scrolling("Выбрать аватар", width, height)
    ui.wait_node("native picker", resource_suffix=":id/icon_thumbnail")
    ui.capture("before-process-death")

    pid = ui.adb("shell", "pidof", ui.PACKAGE).decode().strip()
    if not pid.isdecimal():
        raise RuntimeError("Expected one background app process while the system picker is open")
    mark("picker_open", pid=int(pid), window=window())
    # Kill only this disposable debug process, preserving its task and pending ActivityResult.
    ui.adb("shell", "run-as", ui.PACKAGE, "kill", "-9", pid)
    deadline = time.monotonic() + 10
    while pid in app_pids():
        if time.monotonic() >= deadline:
            raise RuntimeError("The background process did not exit")
        time.sleep(0.1)
    mark("process_killed", pid=int(pid))
    thumbnail = ui.wait_node("native picker", resource_suffix=":id/icon_thumbnail")
    ui.tap_node(thumbnail)
    mark("picker_thumbnail_tapped", bounds=thumbnail.get("bounds"))

    try:
        ui.wait_node("Редактирование профиля", timeout=25)
    except RuntimeError as error:
        mark("editor_unavailable", pids=app_pids(), window=window())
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
    ui.find_after_scrolling(marker, width, height, down=False)
    ui.find_after_scrolling("Другой аватар · фото выбрано", width, height)
    ui.capture("restored-editor")
    mark("draft_and_selection_restored")


if __name__ == "__main__":
    main()
