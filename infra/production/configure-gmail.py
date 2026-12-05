#!/usr/bin/env python3
"""Verify a dedicated sender and store its SMTP settings on the production VPS."""

import argparse
import getpass
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import sys
import tempfile


SETTINGS = Path("/etc/krapiva/api.env")
SMTP_PORT = 465
PROVIDERS = {
    "gmail": ("Gmail", "gmail.com", "smtp.gmail.com"),
    "yandex": ("Yandex Mail", "yandex.ru", "smtp.yandex.ru"),
}


def configure(provider, sender, password):
    name, domain, host = PROVIDERS[provider]
    sender = sender.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9.\-]*@" + re.escape(domain), sender):
        raise SystemExit(f"Enter the dedicated @{domain} address.")
    if provider == "gmail":
        password = password.replace(" ", "")
        if not re.fullmatch(r"[A-Za-z0-9]{16}", password):
            raise SystemExit("Enter the 16-character Gmail app password.")
    elif not (password.isascii() and password.isprintable()):
        raise SystemExit("Copy the app password directly from Yandex ID. It must contain printable ASCII characters.")

    try:
        with smtplib.SMTP_SSL(
            host, SMTP_PORT, timeout=12, context=ssl.create_default_context()
        ) as smtp:
            smtp.login(sender, password)
    except smtplib.SMTPAuthenticationError as error:
        enhanced = re.match(rb"[245]\.\d{1,3}\.\d{1,3}(?=\s|$)", error.smtp_error)
        code = str(error.smtp_code)
        if enhanced:
            code += " " + enhanced[0].decode("ascii")
        raise SystemExit(f"{name} rejected the credentials (SMTP {code}). Settings were not saved.")
    except (OSError, smtplib.SMTPException):
        raise SystemExit("SMTP verification could not complete. Settings were not saved.")

    values = {
        "SMTP_HOST": host,
        "SMTP_PORT": SMTP_PORT,
        "SMTP_FROM": sender,
        "SMTP_USER": sender,
        # Compose interpolates double-quoted env-file values. Protect literal dollar signs.
        "SMTP_PASSWORD": json.dumps(password.replace("$", "$$")),
        "SMTP_DELIVERY_ENABLED": "true",
    }
    existing = SETTINGS.read_text(encoding="utf-8")
    lines = [line for line in existing.splitlines() if line.partition("=")[0] not in values]
    lines.extend(f"{name}={value}" for name, value in values.items())
    path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", prefix=".api.env.", dir=SETTINGS.parent, delete=False
        ) as staged:
            path = Path(staged.name)
            staged.write("\n".join(lines) + "\n")
        path.replace(SETTINGS)
    finally:
        if path is not None:
            path.unlink(missing_ok=True)
    print(f"{name} authenticated over TLS. Configuration saved.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("provider", choices=PROVIDERS, nargs="?", default="gmail")
    provider = parser.parse_args().provider
    name = PROVIDERS[provider][0]
    if os.geteuid() != 0 or not sys.stdin.isatty():
        raise SystemExit("Run with sudo in an interactive terminal.")
    sender = input(f"Dedicated {name} address: ")
    password = getpass.getpass(f"{name} app password (input is hidden): ")
    configure(provider, sender, password)


if __name__ == "__main__":
    main()
