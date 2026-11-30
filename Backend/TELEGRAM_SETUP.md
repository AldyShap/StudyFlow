# Telegram integration setup

StudyFlow uses its existing notification records and scheduler. Telegram sends are queued in `notification_deliveries`, so an in-app notification remains available when Telegram is offline. Delivery retries use exponential backoff and stop after six attempts.

## Backend environment

Set these values in the backend environment (never in the frontend):

```dotenv
TELEGRAM_BOT_TOKEN=<token from BotFather>
TELEGRAM_BOT_USERNAME=<bot username without @>
TELEGRAM_WEBHOOK_SECRET=<random secret, 32+ characters>
```

`TELEGRAM_WEB_APP_URL` is optional and currently reserved for a future bot settings link. `tzdata` is included so IANA timezone support also works on Windows hosts.

## Deploy

1. Install backend dependencies with `pip install -r requirements.txt`.
2. Apply the migration from the `Backend` directory: `alembic upgrade head`.
3. Deploy the API behind HTTPS and make `/notifications/telegram/webhook` reachable by Telegram.
4. Register that HTTPS URL with Telegram's `setWebhook` method, passing the same `TELEGRAM_WEBHOOK_SECRET` as `secret_token`. Keep the bot token and webhook secret in the deployment secret store; do not put them in a URL, frontend environment file, or command history.
5. In StudyFlow Settings, create a one-time connection link and open it in Telegram. A link expires after 10 minutes.

This integration uses webhooks only; the backend does not start a polling process. No real webhook registration or Telegram message is performed by automated tests.

## Bot commands

- `/today` — linked user's open tasks due today in their configured timezone.
- `/upcoming` — linked user's task and project deadlines in the next seven days.
- `/overdue` — linked user's overdue open tasks.
- `/summary` — today's task count, overdue task count, and active project count.
- `/settings` — current notification switches and where to change them.
- `/help` — command list.

## Timezone behavior

Task and project deadlines are currently stored as timezone-naive local wall-clock values. This change keeps that storage convention and interprets them using the user's IANA timezone in reminder and daily-summary calculations. New installations default to UTC. Existing records cannot reveal the timezone in which their wall-clock time was originally entered; users should set their timezone in Settings and review deadlines created under a different timezone assumption.
