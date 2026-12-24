# Photo food recogniser

Builds the model behind "Photo of a meal": `web/public/models/food-recognizer.onnx` and
`web/public/models/food-classes.json`. The app runs it on the phone with ONNX Runtime Web. Photos
leave the device only when the person chose to share meal photos, to teach the model (below).

## How it works

- **Backbone:** DINOv2 ViT-S/14 (Meta, Apache 2.0), a small vision network (22 M weights). It is
  used as it is: it turns a photo into numbers that describe it.
- **Two heads** are the only part trained here:
  - the *photo head*, two layers, gives, for each food, how likely the photo shows it; several foods can be on
    one plate, so every food from 30% up is listed;
  - the *patch head*, one layer, says, for each of the 16 × 16 squares of the photo, which food it shows or
    none. How many squares a food covers, against how many it usually covers, scales its weight.
- **Weights** come from `classes.csv`: each recognisable food is one or more CREA foods with usual
  grams (a dish such as lasagne lists its ingredients). The app shows them for the user to check.

## Data, and why these sets

| Set | What | Licence |
| --- | --- | --- |
| MyFoodRepo / AIcrowd Food Recognition 2022 | 41,700 meal photos, 498 foods | CC BY 4.0 |
| Nutrition5k (Google) | 3,500 overhead plate photos with weighed ingredients | CC BY 4.0 |
| Open Images V7 (Google) | photos labelled by people as a food we know and as "Food" or "Dish" | labels CC BY 4.0, photos CC BY 2.0 |
| COCO 2017 | 10 foods, boxed; only photos under CC BY, no known restriction or US Government | annotations CC BY 4.0 |
| Wikimedia Commons | photos of Italian dishes (arancini, tiramisù, risotto…) and of foods the other sets show too rarely, found by category in `classes.csv`; the licence is checked photo by photo | CC BY, CC0, public domain and, by default, CC BY-SA |

Not used, because their terms forbid or do not allow reuse in an app: Food-101, UEC Food,
ISIA Food-500, Food2K, UNIMIB2016, VireoFood; nor non-commercial or no-derivatives photos.
ShareAlike photos are used: the model files are then shared under CC BY-SA 4.0 (`LICENSE.md`,
written next to the model), with each photo's author and licence in `ATTRIBUTION.csv`. To keep the
model under plain CC BY, fetch with `--no-share-alike`. All sets used
are credited in the app's Terms of Service.

## Rebuilding

Needs Python 3.12 with the packages in `requirements.txt`, about
10 GB of disk and an hour on a laptop processor (no graphics card needed).

```sh
python3 tools/food-model/fetch_datasets.py ~/.cache/fit-os/food-model
python3 tools/food-model/fetch_commons.py ~/.cache/fit-os/food-model --list   # how many photos each class has
python3 tools/food-model/fetch_commons.py ~/.cache/fit-os/food-model          # downloads them (slow on purpose)
python3 tools/food-model/filter_commons.py ~/.cache/fit-os/food-model         # drops orchards, shops, packets…
python3 tools/food-model/train.py ~/.cache/fit-os/food-model
```

Commons photos are asked for one request a second, as Wikimedia asks; downloading them takes a while.
`filter_commons.py` is needed because a category such as "Raspberries" also holds fields and market stalls: SigLIP 2
(Google, Apache 2.0), a network that matches photos with words, runs on this computer and dropped a third of them.
DINOv2's description of each photo is kept in `descriptions.npz`, by photo, so a run describes only
the photos it has not seen: the first run takes about an hour and a half, later ones minutes.
`train.py` prints how often it is right on photos kept aside and stores the same numbers in
`food-classes.json` under `evaluation`; `public` counts only the public sets, the same photos every
time, so two models can be compared. Each export raises `version` by one, so phones fetch the new
model instead of a cached one.

## Weekly retraining with shared meal photos

People who say yes on the photo screen send a small copy of each photo they log, named
`<uuid>.<food>.<food>.jpg` after the foods they confirmed, to a private Supabase Storage bucket
(`supabase/migrations/20261128000000_photo_contributions.sql`). The bucket is only a waiting room:
Supabase's free plan holds 1 GB, so the photos are kept in the private GitHub repository
`fit-os-photos`. Every Monday `.github/workflows/retrain-food-model.yml`:

1. moves the photos at least seven days old from the bucket to `fit-os-photos`
   (`fetch_contributions.py`). The week is for looking through new ones in the Supabase dashboard
   (Storage, `photo-contributions`) and deleting any that should not be there. Each run's photos
   are one branch, `photos/<date and time>`, of one commit; branches older than three years are
   deleted, as the privacy policy promises;
2. stops when there are fewer than 50 new photos since the shipped model;
3. downloads the public photos' descriptions from the `food-model-data` release, so it needs
   neither the 10 GB of photos nor an hour of describing;
4. trains as above and commits the model only if `public` top-1 is no more than 0.5 points lower.

Shared photos are never cached, uploaded as artifacts or printed.

To delete one photo from the archive, push its branch again without it:

```sh
git clone --bare git@github.com:NickGhignatti/fit-os-photos.git && cd fit-os-photos.git
branch=photos/2026-11-30T0300 photo=<uuid>.pizza.jpg
tree=$(git ls-tree $branch | grep -vF "$photo" | git mktree)
git push --force origin "$(git commit-tree $tree -m 'shared meal photos'):refs/heads/$branch"
```

| Repository secret | What |
| --- | --- |
| `SUPABASE_URL` | the project URL, `https://<project>.supabase.co` |
| `SUPABASE_SECRET_KEY` | a secret key (Project Settings, API Keys); the app's public key cannot read the bucket |
| `PHOTOS_DEPLOY_KEY` | the private half of a read-write deploy key of `fit-os-photos` |

When the public sets or `classes.csv` change, rebuild the release, or the weekly run keeps the old
labels:

```sh
python3 tools/food-model/train.py ~/.cache/fit-os/food-model --public-set ~/.cache/fit-os/food-model/public-set
gh release upload food-model-data ~/.cache/fit-os/food-model/public-set/* --clobber
```
