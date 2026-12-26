#!/usr/bin/env python3
"""Push tools/data-safety.csv to Play as the app's Data safety declaration.

    PLAY_PACKAGE=com.fixphone.teko python3 tools/play_datasafety.py

The CSV is the same file the console exports and imports, so editing it here is
equivalent to editing the form by hand.
"""
import os
import pathlib
import sys

from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

ROOT = pathlib.Path(__file__).resolve().parent
CSV = pathlib.Path(os.environ.get("SAFETY_CSV", ROOT / "data-safety.csv"))
PKG = os.environ.get("PLAY_PACKAGE", "com.fixphone.teko")
KEY = os.environ.get("PLAY_SA_KEY", "/workspace/keys/play-sa.json")


def main() -> int:
    creds = service_account.Credentials.from_service_account_file(
        KEY, scopes=["https://www.googleapis.com/auth/androidpublisher"]
    )
    svc = build("androidpublisher", "v3", credentials=creds, cache_discovery=False)
    body = {"safetyLabels": CSV.read_text(encoding="utf-8")}
    try:
        svc.applications().dataSafety(packageName=PKG, body=body).execute()
    except HttpError as exc:
        print(str(exc)[:2000], file=sys.stderr)
        return 1
    print(f"data safety accepted for {PKG}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
