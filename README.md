# APIverse

A catalog of public APIs with live health and release tracking. APIverse checks every API on a schedule, reads its official status page and SDK releases, and alerts you when something you depend on goes down or ships a breaking change.

- **Discover**: 4,000+ APIs (a hand-picked core plus imports from APIs.guru and public-apis), most popular first, about 490 of them health-checked, paged, with name suggestions while you type and search in plain words (AI-ranked, keyword fallback).
- **API pages**: overview and pricing, 30-day health with DNS/TLS/TTFB timings, TLS certificate expiry, incidents, SDK releases, endpoints and reviews.
- **Observatory**: health of every monitored API at a glance, paged, with open incidents.
- **Radar**: SDK releases across the catalog, flagged as breaking or deprecation, with email alerts and a weekly digest.
- **Alerts**: one 09:00 summary email (local time) for the APIs you follow, optional instant emails for confirmed outages, and webhooks (Slack, Discord or any https URL) for every incident and breaking release.
- **Compose**: describe a workflow, get a pipeline of catalog APIs and a runnable Node.js script; save and reorder steps.
- **Playground**: send real HTTP requests through a server-side proxy (SSRF-protected, rate-limited).
- **Dashboard**: saved APIs, activity on them, alert settings, pipelines and recent searches.

Everything shown is real data from the monitor or from users. There is no sample data.

---

## Architecture

```
            ┌──────────────────────────┐        ┌──────────────────────────────┐
 browser ──▶│ Next.js app (Render)     │        │ Monitor (monitor/)           │
            │ pages + /api routes      │        │ GitHub Actions cron, or a    │
            └────────────┬─────────────┘        │ long-running Node service    │
                         │                      └──────┬───────────────┬───────┘
                         ▼                             │               │
            ┌──────────────────────────┐               │   probes APIs, reads status
            │ Postgres + pgvector      │◀──────────────┘   pages and GitHub release
            │ (Supabase)               │                   feeds, sends email/webhooks
            └──────────────────────────┘
```

The web app only reads what the monitor writes, so pages stay fast and the checks keep running when nobody is on the site.

### The monitor

`monitor/` is a small Node.js service with these jobs:

| Job | What it does | Schedule (GitHub Actions) |
| --- | --- | --- |
| `sync` | Writes the probe URL, status page and SDK feeds from `monitor/sources.js` onto each API, and embeds new catalog entries for search (`embeddings`, also runnable alone; `--force` re-embeds all) | every 6 h |
| `health` | Probes each monitored API when it is due (DNS, connect, TLS, TTFB, certificate), reads its Statuspage `summary.json` filtered to relevant components, records a `HealthLog`, opens/resolves `Incident`s, rolls logs up into `HealthDaily` and recomputes uptime and p95 | every 15 min |
| `changelog` | Reads GitHub `releases.atom` of official SDKs, skips pre-releases, classifies breaking / deprecation / other, writes AI summaries when a model is configured | every 6 h |
| `alerts` | Instant emails only for outages confirmed for `ALERT_CONFIRM_MINUTES` (default 10), only to users who turned them on, at most one per API per 6 h and 5 a day; recovery emails only to those who got the outage email. Webhooks get every confirmed incident, recovery and breaking release. `AlertDelivery` de-duplicates | after health and changelog |
| `morning` | One summary email per person between 09:00 and 12:00 in their time zone: followed APIs (status, 24 h uptime, incidents, releases) and big outages among the 150 most popular APIs. `--dry-run` previews, `--force` ignores the hour | every 15 min |
| `digest` / `cleanup` | Weekly email digest; prunes raw logs after `HEALTHLOG_RETENTION_DAYS` (default 7) and daily rollups after 400 days | weekly / daily |
| `import` | Adds new APIs from [APIs.guru](https://apis.guru) (OpenAPI specs) and [public-apis](https://github.com/public-apis/public-apis); duplicates of existing names are skipped and document titles are turned into product names | weekly |
| `rank` | Orders the catalog by popularity (traffic rank of the provider's domain from `data/domain-ranks.json`, built by `scripts/build-domain-ranks.mjs`) and picks what is monitored. An imported API only gets a slot if its address answers in under 3 s; one that does not gives its slot to the next. Unmonitored APIs are still checked once someone saves or follows them | daily |

**Free-tier capacity:** hand-picked APIs and the 150 most popular imported ones (`MONITOR_TOP`) are checked every 15 minutes, the next 250 (`MONITOR_SECOND`) hourly: about 490 APIs and 29,000 checks a day. Raw checks are kept 7 days and summed into one `HealthDaily` row per API per day, so the database levels off around 150–200 MB, inside Supabase's free 500 MB. Emails are capped at `EMAIL_DAILY_CAP` (default 400) a day, under Gmail's limit of about 500.

**AI providers:** tried in order Gemini → Groq → Mistral → Gemma → Ollama. Each provider walks its own model list, because free quotas are counted per model (`GEMINI_MODELS`, `GROQ_MODELS`, `MISTRAL_MODELS`, `GEMMA_MODELS`, comma-separated). A provider whose models are all rate-limited is skipped for 5 minutes. Gemma (open weights) runs on the Gemini key; Mistral needs its own free key. When every provider fails, search falls back to keywords and nothing invented is shown.

Search embeds catalog entries once (Gemini, 1536 dimensions, stored in `Api.embedding` with pgvector); a search costs one embedding request for the query and is ranked in Postgres, which keeps it inside Gemini's free tier. Groq ranks results if Gemini is unavailable, and keyword matching is the last fallback. Each run embeds at most `EMBED_MAX_PER_RUN` entries (default 200), so a large import is embedded over a few days within the free daily limit; until then those entries are found by name and keywords.

Endpoints come from the provider's OpenAPI spec when the catalog links one (read once, then stored), and from an AI draft, labelled as such, otherwise.

**Email tracking:** alert emails carry a 1×1 image and a tracked link (`/api/email/o/<id>`, `/api/email/c/<id>`), so `/admin/emails` shows sent, failed, opened and clicked per email. Set `ADMIN_EMAILS` to the accounts allowed to see it. Opens are approximate (image blocking, Apple Mail privacy); clicks are exact.

Every run is recorded in `MonitorRun`, which also powers the site's own status page (`/status`).

Why Node and not a separate Python/FastAPI service: the monitor shares the Prisma schema and the AI gateway with the app, so it reuses them directly, and it runs for free on GitHub Actions (public repo) with no extra server to host.

Run it:

```bash
npm run monitor:run -- all          # sync, health, changelog, alerts once, then exit
npm run monitor:run -- health       # a single job
npm run monitor                     # long-running service on :4100 with its own scheduler
```

The service exposes `GET /healthz`, `GET /status` and `POST /jobs/:name` (needs `Authorization: Bearer $MONITOR_SECRET`).

**Adding an API to monitoring:** add its slug to `monitor/sources.js` with a `probe` URL, a Statuspage `status` URL if it has one (`components` narrows a shared page to the relevant parts) and its SDK `repo`s, then run the `sync` job.

---

## Running locally

### Prerequisites
- Node.js 22.9+ (the monitor scripts use `--env-file-if-exists`)
- A Supabase project, or no database at all (see "Local database" below)
- Optional: free API keys for Gemini and/or Groq for AI search and Compose

### Setup

```bash
git clone https://github.com/Alok1725/APIverse.git
cd APIverse
npm install
cp .env.example .env.local      # then fill in the values
npx prisma db push              # create tables
node prisma/seed.js             # load the API catalog (no fake stats)
npm run monitor:run -- import   # optional: add ~4,000 APIs from public directories
npm run monitor:run -- all      # first real health check and release scan
npm run dev
```

Open http://localhost:3000.

### Local database (no Supabase needed)

```bash
npm run db:local    # Postgres with pgvector in-process (PGlite) on 127.0.0.1:54329, data in .pglite/
```

Then point `DATABASE_URL` and `DIRECT_URL` at
`postgresql://postgres:postgres@127.0.0.1:54329/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`.

All environment variables are documented in [.env.example](.env.example).

---

## Deployment

**Web app (Render):** set the variables from `.env.example`. Use the pooled Supabase connection (port 6543) for `DATABASE_URL`.

**Monitor (GitHub Actions):** `.github/workflows/monitor.yml` runs the jobs on a schedule. Add these repository secrets: `DATABASE_URL`, `DIRECT_URL`, and optionally `GEMINI_API_KEY`, `GROQ_API_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` (or `RESEND_API_KEY`, `ALERT_FROM_EMAIL`), `APP_URL`. Jobs can also be started by hand from the Actions tab.

**Email:** the simplest free option is Gmail: turn on 2-Step Verification, create an app password at myaccount.google.com/apppasswords, and set `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a few hundred emails a day, any recipient, no domain needed). Otherwise set `RESEND_API_KEY`; Resend reaches people other than the account owner only from a verified domain. Without either, alerts still go to webhooks.

---

## Security notes

- Passwords are hashed with scrypt; accounts created before passwords were stored must sign up again or use GitHub/Google.
- The Playground proxy resolves DNS and refuses private, loopback, link-local and metadata addresses, and does not follow redirects.
- Rate limits: search 60/h per IP, sign-up 10/h per IP, contact 5/h per IP, Compose 25/day and Playground 200/day per account.
- Webhook URLs must be public `https://` addresses.

---

## Project structure

```
app/
  (auth)/            sign in, sign up
  (main)/            discover, observatory, radar, compose, playground, dashboard, docs, status …
  api/               route handlers (catalog, health, changelog, alerts, compose, proxy …)
components/
  layout/            Navbar, Footer
  ui/                ApiLogo, StatusBadge, UptimeBars, Icon …
lib/
  ai/                AI gateway (Gemini → Groq → Ollama)
  catalog.js         shared queries and the API card shape
  rateLimit.js       Redis-backed limits
monitor/
  jobs/              health, changelog, alerts, maintenance
  lib/               probe, statuspage, feeds, classify, notify
  sources.js         probe URL, status page and SDK repos per API
prisma/              schema and catalog seed
scripts/             local database, one-off data cleanup
.github/workflows/   monitor schedule
```

---

## Author

Built by [Alok1725](https://github.com/Alok1725) · Follow on [X](https://x.com/Eren17Alok)
