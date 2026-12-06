"""Compact visual review of real, synthetic-only emulator screenshots.

Original PNGs and their hashes remain in the CI artifact. The review JPEG is
also emitted through authenticated GitHub logs for clients unable to open ZIPs.
"""
from pathlib import Path
import argparse
import base64
import hashlib
import io
import json
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageFont, ImageOps

parser = argparse.ArgumentParser()
series = parser.add_mutually_exclusive_group()
series.add_argument("--p107-theme", choices=["light", "dark"])
series.add_argument("--p132-theme", choices=["light", "dark"])
args = parser.parse_args()
theme = args.p107_theme
walkthrough_theme = args.p132_theme
project = Path(__file__).resolve().parents[1]
root = project / "work" / ("p10-device-evidence" if theme else "screenshots")
prefix = f"P107_{theme.upper()}" if theme else f"P132_{walkthrough_theme.upper()}" if walkthrough_theme else "P3"
for report in (project / "android/app/build/outputs/androidTest-results").rglob("TEST-*.xml"):
    for testcase in ET.parse(report).getroot().iter("testcase"):
        for failure in testcase.findall("failure"):
            lines = (failure.text or "").splitlines()
            print("P3_TEST_FAILURE=" + testcase.get("classname", "") + "." + testcase.get("name", ""))
            if lines:
                print(lines[0])
            for line in lines:
                if "P4_" in line or "P5_" in line or "P6_" in line or "at ru.krapiva." in line or "WakeLockRefCount" in line or "status:" in line or "Connection Number:" in line:
                    print(line)
if walkthrough_theme:
    paths = sorted(path for path in root.rglob("p131-after-*.png")
                   if path.name.startswith("p131-after-dark-") == (walkthrough_theme == "dark"))
else:
    paths = sorted(root.rglob(f"p107-{theme}-*.png" if theme else "p[3456]-*.png"))
if not paths:
    print("No emulator screenshots available; visual acceptance is not claimed.")
    raise SystemExit(1 if theme else 0)

cell_width, cell_height, columns = (242, 478, 4) if walkthrough_theme else (360, 680, 3)
sheet = Image.new("RGB", (cell_width * columns, cell_height * ((len(paths) + columns - 1) // columns)), "#171A1D")
draw = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("DejaVuSans.ttf", 14)
except OSError:
    font = ImageFont.load_default(size=14)
manifest = []
for index, path in enumerate(paths):
    x, y = (index % columns) * cell_width, (index // columns) * cell_height
    draw.text((x + 8, y + 6), path.name, fill="#F5EBD8", font=font)
    with Image.open(path) as image:
        preview = ImageOps.contain(image.convert("RGB"), (cell_width - 8, cell_height - 30))
        sheet.paste(preview, (x + (cell_width - preview.width) // 2, y + 28))
        dimensions = list(image.size)
    manifest.append({"path": str(path.relative_to(root)), "dimensions": dimensions, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})

stem = f"p107-{theme}" if theme else f"p132-{walkthrough_theme}" if walkthrough_theme else "p3"
manifest_name = f"{stem}-manifest.json" if theme or walkthrough_theme else "manifest.json"
(root / manifest_name).write_text(json.dumps(manifest, indent=2) + "\n")
stream = io.BytesIO()
sheet.save(stream, "JPEG", quality=78, optimize=True)
(root / f"{stem}-review.jpg").write_bytes(stream.getvalue())
print(prefix + "_SCREENSHOT_MANIFEST=" + json.dumps(manifest))
print(prefix + "_SCREENSHOTS_JPEG=" + base64.b64encode(stream.getvalue()).decode("ascii"))
