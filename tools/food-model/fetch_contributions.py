#!/usr/bin/env python3
"""Downloads the meal photos people chose to share, from the app's Supabase Storage bucket.

Only photos at least seven days old are taken: that week is for looking through new ones in the
Supabase dashboard (Storage, photo-contributions) and deleting any that should not be there. A
photo deleted there is deleted here too. Needs SUPABASE_URL and SUPABASE_SECRET_KEY, the project's
secret (service) key: the bucket cannot be read with the app's public key.

Usage: python3 tools/food-model/fetch_contributions.py ~/.cache/fit-os/food-model
"""
import datetime
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

BUCKET = "photo-contributions"
REVIEW_DAYS = 7
PAGE = 1000
# the names the bucket's insert policy allows; anything else is not read
NAME = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9-]+){1,12}\.jpg$")


def call(url, key, body=None):
    # secret keys ("sb_secret_…") go in `apikey` alone; the older service key is a JWT and is also the bearer
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["authorization"] = f"Bearer {key}"
    if body is not None:
        headers["content-type"] = "application/json"
        body = json.dumps(body).encode()
    with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=headers), timeout=60) as response:
        return response.read()


def reviewed_names(url, key):
    """Names of the photos in the bucket that are at least REVIEW_DAYS old."""
    cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=REVIEW_DAYS)
    names, offset = [], 0
    while True:
        listing = {"prefix": "", "limit": PAGE, "offset": offset, "sortBy": {"column": "name", "order": "asc"}}
        page = json.loads(call(f"{url}/storage/v1/object/list/{BUCKET}", key, listing))
        names += [entry["name"] for entry in page
                  if entry.get("id") and NAME.match(entry["name"])
                  and datetime.datetime.fromisoformat(entry["created_at"].replace("Z", "+00:00")) <= cutoff]
        if len(page) < PAGE:
            return names
        offset += PAGE


def main():
    folder = Path(sys.argv[1]).expanduser() / "contributions"
    folder.mkdir(parents=True, exist_ok=True)
    url, key = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SECRET_KEY"]
    names = set(reviewed_names(url, key))
    for name in names:
        if not (folder / name).exists():
            (folder / name).write_bytes(call(f"{url}/storage/v1/object/{BUCKET}/{name}", key))
    for photo in folder.glob("*.jpg"):
        if photo.name not in names:
            photo.unlink()
    print(len(names), "shared photos")


if __name__ == "__main__":
    main()
