# Setting up Supabase, Google sign-in and Sync

The code is finished; these steps connect it to your own Google and Supabase accounts. None of the
values below go in the repository: the Google client secret lives only in the Supabase dashboard.

## 0. A Supabase project, and the app pointed at it

1. <https://supabase.com/dashboard> → **New project** (free plan, region `eu-central-1` or the
   closest to you). Keep the database password somewhere safe; the app never needs it.
2. **Project Settings → API Keys**: copy the **Project URL** and the **publishable** key
   (`sb_publishable_…`). Never use the secret key in the app.
3. Put both at the top of `web/vite.config.ts`. If `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are
   set as build variables in Cloudflare, change them there too: they win over the file.

   Every build after this has accounts and Sync on. To try another project on one
   computer only, use a `.env` instead (see `web/.env.example`).

## 1. Create the tables (Supabase)

Open **SQL Editor** and run these files from `supabase/migrations/`, one after the other, in this
order:

1. `20261017000000_transfers.sql`: an older way to send one item with a code; step 10 removes it.
2. `20261018000000_community.sql`: `delete_my_account()`, and the public plan library that step 9 removes.
3. `20261025000000_device_links.sql`: an older way to add a device; step 8 removes it.
4. `20261025000100_backfill_profiles.sql`: profiles for older accounts; step 9 removes them.
5. `20261116000000_abuse_limits.sql`: limits on both; steps 9 and 10 remove them.
6. `20261128000000_photo_contributions.sql`: the private bucket for meal photos people share.
7. `20261223000000_exercise_contributions.sql`: the exercises people share.
8. `20261224000000_sync.sql`: Sync (encrypted copies, at most 10 MB per account and 300 MB in all), and
   lower limits for what steps 9 and 10 remove.
9. `20261224000100_drop_community.sql`: removes the public plan library and public profiles.
10. `20261224000200_drop_transfers.sql`: removes sending with a code.

## 2. Google Cloud: the consent screen and the client

1. <https://console.cloud.google.com> → create a project (any name).
2. **APIs & Services → OAuth consent screen**
   - User type **External**.
   - App name `Tracker`, a support email, a developer contact email.
   - App home page `https://<your-site>/`, privacy policy `https://<your-site>/privacy`,
     terms `https://<your-site>/terms`.
   - **Scopes:** only `openid`, `email`, `profile` (the app needs nothing more; do not add others).
   - Leave **Publishing status = Testing** while you try it. Only the test users you list (up to
     100, add your own Google address) can sign in. Switch to **In production** when you launch.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**
   - Authorized JavaScript origins: `https://<your-site>` and, for local tests, `http://localhost:4173`.
   - Authorized redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`
     (`<project-ref>` is the code in your Supabase dashboard address).
   - Copy the **Client ID** and **Client secret**.

> **A domain you own may be needed to go public.** Google checks that the privacy and terms links are
> on a domain you have verified. A `*.workers.dev` address is shared, so it generally cannot be
> verified. Testing mode works with it; for a public launch, attach a custom domain (about 10 EUR a
> year) to the Worker in Cloudflare and use that address everywhere above.

## 3. Supabase: switch Google on

1. **Authentication → Providers → Google**: enable, paste the Client ID and Client secret, save.
2. **Authentication → URL Configuration**
   - **Site URL**: `https://<your-site>`
   - **Redirect URLs**: add `https://<your-site>/**` and `http://localhost:4173/**` (sign-in returns
     to Profile).

## 4. Try it

Open the site, go to **Profile → Settings → Account → Sign in with Google**, tick the agreement, and sign in.
You should come back to Profile showing your Google address.

Then try **Sync**: on the phone with your data, Profile → Settings → Account → Sync → Turn on Sync, and save
the recovery code. On the other device, sign in with the same Google account, open Sync, scan the code, and
everything arrives.

## Looking after accounts

- **Remove a user:** Supabase dashboard, Authentication → Users → delete. Their synced data goes with them.
- **Legal requests:** people write to the contact address in the Privacy Policy. Account deletion
  is self-service in the app (Profile → Settings → Account → Delete account).

## Before you call it public

- The Privacy Policy and Terms are in `web/src/ui/Legal.tsx`, written to match what the app does.
  Check the operator name, contact address and date at the top of that file.
- They are a good-faith draft, not legal advice. If you charge money, run ads, or operate as a
  business, you may also need to show a postal address and tax details, and a lawyer should review
  the texts.
- Review the retention and third-party sections if you add analytics, a new provider, or new data.
