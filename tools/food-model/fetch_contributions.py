#!/usr/bin/env python3
"""Moves the meal photos people chose to share from the app's Supabase Storage bucket into a
private GitHub archive, then writes every archived photo to <root>/contributions for train.py.

The bucket is only a waiting room: a photo stays there seven days, so new ones can be looked
through in the Supabase dashboard (Storage, photo-contributions) and deleted. Each run then:

1. adds the reviewed photos to the archive as one branch, photos/<date and time>, of one commit;
2. deletes them from the bucket, only once the archive has them;
3. deletes archive branches older than three years, as the privacy policy promises;
4. writes every archived photo to <root>/contributions.

One branch per batch, not one growing history, so a photo can really be deleted: dropping its
branch, or pushing the branch again without it, leaves no copy in any history.

Needs SUPABASE_URL, SUPABASE_SECRET_KEY (the project's secret key: the app's public key cannot read
the bucket) and git access to PHOTOS_REPO, by default git@github.com:NickGhignatti/fit-os-photos.git.

Usage: python3 tools/food-model/fetch_contributions.py ~/.cache/fit-os/food-model
"""
import datetime
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

BUCKET = "photo-contributions"
ARCHIVE = "git@github.com:NickGhignatti/fit-os-photos.git"
REVIEW_DAYS = 7
KEEP_DAYS = 3 * 365
PAGE = 1000
DELETE_BATCH = 100
BRANCHES = "photos/"
# the names the bucket's insert policy allows; anything else is not read
NAME = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9-]+){1,12}\.jpg$")
BOT = {name: value for role in ("AUTHOR", "COMMITTER") for name, value in (
    (f"GIT_{role}_NAME", "github-actions[bot]"),
    (f"GIT_{role}_EMAIL", "41898282+github-actions[bot]@users.noreply.github.com"))}


def call(url, key, body=None, method=None):
    # secret keys ("sb_secret_…") go in `apikey` alone; the older service key is a JWT and is also the bearer
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["authorization"] = f"Bearer {key}"
    if body is not None:
        headers["content-type"] = "application/json"
        body = json.dumps(body).encode()
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(request, timeout=60) as response:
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


def delete_from_bucket(url, key, names):
    names = sorted(names)
    for start in range(0, len(names), DELETE_BATCH):
        call(f"{url}/storage/v1/object/{BUCKET}", key, {"prefixes": names[start:start + DELETE_BATCH]}, "DELETE")


def git(archive, *arguments, stdin=None):
    return subprocess.run(["git", "-C", str(archive), *arguments], input=stdin, stdout=subprocess.PIPE,
                          check=True, env={**os.environ, **BOT}).stdout


def open_archive(root, repo_url):
    """A bare clone of the archive in <root>/archive.git, up to date with GitHub."""
    archive = root / "archive.git"
    if archive.exists():
        git(archive, "fetch", "--quiet", "--prune", "origin", "+refs/heads/*:refs/heads/*")
    else:
        subprocess.run(["git", "clone", "--quiet", "--bare", repo_url, str(archive)], check=True)
    return archive


def batches(archive):
    return git(archive, "for-each-ref", "--format=%(refname:short)", f"refs/heads/{BRANCHES}").decode().split()


def archived_names(archive):
    return {name for batch in batches(archive) for name in git(archive, "ls-tree", "--name-only", batch).decode().split()}


def add_batch(archive, photos, now):
    """Pushes the photos as a new branch of one commit with no parent."""
    tree_lines = [f"100644 blob {git(archive, 'hash-object', '-w', str(photo)).decode().strip()}\t{photo.name}\n"
                  for photo in sorted(photos)]
    tree = git(archive, "mktree", stdin="".join(tree_lines).encode()).decode().strip()
    commit = git(archive, "commit-tree", tree, "-m", f"{len(photos)} shared meal photos").decode().strip()
    branch = f"refs/heads/{BRANCHES}{now:%Y-%m-%dT%H%M}"
    git(archive, "update-ref", branch, commit)
    git(archive, "push", "--quiet", "origin", branch)


def expire_batches(archive, now):
    oldest_kept = f"{now - datetime.timedelta(days=KEEP_DAYS):%Y-%m-%d}"
    for batch in batches(archive):
        if batch.removeprefix(BRANCHES)[:10] < oldest_kept:
            git(archive, "push", "--quiet", "origin", "--delete", batch)
            git(archive, "update-ref", "-d", f"refs/heads/{batch}")


def lay_out(archive, folder):
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    for batch in batches(archive):
        tarfile.open(fileobj=io.BytesIO(git(archive, "archive", batch))).extractall(folder, filter="data")


def main():
    root = Path(sys.argv[1]).expanduser()
    root.mkdir(parents=True, exist_ok=True)
    url, key = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SECRET_KEY"]
    now = datetime.datetime.now(datetime.timezone.utc)
    archive = open_archive(root, os.environ.get("PHOTOS_REPO", ARCHIVE))
    reviewed = set(reviewed_names(url, key))
    new = sorted(reviewed - archived_names(archive))
    if new:
        incoming = root / "incoming"
        shutil.rmtree(incoming, ignore_errors=True)
        incoming.mkdir()
        for name in new:
            (incoming / name).write_bytes(call(f"{url}/storage/v1/object/{BUCKET}/{name}", key))
        add_batch(archive, list(incoming.iterdir()), now)
        shutil.rmtree(incoming)
    # every reviewed photo is archived by now, also those of a run that stopped after pushing
    delete_from_bucket(url, key, reviewed)
    expire_batches(archive, now)
    lay_out(archive, root / "contributions")
    print(len(list((root / "contributions").glob("*.jpg"))), "shared photos,", len(new), "new")


if __name__ == "__main__":
    main()
