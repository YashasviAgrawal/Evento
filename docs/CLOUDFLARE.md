# Deploy Evento on Cloudflare

Use branch `deploy/cloudflare`. The Next.js frontend runs as the `evento-web` Worker
in `web`, built with OpenNext. It uses the external API at `https://api.tixit.in/api/v1`.
For normal releases, follow [Frontend build variables](#frontend-build-variables)
and [Deploy](#deploy). The `evento-api` Worker is optional and deployed separately.
These commands never run migrations, seed data, reset the database, or start the
Node server's background scheduler. Use the existing PostgreSQL schema and data.
Cloudflare builds also skip blog detail pre-rendering because those API requests
increment view counters. Articles are rendered when requested after deployment.

## Account access

For deployment from this Codex environment, supply `CLOUDFLARE_API_TOKEN` through
its secure environment settings and `CLOUDFLARE_ACCOUNT_ID` as a variable. Use a
Cloudflare API token scoped to your account with Workers Scripts Edit and Account
Settings Read permissions. Never paste tokens into chat or commit them. No DNS
permission is needed for the initial `workers.dev` URLs.

The Codex environment needs network access to `api.cloudflare.com` and your
deployed `workers.dev` hostnames. The saved environment draft includes those
destinations and the deployment credential requirements. Saving a draft does
not inject credentials into a running task.

## Backend variables and secrets

In Cloudflare open **Workers & Pages → evento-api → Settings → Variables and
Secrets**. Use **Secret** for sensitive values, save, and deploy the changes.
The API returns HTTP 503 until all five required secrets are set. Deploy the
secrets together to activate it. The frontend loads the home feed at request
time, so the next visit can pick up the newly configured API.

This branch sets the API origin to `https://evento-api.yashasvibansal03.workers.dev`
and the web origin to `https://evento-web.yashasvibansal03.workers.dev` in
`server/wrangler.jsonc`. If moving to custom domains, update the three origin
settings there and rebuild with the new public frontend variables.

| Names | Cloudflare type | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Secret | Existing PostgreSQL URL. The database must accept connections from Workers and already contain this app's schema. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CMS_JWT_ACCESS_SECRET`, `QR_SECRET` | Secret | Use the current production values to preserve existing sessions and ticket signatures. For a first deployment, create separate random values securely. |
| `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Secret | Required with the cloud name for durable image and private KYC document uploads. |
| `CLOUDINARY_CLOUD_NAME` | Text | Existing Cloudinary cloud name. |
| `API_BASE_URL` | Text | Backend HTTPS origin, without `/api/v1`. |
| `WEB_BASE_URL` | Text | Frontend HTTPS origin. |
| `CORS_ORIGINS` | Text | Exact frontend origin, or comma-separated allowed origins. Avoid `*`. |
| `DATABASE_CA_CERT` | Secret, if needed | PEM certificate chain for a private database CA. Publicly trusted certificates need no extra CA. |
| `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Secret | Existing payment credentials when enabling payments. |
| `RAZORPAY_KEY_ID` | Text | Payment key ID, used with the key secret. |
| `RESEND_API_KEY` | Secret | Existing Resend credential when enabling email. |
| `MAIL_FROM`, `ADMIN_NOTIFY_EMAIL` | Text | Verified sender and optional administrator recipient. |
| `GOOGLE_CLIENT_ID` | Text | Existing Google OAuth web client ID, if Google login is used. |

The Wrangler configuration supplies `NODE_ENV=production`, `DATABASE_SSL=true`,
`PG_POOL_MAX=2`, `UPLOAD_DIR=/tmp/uploads`, `REQUIRE_DURABLE_UPLOADS=true`,
`HTTP_COMPRESSION=false`, and `OTP_DEV_ECHO=false`. TLS certificate verification
remains enabled. Do not use `sslmode=no-verify` in the database URL.

Cloudflare's temporary filesystem cannot retain uploads. Missing Cloudinary
configuration causes uploads to fail explicitly. Existing files stored on an
old server's disk are not copied by this deployment. Existing Cloudinary files
continue to use their stored URLs and keys.

Production payment routes return HTTP 503 when Razorpay credentials are absent.
Email uses console delivery when Resend is absent. Supply the live integration
credentials before accepting payments or relying on customer email.

## Frontend build variables

Frontend values must be set before building. In Cloudflare's Git-connected Worker,
open **Settings → Builds → Variables and secrets** and add these as build variables.
Runtime settings alone cannot change a value compiled into a Next.js browser bundle.

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://api.tixit.in/api/v1` |
| `NEXT_PUBLIC_SITE_URL` | `https://evento-web.yashasvibansal03.workers.dev` |
| `NEXT_PUBLIC_SITE_NAME` | `Tixit`, or your preferred brand |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | The matching payment key ID, when enabled |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | The matching Google client ID, when enabled |

Every `NEXT_PUBLIC_` value is visible to visitors. Keep the database password,
JWT/QR signing secrets, API tokens, payment key secret, and mail/storage secrets
in the backend's encrypted runtime secrets. The frontend does not need them.

For CLI deployment, export the same public variables in the build shell. The
frontend build rejects missing URLs, localhost URLs, and URLs containing credentials.

## Deploy

Run these commands from the repository root with Node 22.19 or newer.
Cloudflare builds route browser API calls through the frontend's own
`/api/v1` endpoint. The Worker forwards them to `NEXT_PUBLIC_API_URL`.
Use the external API URL here to avoid a loop. This lets the browser use
the same origin for sign-in, the refresh cookie, and authenticated requests.
Server-rendered pages contact the external API directly.

```sh
export NEXT_PUBLIC_API_URL=https://api.tixit.in/api/v1
export NEXT_PUBLIC_SITE_URL=https://evento-web.yashasvibansal03.workers.dev
npm --prefix web ci
node --test web/tests/api-proxy.test.mjs
npm --prefix web run cf:build
npm --prefix web run cf:deploy
```

The organizer form, sitemap, RSS feed, and blog category pages load data on demand
so the build environment does not need network access to the external API.

The deployment commands use `--keep-vars` to preserve dashboard variables.
Wrangler also retains encrypted runtime secrets. Build commands only produce
artifacts. Backend `cf:build` uses Wrangler's dry run.

For Cloudflare Workers Builds connected to GitHub, use the frontend settings below
and production branch `deploy/cloudflare`. Only use the backend column if you
intend to deploy a separate API Worker.
Both project directories pin Node 24.22.3 in `.node-version` for the build tools.

| Setting | Backend | Frontend |
| --- | --- | --- |
| Root directory | `server` | `web` |
| Build command | `npm run typecheck && npm run cf:build` | `npm run cf:build` |
| Deploy command | `npm run cf:deploy` | `npm run cf:deploy` |

After adding runtime variables or changing frontend build variables, redeploy the
affected Worker. Register the backend's `/api/v1/payments/webhook` URL in Razorpay
and the frontend origin in Google OAuth when those integrations are enabled.

## Read-only verification

Set `API_ORIGIN` and `WEB_ORIGIN` to the deployed HTTPS origins, then run

```sh
curl --fail --compressed "$API_ORIGIN/health"
curl --fail --compressed "$API_ORIGIN/api/v1/events"
curl --fail --compressed "$WEB_ORIGIN/events"
```

Verify `database=up`, a successful events response, and event titles rendered by
the frontend. Event and blog detail endpoints update view counters. Avoid those
endpoints during verification. Do not test signup, checkout, login, uploads, scanning, or admin
actions while operating under the instruction to make no database changes.
The existing integration test suites also write to PostgreSQL, so leave them unrun.

Database-free checks can run from `server` with

```sh
npx vitest run src/db/pool.test.ts src/modules/bookings/pricing.test.ts src/utils/signing.test.ts src/modules/tickets/ticket.pdf.test.ts
```

Workers use a separate database pool per request. This deployment has no scheduled
trigger, so hold cleanup, event completion, reminders, and OTP/registration cleanup
are inactive. Enabling those jobs later requires authorization for their database
writes and a separate scheduling change. Existing Express rate limits remain
per isolate. For enforcement across instances, configure shared rate limiting
before relying on global account or IP quotas.

OpenNext currently uses its default cache implementation without extra R2, KV,
or database resources. Cloudflare Images is optional. Without that binding, the
adapter returns original images instead of optimized variants.

## Custom hostname with DNS at One.com

Keep the existing nameservers for `tixit.in`. The Pages project `tixit-app`
has `app.tixit.in` registered as an external custom domain. At One.com, set
a single CNAME named `app` to `tixit-app.pages.dev` with the default TTL.
Check for an existing record at that name before adding it. Leave the apex,
API and email records alone.

Pages handles HTTPS and passes the original request to `evento-web` through
the `FRONTEND` service binding. The application and API proxy stay in the
Worker. Only redeploy Pages when its forwarding code or configuration changes.
From the repository root with the web dependencies installed, run

```sh
cd cloudflare-pages
../web/node_modules/.bin/wrangler pages deploy --project-name tixit-app --branch deploy/cloudflare
```

After Pages reports the domain active, check HTTPS and the login page.
Use `NEXT_PUBLIC_SITE_URL=https://app.tixit.in` when rebuilding the frontend
Worker so canonical links and the sitemap use this hostname.
