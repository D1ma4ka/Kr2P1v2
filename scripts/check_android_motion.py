"""Real emulator sensor events -> actual screenshot liquid slope. No mock backend."""
from pathlib import Path
import re
import statistics
import subprocess
import time
import uuid
import xml.etree.ElementTree as ET
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "work/screenshots/sensors"
OUT.mkdir(parents=True, exist_ok=True)


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=30)


def glass_bounds():
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline:
        adb("shell", "uiautomator", "dump", "/sdcard/p3-ui.xml")
        nodes = ET.fromstring(adb("shell", "cat", "/sdcard/p3-ui.xml")).iter("node")
        for node in nodes:
            if node.get("content-desc") == "Фирменный бокал KraPiva":
                return tuple(map(int, re.findall(r"\d+", node.get("bounds", ""))))
        time.sleep(1)
    raise AssertionError("Visible loading sensor hero not found")


def capture(name, x, rectangle):
    adb("emu", "sensor", "set", "acceleration", f"{x}:9.2:0")
    time.sleep(2)  # Settle the actual gravity filter; never a product startup delay.
    path = OUT / f"p3-sensor-{name}.png"
    path.write_bytes(adb("exec-out", "screencap", "-p"))
    with Image.open(path) as image:
        crop = image.convert("RGB").crop(rectangle)
        width, height = crop.size

        def surface(fraction):
            values = []
            for column in range(int(width * (fraction - .015)), int(width * (fraction + .015)) + 1):
                for row in range(int(height * .08), int(height * .55)):
                    red, green, blue = crop.getpixel((column, row))
                    if red > 185 and 85 < green < 210 and blue < 120:
                        values.append(row)
                        break
            assert values, "Amber liquid surface not found"
            return statistics.median(values)

        return surface(.66) - surface(.34), width


# Keep the real frame clock running until both screenshots have been read.
package = "ru.krapiva.app.debug"
marker = "tilt-" + uuid.uuid4().hex
log_path = OUT / "loading-instrumentation.log"
with log_path.open("wb") as log:
    instrumentation = subprocess.Popen([
        "adb", "shell", "am", "instrument", "-w", "-e", "captureMarker", marker,
        "-e", "class", "ru.krapiva.app.designsystem.LoadingMotionTest",
        package + ".test/androidx.test.runner.AndroidJUnitRunner",
    ], stdout=log, stderr=subprocess.STDOUT)
    try:
        rectangle = glass_bounds()
        left, width = capture("left", -4, rectangle)
        right, _ = capture("right", 4, rectangle)
    finally:
        adb("emu", "sensor", "set", "acceleration", "0:9.81:0")
        adb("shell", "run-as", package, "touch", "files/" + marker)
        try:
            instrumentation.wait(timeout=60)
        except subprocess.TimeoutExpired:
            instrumentation.kill()
            instrumentation.wait()
            raise AssertionError("Instrumentation did not finish after capture: " + log_path.read_text())
assert instrumentation.returncode == 0 and "OK (1 test)" in log_path.read_text(), log_path.read_text()
assert left * right < 0 and abs(left - right) >= max(2, width * .02), (left, right)
print(f"PASS actual accelerometer -> liquid/foam surface: left={left}px, right={right}px; hero={width}px")
