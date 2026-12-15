# Cloudflare Deployment, Google Sign-In & Turnstile Setup

Emberloom runs as a single Cloudflare Worker with Static Assets, D1, R2, KV, Durable Objects (`PairRoom`), Turnstile, and Analytics Engine. Secrets are never stored in git or `wrangler.jsonc`.

## 1. Authenticate Cloudflare & Provision Resources

Create a Cloudflare API token with permissions for **Workers Scripts (Edit)**, **D1 (Edit)**, **Workers R2 Storage (Edit)**, **Workers KV Storage (Edit)**, **Turnstile (Edit)**, and **Account Analytics (Edit)**, then export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in your shell (or run `npx wrangler login`):

```sh
npm run cf:provision
```

This creates the preview, staging, and production D1 databases, R2 buckets, and KV namespaces, writes the non-secret resource IDs into `wrangler.jsonc`, and applies `migrations/0001_initial.sql` remotely.

## 2. Create Production Google OAuth Client & Turnstile Widget

- **Google Identity Services (OAuth 2.0 Web Client ID):**
  1. In Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID (**Web application**).
  2. Add your Worker origins (for example `https://emberloom.<subdomain>.workers.dev`) to **Authorized JavaScript origins**.
  3. Copy the public Client ID (not a secret) to set as `GOOGLE_CLIENT_ID`.
- **Cloudflare Turnstile (Managed widget):**
  1. Create a widget for your production hostname (`emberloom.<subdomain>.workers.dev` or custom domain).
  2. Store the **Secret Key** in Cloudflare Worker Secrets (never in git):

     ```sh
     npx wrangler secret put TURNSTILE_SECRET_KEY
     npx wrangler secret put SUB_SALT
     ```

  3. Save the public **Site Key** as `TURNSTILE_SITE_KEY` and the allowed production hostname as `TURNSTILE_HOSTNAMES`.

## 3. Configure GitHub Actions Secrets & Variables

Set the secrets and variables on `maximusmaximus/emberloom`:

```sh
gh secret set CLOUDFLARE_API_TOKEN --repo maximusmaximus/emberloom
gh secret set CLOUDFLARE_ACCOUNT_ID --repo maximusmaximus/emberloom

gh variable set PREVIEW_URL --body "https://emberloom-preview.<subdomain>.workers.dev" --repo maximusmaximus/emberloom
gh variable set STAGING_URL --body "https://emberloom-staging.<subdomain>.workers.dev" --repo maximusmaximus/emberloom
gh variable set PRODUCTION_URL --body "https://emberloom.<subdomain>.workers.dev" --repo maximusmaximus/emberloom
gh variable set GOOGLE_CLIENT_ID --body "<your-google-client-id>" --repo maximusmaximus/emberloom
gh variable set TURNSTILE_SITE_KEY --body "<your-turnstile-site-key>" --repo maximusmaximus/emberloom
gh variable set TURNSTILE_HOSTNAMES --body "emberloom.<subdomain>.workers.dev" --repo maximusmaximus/emberloom
```

## 4. Deploy & Verify Green Gate

Commit the updated `wrangler.jsonc` IDs and push to `main`:

- `ci.yml` deploys preview, applies preview D1 migrations, runs `npm run test:smoke` against `PREVIEW_URL` and `PAGES_URL`, and turns `gate` green.
- `deploy.yml` automatically promotes to staging (smoke tested) and production (enforcing `TURNSTILE_TEST_MODE=false` + `GOOGLE_CLIENT_ID` + smoke tested).
- Once green, update `maximusmaximus/duskloom` `BUILT.md` status from `Building` to `Live` with the live production URL and green CI run link.
