# RevPilot — Stripe Revenue Audit

A lead-capture and conversion service for SaaS businesses. Users complete a free 2-minute Stripe billing self-assessment, receive a personalised leak-risk score, and can book a full revenue audit for $1,200.

---

## How it works

1. Visitor lands on `index.html` (marketing page)
2. Takes the free assessment on `assessment.html` (7 questions, ~2 min)
3. Gets an instant **risk score (0–18)** and estimated **recoverable MRR**
4. Clicks through to Stripe Checkout ($1,200 one-time)
5. Payment triggers a customer onboarding email and an admin notification

---

## Prerequisites

- **Node.js 22.5+** — the server uses `--experimental-sqlite` (built-in, no extra DB install needed)
- A **Stripe account** (test or live keys)
- An **SMTP provider** such as [Postmark](https://postmarkapp.com), [Resend](https://resend.com), or [SendGrid](https://sendgrid.com) *(optional — emails are silently disabled if SMTP is not configured)*

---

## Setup

```bash
git clone <repo-url>
cd stripe-audit
npm install
cp .env.example .env   # then fill in your values
```

### Environment variables

See `.env.example` for all variables. The minimum set to run locally:

| Variable | Required | Description |
|---|---|---|
| `PORT` | No | HTTP port (default: `3000`) |
| `STRIPE_SECRET_KEY` | Yes | `sk_test_…` or `sk_live_…` from the Stripe dashboard |
| `STRIPE_WEBHOOK_SECRET` | Yes | `whsec_…` — see Stripe setup below |
| `ADMIN_TOKEN` | Yes | Random secret for `/api/admin/*` endpoints |
| `ADMIN_EMAIL` | Yes | Address to receive new-lead and payment notifications |
| `SMTP_HOST` | No | SMTP hostname — emails disabled when absent |
| `SMTP_PORT` | No | Default `587` |
| `SMTP_SECURE` | No | `true` for port 465, `false` otherwise |
| `SMTP_USER` | No | SMTP username / API token |
| `SMTP_PASS` | No | SMTP password / API token |
| `EMAIL_FROM` | No | `From` address (default: `RevPilot <support@revpilot.net>`) |
| `DB_PATH` | No | SQLite file path (default: `data/revpilot.db`); use `:memory:` for tests |

Generate a secure `ADMIN_TOKEN`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Running

```bash
# Development (restarts on file changes)
npm run dev

# Production
npm start
```

The server starts on `http://localhost:3000` (or `$PORT`).

---

## Stripe setup

### Local development

Install the [Stripe CLI](https://stripe.com/docs/stripe-cli) and forward webhooks to the local server:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

Copy the printed `whsec_…` value into `.env` as `STRIPE_WEBHOOK_SECRET`.

Trigger a test payment:

```bash
stripe trigger checkout.session.completed
```

### Production

1. In the Stripe dashboard → **Developers → Webhooks → Add endpoint**
2. URL: `https://your-domain.com/api/stripe/webhook`
3. Event: `checkout.session.completed`
4. Copy the signing secret (`whsec_…`) into your production env as `STRIPE_WEBHOOK_SECRET`

---

## Admin API

All admin endpoints require:

```
Authorization: Bearer <ADMIN_TOKEN>
```

### `GET /api/admin/leads`

Returns all assessment submissions.

```json
{
  "count": 12,
  "leads": [
    {
      "id": 1,
      "email": "founder@example.com",
      "mrr_band": 2,
      "risk_score": 13,
      "risk_label": "medium",
      "score_dunning": 3,
      "score_pricing": 2,
      ...
      "created_at": "2025-01-15T10:30:00Z"
    }
  ]
}
```

### `GET /api/admin/payments`

Returns all confirmed Stripe payments.

```json
{
  "count": 3,
  "payments": [
    {
      "id": 1,
      "stripe_event_id": "evt_…",
      "stripe_session_id": "cs_…",
      "customer_email": "founder@example.com",
      "amount_total": 120000,
      "currency": "usd",
      "created_at": "2025-01-15T11:00:00Z"
    }
  ]
}
```

---

## Tests

```bash
npm test
```

Requires Node.js 22+ (same as production). Tests use an in-memory SQLite database and do not touch your `.env` or `data/` directory.

Test coverage:

- **Scoring unit tests** (`test/scoring.test.js`) — `getEstimate`, `fmtCurrency`, `getTopRecommendations`
- **API integration tests** (`test/api.test.js`) — assessment endpoint validation, admin auth, Stripe webhook signature verification and idempotency

---

## Architecture

```
/
├── server.js            Express server, routes, DB, email
├── lib/
│   └── scoring.js       Pure scoring logic (MRR bands, risk labels, recommendations)
├── test/
│   ├── scoring.test.js  Unit tests
│   └── api.test.js      Integration tests (supertest)
├── data/
│   └── revpilot.db      SQLite database (git-ignored)
├── index.html           Landing page
├── assessment.html      Free 2-minute assessment form
└── success.html         Post-booking confirmation
```

### Data flow

```
assessment.html  →  POST /api/assessment  →  leads table  →  results email
                                                           →  admin notification

Stripe Checkout  →  POST /api/stripe/webhook  →  payments table  →  onboarding email
                                                                  →  admin notification
```

---

## Deployment

The server is a standard Node.js HTTP process. Any platform that runs Node 22+ works (Railway, Render, Fly.io, a plain VPS, etc.).

Key points:

- Serve behind **nginx** or a cloud load balancer that terminates TLS — the app itself has no HTTPS logic
- Set all environment variables in your host's secret/config store (never commit `.env`)
- The `data/` directory must be **persistent** (not ephemeral) so the SQLite database survives deploys
- Stripe webhook endpoint must be publicly reachable over HTTPS
