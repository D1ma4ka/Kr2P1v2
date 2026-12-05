#!/usr/bin/env python3
"""Verify the loaded image identity from a checksum-verified Actions artifact."""

import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile


def digest(value):
    return "sha256:" + hashlib.sha256(value).hexdigest()


def read_blob(archive, expected):
    algorithm, separator, identifier = expected.partition(":")
    if algorithm != "sha256" or not separator or not re.fullmatch(r"[a-f0-9]{64}", identifier):
        raise SystemExit("Invalid image digest")
    data = archive.extractfile(f"blobs/{algorithm}/{identifier}").read()
    if digest(data) != expected:
        raise SystemExit("Image archive blob checksum mismatch")
    return json.loads(data)


def main():
    directory = Path(sys.argv[1])
    revision = (directory / "source-commit.txt").read_text().strip()
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise SystemExit("Invalid source revision")
    expected = (directory / "image-id.txt").read_text().strip()
    tag = f"krapiva-backend:{revision}"
    [image] = json.loads(subprocess.check_output(["docker", "image", "inspect", tag]))
    if (image["Os"], image["Architecture"]) != ("linux", "amd64"):
        raise SystemExit("Unexpected image platform")

    with tarfile.open(directory / "backend.tar.gz", "r:gz") as archive:
        config = read_blob(archive, expected)
        if config["rootfs"]["diff_ids"] != image["RootFS"]["Layers"]:
            raise SystemExit("Loaded layers differ from the verified image")
        if image["Id"] != expected:
            # Fresh Docker 29 installations can report an OCI manifest as the image ID.
            index = json.load(archive.extractfile("index.json"))
            if not any(item["digest"] == image["Id"] for item in index["manifests"]):
                raise SystemExit("Loaded OCI manifest is absent from the archive index")
            manifest = read_blob(archive, image["Id"])
            if manifest["config"]["digest"] != expected:
                raise SystemExit("Loaded manifest points to a different image configuration")
    print(f"Verified linux/amd64 image {tag} ({expected})")


if __name__ == "__main__":
    main()
