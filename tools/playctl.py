#!/usr/bin/env python3
"""Play Console control from the terminal, via the Android Publisher API.

Covers everything Google exposes for automation: listing text, listing images,
bundle uploads, track releases (create / halt / draft / remove) and testers.
The rest of the console (pricing, content rating, target audience, app content,
login details) has no public API and is listed by `doctor`.

    export PLAY_SA_KEY=/workspace/keys/play-sa.json
    python3 tools/playctl.py status
"""

from __future__ import annotations

import argparse
import os
import sys

from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from googleapiclient.http import MediaFileUpload

PKG = os.environ.get("PLAY_PACKAGE", "com.fixphone.teko")
KEY = os.environ.get("PLAY_SA_KEY", "/workspace/keys/play-sa.json")
SCOPE = "https://www.googleapis.com/auth/androidpublisher"
IMAGE_TYPES = (
    "icon",
    "featureGraphic",
    "phoneScreenshots",
    "sevenInchScreenshots",
    "tenInchScreenshots",
    "wearScreenshots",
    "tvBanner",
    "tvScreenshots",
)


def service():
    if not os.path.exists(KEY):
        sys.exit(f"missing service-account key: {KEY}")
    creds = service_account.Credentials.from_service_account_file(KEY, scopes=[SCOPE])
    return build("androidpublisher", "v3", credentials=creds, cache_discovery=False)


class Edit:
    """An open edit: every change lands in one commit, or the whole set is dropped."""

    def __init__(self, svc):
        self.svc = svc
        self.id = svc.edits().insert(packageName=PKG, body={}).execute()["id"]

    def __enter__(self):
        return self

    def __exit__(self, exc_type, *_):
        if exc_type is None:
            self.svc.edits().commit(packageName=PKG, editId=self.id).execute()
            print("committed")
        else:
            self.svc.edits().delete(packageName=PKG, editId=self.id).execute()
            print("discarded")
        return False

    def listings(self):
        return self.svc.edits().listings()

    def images(self):
        return self.svc.edits().images()

    def details(self):
        return self.svc.edits().details()


def language(svc, edit_id, wanted=None):
    details = svc.edits().details().get(packageName=PKG, editId=edit_id).execute()
    return wanted or details["defaultLanguage"]


def cmd_status(svc, args):
    # Read-only: open an edit, report, then drop it without committing.
    e = Edit(svc)
    if True:
        details = svc.edits().details().get(packageName=PKG, editId=e.id).execute()
        lang = details["defaultLanguage"]
        print(f"package      {PKG}")
        print(f"language     {lang}  contact {details.get('contactEmail', '-')}")
        try:
            listing = e.listings().get(packageName=PKG, editId=e.id, language=lang).execute()
            title = listing.get("title", "")
            print(f"title        {title} ({len(title)}/30)")
            print(f"short        {len(listing.get('shortDescription', ''))}/80")
            print(f"full         {len(listing.get('fullDescription', ''))}/4000")
        except HttpError:
            print("listing      missing")

        for kind in IMAGE_TYPES:
            got = e.images().list(packageName=PKG, editId=e.id, language=lang, imageType=kind).execute()
            count = len(got.get("images", []))
            if count:
                print(f"{kind:22} {count}")

        bundles = svc.edits().bundles().list(packageName=PKG, editId=e.id).execute()
        print("bundles     ", [b["versionCode"] for b in bundles.get("bundles", [])])

        tracks = svc.edits().tracks().list(packageName=PKG, editId=e.id).execute()
        for track in tracks.get("tracks", []):
            for release in track.get("releases") or []:
                print(f"track        {track['track']:10} {release.get('status'):10} "
                      f"{release.get('versionCodes')} rollout {release.get('userFraction', '-')}")
    svc.edits().delete(packageName=PKG, editId=e.id).execute()


def cmd_text(svc, args):
    with Edit(svc) as e:
        lang = language(svc, e.id, args.lang)
        current = e.listings().get(packageName=PKG, editId=e.id, language=lang).execute()
        full = args.full
        if args.full_file:
            with open(args.full_file, encoding="utf-8") as fh:
                full = fh.read()
        body = {
            "language": lang,
            "title": args.title or current["title"],
            "shortDescription": args.short or current["shortDescription"],
            "fullDescription": full or current["fullDescription"],
        }
        e.listings().update(packageName=PKG, editId=e.id, language=lang, body=body).execute()
        print(f"text set ({lang}) title={len(body['title'])} "
              f"short={len(body['shortDescription'])} full={len(body['fullDescription'])}")


DEFAULT_IMAGES = {
    "icon": "icon-512.png",
    "featureGraphic": "feature-graphic-1024x500.png",
    "phoneScreenshots": ["screenshot-1-signup-consent.png", "screenshot-2-login.png"],
    "sevenInchScreenshots": ["screenshot-1-signup-consent.png", "screenshot-2-login.png"],
    "tenInchScreenshots": ["screenshot-1-signup-consent.png", "screenshot-2-login.png"],
}


def cmd_images(svc, args):
    with Edit(svc) as e:
        lang = language(svc, e.id, args.lang)
        for kind in args.type or list(DEFAULT_IMAGES):
            files = DEFAULT_IMAGES.get(kind)
            if not files:
                continue
            for name in [files] if isinstance(files, str) else files:
                path = os.path.join(args.dir, name)
                if not os.path.exists(path):
                    print(f"skip {kind} {name} (missing)")
                    continue
                e.images().upload(
                    packageName=PKG, editId=e.id, language=lang, imageType=kind,
                    media_body=MediaFileUpload(path, mimetype="image/png"),
                ).execute()
                print(f"uploaded {kind:22} {name}")


def cmd_bundle(svc, args):
    with Edit(svc) as e:
        uploaded = svc.edits().bundles().upload(
            packageName=PKG, editId=e.id,
            media_body=MediaFileUpload(args.path, mimetype="application/octet-stream", resumable=True),
        ).execute()
        code = str(uploaded["versionCode"])
        print(f"bundle {code}")
        release = {
            "name": args.name or f"build {code}",
            "versionCodes": [code],
            "status": "draft" if args.draft else "completed",
        }
        if args.notes:
            with open(args.notes, encoding="utf-8") as fh:
                release["releaseNotes"] = [{"language": args.notes_lang, "text": fh.read()}]
        svc.edits().tracks().update(
            packageName=PKG, editId=e.id, track=args.track,
            body={"track": args.track, "releases": [release]},
        ).execute()
        print(f"track {args.track} <- {code} ({release['status']})")


def cmd_release(svc, args):
    """Halt a staged rollout, park a release as draft, or clear the track."""
    with Edit(svc) as e:
        tracks = svc.edits().tracks().list(packageName=PKG, editId=e.id).execute()
        found = next((t for t in tracks.get("tracks", []) if t["track"] == args.track), None)
        if not found or not found.get("releases"):
            sys.exit(f"no release on {args.track}")
        releases = found["releases"]
        if args.remove:
            releases = []
        else:
            for release in releases:
                release["status"] = "halted" if args.halt else "draft"
                release.pop("userFraction", None)
        svc.edits().tracks().update(
            packageName=PKG, editId=e.id, track=args.track,
            body={"track": args.track, "releases": releases},
        ).execute()
        print(f"{args.track}: {'cleared' if args.remove else ('halted' if args.halt else 'draft')}")


def cmd_details(svc, args):
    with Edit(svc) as e:
        current = e.details().get(packageName=PKG, editId=e.id).execute()
        body = {
            "defaultLanguage": current.get("defaultLanguage", args.lang),
            "contactEmail": args.email or current.get("contactEmail", ""),
        }
        website = args.website or current.get("contactWebsite")
        phone = args.phone or current.get("contactPhone")
        if website:
            body["contactWebsite"] = website
        if phone:
            body["contactPhone"] = phone
        e.details().patch(packageName=PKG, editId=e.id, body=body).execute()
        print("details:", body)


def cmd_testers(svc, args):
    with Edit(svc) as e:
        body = {"googleGroups": args.groups} if args.groups else {}
        svc.edits().testers().update(packageName=PKG, editId=e.id, track=args.track, body=body).execute()
        print(f"{args.track} testers: {args.groups or 'none'}")


def cmd_doctor(_svc, _args):
    print("steps with no public API — these stay in Play Console:")
    for item in (
        "إعداد السعر (مجاناً)",
        "تقييم المحتوى",
        "الجمهور المستهدف والفئة العمرية",
        "أمان البيانات",
        "تفاصيل تسجيل الدخول",
        "الإعلانات / الميزات المالية / التطبيقات الحكومية / صحة",
        "الفئة وبيانات الاتصال",
        "إضافة المختبِرين بالبريد الإلكتروني (الـAPI يقبل مجموعات Google فقط)",
    ):
        print(f"  - {item}")


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", help="app, listing, images, bundles, tracks").set_defaults(fn=cmd_status)

    text = sub.add_parser("text", help="update listing text")
    text.add_argument("--lang")
    text.add_argument("--title")
    text.add_argument("--short")
    text.add_argument("--full")
    text.add_argument("--full-file")
    text.set_defaults(fn=cmd_text)

    images = sub.add_parser("images", help="upload icon, feature graphic, screenshots")
    images.add_argument("--lang")
    images.add_argument("--dir", default="/workspace/artifacts/play-assets")
    images.add_argument("--type", action="append", choices=IMAGE_TYPES)
    images.set_defaults(fn=cmd_images)

    bundle = sub.add_parser("bundle", help="upload an AAB and put it on a track")
    bundle.add_argument("path")
    bundle.add_argument("--track", default="internal")
    bundle.add_argument("--name")
    bundle.add_argument("--notes")
    bundle.add_argument("--notes-lang", default="ar")
    bundle.add_argument("--draft", action="store_true")
    bundle.set_defaults(fn=cmd_bundle)

    release = sub.add_parser("release", help="halt / draft / clear the releases of a track")
    release.add_argument("--track", required=True)
    one = release.add_mutually_exclusive_group(required=True)
    one.add_argument("--halt", action="store_true")
    one.add_argument("--draft", action="store_true")
    one.add_argument("--remove", action="store_true")
    release.set_defaults(fn=cmd_release)

    details = sub.add_parser("details", help="store contact details")
    details.add_argument("--lang", default="ar")
    details.add_argument("--email")
    details.add_argument("--website")
    details.add_argument("--phone")
    details.set_defaults(fn=cmd_details)
    testers = sub.add_parser("testers", help="Google groups allowed to test a track")
    testers.add_argument("--track", default="closed")
    testers.add_argument("--groups", nargs="*")
    testers.set_defaults(fn=cmd_testers)

    sub.add_parser("doctor", help="list the steps that have no API").set_defaults(fn=cmd_doctor)

    args = parser.parse_args()
    args.fn(service() if args.cmd != "doctor" else None, args)


if __name__ == "__main__":
    main()
