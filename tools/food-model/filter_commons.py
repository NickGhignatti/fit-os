#!/usr/bin/env python3
"""Drops the Wikimedia Commons photos that do not show their food as it is eaten.

A Commons category also holds orchards, market stalls, packets and drawings. SigLIP 2 (Google,
Apache 2.0), run on this computer, compares each photo with every food of classes.csv and with those
other scenes: a food stays on a photo when it is among the TOP best matches and no other scene
matches better. Photos left without a food are dropped from <root>/commons/attribution.csv, which is
what train.py learns from. Run it after fetch_commons.py, which writes the full list again.

Usage: python3 tools/food-model/filter_commons.py ~/.cache/fit-os/food-model
"""
import csv
import sys
from pathlib import Path

HERE = Path(__file__).parent
MODEL = "google/siglip2-base-patch16-224"
BATCH = 16
TOP = 3
OTHER_SCENES = [
    "plants growing in a field", "fruit growing on a tree", "a market stall", "supermarket shelves", "crates of produce",
    "people", "a product package or a labelled bottle", "a drawing, chart or text", "a building, vehicle or machine",
    "an empty table",
]


def confirmed(scores, wanted, foods):
    """The [wanted] foods the photo shows; [scores] are the matches of the foods first, then of the other scenes.

    >>> confirmed([0.9, 0.5, 0.1, 0.2], [1], foods=3)
    [1]
    >>> confirmed([0.9, 0.5, 0.1, 0.6], [1], foods=3)  # an orchard matches better
    []
    >>> confirmed([0.9, 0.8, 0.7, 0.6, 0.1], [0, 3], foods=4)  # the second is only fourth
    [0]
    """
    best = sorted(range(foods), key=lambda i: -scores[i])[:TOP]
    return [i for i in wanted if i in best and scores[i] > max(scores[foods:])]


def matches(photos, texts):
    """For each photo, how well each text describes it."""
    import torch
    from PIL import Image
    from transformers import AutoModel, AutoProcessor

    model, processor = AutoModel.from_pretrained(MODEL).eval(), AutoProcessor.from_pretrained(MODEL)

    def unit(output):
        return torch.nn.functional.normalize(output.pooler_output, dim=-1)

    with torch.inference_mode():
        text = unit(model.get_text_features(**processor(text=texts, padding="max_length", max_length=64, return_tensors="pt")))
        for start in range(0, len(photos), BATCH):
            images = [Image.open(photo).convert("RGB") for photo in photos[start:start + BATCH]]
            yield from (unit(model.get_image_features(**processor(images=images, return_tensors="pt"))) @ text.T).tolist()


def main():
    folder = Path(sys.argv[1]).expanduser() / "commons"
    classes = list(csv.DictReader(open(HERE / "classes.csv")))
    index = {c["id"]: i for i, c in enumerate(classes)}
    texts = [f"a photo of {c['name'].lower()} served as food" for c in classes] + [f"a photo of {scene}" for scene in OTHER_SCENES]
    rows = list(csv.DictReader(open(folder / "attribution.csv")))
    kept = []
    for row, scores in zip(rows, matches([folder / "images" / row["file"] for row in rows], texts), strict=True):
        wanted = [index[c] for c in row["classes"].split("|") if c in index]
        shown = confirmed(scores, wanted, len(classes))
        if shown:
            kept.append({**row, "classes": "|".join(classes[i]["id"] for i in shown)})
    with open(folder / "attribution.csv", "w", newline="") as out:
        writer = csv.DictWriter(out, rows[0].keys())
        writer.writeheader()
        writer.writerows(kept)
    print(f"{len(kept)} of {len(rows)} photos kept")


if __name__ == "__main__":
    main()
