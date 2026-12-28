# StudyFlow API on Vercel

## Project settings

Import the repository into Vercel with **Root Directory** set to `Backend` and
**Framework Preset** set to FastAPI. Leave the build and output settings at
their defaults. `app.py` exports the application and `.python-version` selects
Python 3.14. `pyproject.toml` explicitly selects `app:app` so Vercel does not
load `src/main.py` directly. The frontend is a separate Vercel project.

## Environment variables

Set these in the backend project's Vercel settings for Production. Configure
Preview separately, preferably with a separate Neon branch.

| Variable | Value |
| --- | --- |
| `DB_HOST` | Neon pooled host from Connect |
| `DB_PORT` | `5432` |
| `DB_USER` | Neon role |
| `DB_PASSWORD` | Neon password |
| `DB_NAME` | Neon database name |
| `DB_SSL` | `true` |
| `CORS_ORIGINS` | JSON array, e.g. `["https://your-frontend.vercel.app"]` |
| `AUTH_JWT__PRIVATE_KEY` | Full RSA private PEM key, stored as a secret |
| `AUTH_JWT__PUBLIC_KEY` | Matching public PEM key |
| `CRON_SECRET` | A long random secret for scheduled requests |

PEM values may contain real line breaks or literal `\n` sequences. Keep the
private key and database password out of Git. Generate a separate production
RSA key pair if one has not been provisioned. Existing local key generation
uses `python generate_jwt_keys.py` and refuses to overwrite existing files.
For Telegram, also set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` and
`TELEGRAM_WEBHOOK_SECRET` if using the integration.

## Scheduled notifications

`vercel.json` schedules `GET /internal/scheduled-jobs` every minute. Vercel
includes `Authorization: Bearer <CRON_SECRET>` when the secret is configured.
The endpoint rejects unauthenticated requests and uses a PostgreSQL advisory
lock to prevent overlapping runs. The local server still runs its own loop.

The legacy Vercel Cron Jobs configuration requires Pro or Enterprise for
per-minute schedules. Hobby permits at most daily cron jobs. For Hobby, remove
the `crons` entry before deploying and configure an external scheduler to send
the same authenticated GET every minute. Check the scheduler's secret handling
and usage limits. Vercel Schedules has separate limits. See the current
[Vercel scheduling documentation](https://vercel.com/docs/schedules).

## Verification

Open `/health` and `/docs` on the deployed API. Set the frontend's
`VITE_API_BASE_URL` to the API origin and rebuild the frontend. Check login,
an authenticated request and a scheduled notification. Apply Alembic migrations
separately against the intended database using a direct Neon connection.
Do not run migrations during function startup.
