# Tracker (fit-os)

A workout and diet tracker that keeps its data on the device and works offline. It is a web app you
can install (PWA), built with React, TypeScript and Vite in `web/`.

## Start on a new computer

Needs git and [mise](https://mise.jdx.dev), which installs the right Node version.

```sh
git clone git@github.com:NickGhignatti/fit-os.git && cd fit-os
mise trust
mise run setup
mise run dev
```

No keys to fill in: the public Supabase values are in `web/vite.config.ts`. **The local app talks to
the production Supabase project.** To use another one, see `web/.env.example`.

Before committing:

```sh
cd web
mise exec -- npm test
mise exec -- npm run typecheck
```

## Languages

English and Italian, chosen in Settings. Every text people see is in both `web/src/i18n/en.json` and
`web/src/i18n/it.json`, and is shown with `t('area.key')`. A test fails when one of them lacks a text.
Stored data is not translated: the usual meals are saved as `Breakfast`, `Lunch`, `Snack` and `Dinner`,
and only shown in the language in use.

## How it runs

```mermaid
flowchart LR
  push[Push to master] --> build[Cloudflare: test and build] --> site[Static site]
  site --> supabase[Supabase: accounts, sync, sending]
  photos[Shared meal photos in Supabase] --> retrain[GitHub Actions, weekly: retrain] --> push
```

| Where | What is set there |
| --- | --- |
| Cloudflare, Workers Builds of `fit-os` | root `/web`; build `npm ci && npm test && npm run build`; deploy `npx wrangler deploy`; optional build variables `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `USDA_API_KEY` |
| GitHub, repository secrets | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `PHOTOS_DEPLOY_KEY`, only for the weekly retraining |
| Supabase | the tables in `supabase/migrations`, applied by hand, and Google sign-in |

A new computer needs none of these again.

## When something is down

- **Accounts, Sync or sending fail, or the retraining says `Name or service not known`:** the free
  Supabase project may be paused for inactivity. Restore it from the Supabase dashboard.
- **A deploy is missing:** read the log under Workers Builds in the Cloudflare dashboard. A failing
  test stops the deploy, and the previous version stays online.

## More

- [Supabase and Google sign-in](docs/google-sign-in-setup.md)
- [How Sync works](docs/sync.md)
- [Photo food recogniser](tools/food-model/README.md)
- [Licence](LICENSE) and [third-party material](NOTICE)
