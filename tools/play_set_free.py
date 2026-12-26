#!/usr/bin/env python3
"""Set the Play app price to Free, since Google exposes no pricing API.

The Android Publisher API has no price endpoint at all (verified against the
live discovery document: edits.countryavailability, tracks, listings, images,
monetization subscriptions/one-time products — nothing about the app price).
So this drives the Play Console web UI instead, in a browser profile you log
into once by hand.

    pip install playwright
    python3 tools/play_set_free.py --url "https://play.google.com/console/u/0/developers/<dev>/app/<app>/app-pricing"

The first run leaves the window open until you finish signing in; the session
lives in .play-profile/ so later runs start already authenticated.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

FREE_WORDS = ("مجاناً", "مجانا", "مجاني", "Free")
SAVE_WORDS = ("حفظ", "Save")
PROFILE = Path(".play-profile")
CONSOLE = "https://play.google.com/console"


def click_text(page, words, selector="button, [role=radio], [role=button], label", timeout=8000):
    """Click the first visible element whose text matches one of the words."""
    for word in words:
        locator = page.get_by_text(word, exact=False)
        count = locator.count()
        for i in range(min(count, 12)):
            node = locator.nth(i)
            try:
                if node.is_visible():
                    node.click(timeout=timeout)
                    return word
            except Exception:
                continue
    for frame in page.frames:
        for word in words:
            try:
                frame.locator(selector).filter(has_text=word).first.click(timeout=1500)
                return word
            except Exception:
                continue
    return None


def find_pricing_url(page):
    """Deep links carry developer/app ids, so read them off the console home."""
    page.goto(f"{CONSOLE}/u/0/developers", wait_until="domcontentloaded")
    page.wait_for_timeout(4000)
    for link in page.query_selector_all("a[href]"):
        href = link.get_attribute("href") or ""
        if "/app/" in href and ("pricing" in href or "price" in href):
            return href if href.startswith("http") else f"https://play.google.com{href}"
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", help="address of the app's pricing page in the Console")
    parser.add_argument("--headless", action="store_true")
    parser.add_argument("--keep-open", action="store_true", help="do not close the browser at the end")
    args = parser.parse_args()

    PROFILE.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        # Playwright's own chromium is often missing; the system one works fine.
        browser = os.environ.get("PLAY_BROWSER")
        if not browser and Path("/usr/bin/chromium").exists():
            browser = "/usr/bin/chromium"
        context = pw.chromium.launch_persistent_context(
            str(PROFILE), headless=args.headless, viewport={"width": 1400, "height": 900},
            locale="ar", **({"executable_path": browser} if browser else {}),
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto(f"{CONSOLE}/u/0/developers", wait_until="domcontentloaded")

        print("sign in if the login page shows up; waiting for the console…")
        for _ in range(120):
            if "play.google.com/console" in page.url and "accounts.google.com" not in page.url:
                break
            page.wait_for_timeout(2000)
        else:
            sys.exit("still not signed in")

        url = args.url or find_pricing_url(page)
        if not url:
            sys.exit("could not find the pricing page — pass --url from the browser address bar")

        print("opening", url)
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_timeout(6000)

        if click_text(page, FREE_WORDS):
            print("picked Free")
        else:
            print("no Free option found — maybe the price is already Free")
        page.wait_for_timeout(1000)
        if click_text(page, SAVE_WORDS):
            print("saved")
        else:
            print("no save button found; the page may save on change")

        page.wait_for_timeout(4000)
        body = page.inner_text("body")[:400]
        print("--- page text ---")
        print(body)
        if args.keep_open:
            input("press enter to close ")
        context.close()


if __name__ == "__main__":
    main()
