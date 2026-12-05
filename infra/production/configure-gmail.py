#!/usr/bin/env python3
"""Verify a dedicated Gmail sender and store its settings on the production VPS."""

import getpass
import os
from pathlib import Path
import re
import smtplib
import ssl
import sys
import tempfile


SETTINGS = Path("/etc/krapiva/api.env")
SMTP_HOST = "smtp.gmail.com"
SMTP_PORT = 465


def main():
    if os.geteuid() != 0 or not sys.stdin.isatty():
        raise SystemExit("Run with sudo in an interactive terminal.")
    existing = SETTINGS.read_text(encoding="utf-8")
    sender = input("Dedicated Gmail address: ").strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9.]*@gmail\.com", sender):
        raise SystemExit("Enter the dedicated @gmail.com address.")
    password = getpass.getpass("Google app password (input is hidden): ").replace(" ", "")
    if not re.fullmatch(r"[A-Za-z0-9]{16}", password):
        raise SystemExit("Enter the 16-character Google app password.")

    try:
        with smtplib.SMTP_SSL(
            SMTP_HOST, SMTP_PORT, timeout=12, context=ssl.create_default_context()
        ) as smtp:
            smtp.login(sender, password)
    except smtplib.SMTPAuthenticationError:
        raise SystemExit("Gmail rejected the credentials. Settings were not saved.")
    except (OSError, smtplib.SMTPException):
        raise SystemExit("SMTP verification could not complete. Settings were not saved.")

    values = {
        "SMTP_HOST": SMTP_HOST,
        "SMTP_PORT": SMTP_PORT,
        "SMTP_FROM": sender,
        "SMTP_USER": sender,
        "SMTP_PASSWORD": password,
        "SMTP_DELIVERY_ENABLED": "true",
    }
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
    print("Gmail authenticated over TLS. Configuration saved.")


if __name__ == "__main__":
    main()
