# Ortus AI Caller

Web app version of the "Simple Automated Calling" Google Sheet. A GD fills in the event
details, uploads their invite list (CSV), and "Alex" (a Vapi voice assistant) calls each lead
to follow up on the invitation. Voicemail / No Answer leads get an automatic SMS via Twilio.

## Flow

1. **New campaign**: event fields + CSV (`First Name`, `First Phone`, `Email`; phones need a country code).
2. **Start calling**: pick assistant, calling timezone, calls at once, and the follow-up SMS.
3. The dispatcher places calls through Vapi. Each call's end-of-call report comes back to
   `/api/vapi/webhook` (the webhook URL is set per call, so the sheet engine is unaffected).
   Status, summary, transcript, lead quality and cost are stored, then the next lead is dialled.
4. **Retry round**: re-calls Voicemail / No Answer leads (defaults to the "FU – NO VM" assistant).
5. A cron job runs every minute: it resolves calls whose webhook never arrived, refills
   concurrency slots, resumes once the calling window opens, and pulls SMS replies from Twilio.

## Safety limits

- Calls only Mon–Fri 8:00–21:00 in the chosen timezone
- $100/day Vapi budget, measured across the whole Vapi account (so it includes the sheet engine)
- SMS: Twilio rejects (63038) past 500 accepted messages account-wide in a rolling 24h.
  The app stops at `SMS_APP_LIMIT` (default 450) counted the same way, queues anything over
  it, and retries from the cron. No repeat SMS to a number within 2 days.
- 250 calls per run; max 5 concurrent calls
- Account/config errors (bad key, Vapi 402/429/5xx) pause the campaign instead of failing leads

## Environment

| Var | Notes |
| --- | --- |
| `DATABASE_URL` | Neon (Vercel Marketplace), set automatically |
| `AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Auth.js Google sign-in |
| `ALLOWED_DOMAINS` | `ortusclub.com,ortus.solutions` |
| `APP_URL` | Public base URL, used to build the Vapi webhook URL |
| `VAPI_API_KEY`, `VAPI_PHONE_NUMBER_ID` | Private Vapi key; phone number `+1 617 600 0320` |
| `VAPI_WEBHOOK_SECRET` | Shared secret on the webhook URL/header |
| `TWILIO_ACCOUNT_SID`, `TWILIO_FROM_NUMBER` + either `TWILIO_API_KEY_SID`/`TWILIO_API_KEY_SECRET` (preferred) or `TWILIO_AUTH_TOKEN` | Follow-up SMS |
| `CRON_SECRET` | Vercel Cron auth |
| `MAILER_URL`, `MAILER_SECRET` | Apps Script mail relay (~/Documents/ai-caller-mailer.gs) for reply notifications |
| `DAILY_BUDGET_USD` | Optional, default 100 |

## Development

```bash
vercel env pull .env.local
npm run db:migrate   # applies db/schema.sql (idempotent)
npm run dev
```
