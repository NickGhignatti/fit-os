#!/usr/bin/env python3
"""Builds the bundled exercise catalogue from free-exercise-db and the exercises people shared.

Source: https://github.com/yuhonas/free-exercise-db (Unlicense, public domain), pinned to a commit
so that the bundled data and the image URLs the app builds always match. Images are not bundled:
the app loads them from the same commit on demand and caches them.

Shared exercises are kept in contributed.json, next to this file. With SUPABASE_URL and
SUPABASE_SECRET_KEY set, the ones approved since the last run are added to it first. To approve one,
set `approved` to true in the Supabase dashboard (Table editor, exercise_contributions). An exercise
is never removed from contributed.json by itself: people's plans may link to it.

Usage: python3 tools/exercises/fetch_exercises.py web/public/catalog/exercises.json
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

COMMIT = "f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5"
URL = f"https://raw.githubusercontent.com/yuhonas/free-exercise-db/{COMMIT}/dist/exercises.json"
FIELDS = ["id", "name", "category", "level", "equipment", "primaryMuscles", "secondaryMuscles", "instructions", "images"]
CONTRIBUTED = Path(__file__).parent / "contributed.json"


def from_row(row):
    """A shared exercise in the shape of free-exercise-db."""
    return {
        "id": f"shared-{row['id']}",
        "name": row["name"],
        "category": "strength",
        "level": "beginner",
        "equipment": row["equipment"],
        "primaryMuscles": [row["muscle"]] if row["muscle"] else [],
        "secondaryMuscles": row["secondary_muscles"],
        "instructions": [],
        "images": [],
    }


def approved_rows(url, key):
    # secret keys ("sb_secret_…") go in `apikey` alone; the older service key is a JWT and is also the bearer
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["authorization"] = f"Bearer {key}"
    query = "select=id,name,muscle,secondary_muscles,equipment&approved=is.true&order=created_at&limit=1000"
    rows, page = [], None
    while page is None or len(page) == 1000:
        request = urllib.request.Request(f"{url}/rest/v1/exercise_contributions?{query}&offset={len(rows)}", headers=headers)
        with urllib.request.urlopen(request, timeout=60) as response:
            page = json.load(response)
        rows += page
    return rows


def merged(exercises, additions):
    """[exercises] and the [additions] whose id and name are not there yet."""
    result = list(exercises)
    ids = {e["id"] for e in result}
    names = {e["name"].casefold() for e in result}
    for exercise in additions:
        if exercise["id"] not in ids and exercise["name"].casefold() not in names:
            result.append(exercise)
            ids.add(exercise["id"])
            names.add(exercise["name"].casefold())
    return result


def main(output_path):
    contributed = json.loads(CONTRIBUTED.read_text(encoding="utf-8"))
    if "SUPABASE_SECRET_KEY" in os.environ:
        rows = approved_rows(os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SECRET_KEY"])
        contributed = merged(contributed, map(from_row, rows))
        CONTRIBUTED.write_text(json.dumps(contributed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with urllib.request.urlopen(URL, timeout=60) as response:
        exercises = json.load(response)
    trimmed = [{field: exercise.get(field) for field in FIELDS} for exercise in exercises]
    catalogue = merged(trimmed, contributed)
    with open(output_path, "w", encoding="utf-8") as out:
        json.dump(catalogue, out, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(catalogue)} exercises written to {output_path}, {len(catalogue) - len(trimmed)} of them shared", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])
