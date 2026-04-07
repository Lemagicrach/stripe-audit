'use strict';

// Configure test environment before loading the server
process.env.DB_PATH               = ':memory:';
process.env.ADMIN_TOKEN           = 'test_admin_token_abc123';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_testsecret1234567890abcdef';
process.env.RATE_LIMIT_MAX        = '100'; // prevent rate-limiting during tests
// Leave SMTP_HOST unset so emails are disabled silently during tests

const { describe, it, before } = require('node:test');
const assert  = require('node:assert/strict');
const crypto  = require('node:crypto');
const request = require('supertest');

const { app } = require('../server');

// ── Helpers ───────────────────────────────────────────────────────────────────

function stripeSignatureHeader(payload, secret) {
  const timestamp     = Math.floor(Date.now() / 1000);
  const signedPayload = `${timestamp}.${payload}`;
  const sig           = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

const VALID_BODY = {
  email:     'tester@example.com',
  mrr:       2,
  dunning:   3,
  pricing:   2,
  churn:     3,
  expansion: 0,
  trial:     2,
  alerts:    0,
};

// ── POST /api/assessment ──────────────────────────────────────────────────────

describe('POST /api/assessment', () => {
  it('returns 400 when email is missing', async () => {
    const { email: _e, ...body } = VALID_BODY;
    const res = await request(app).post('/api/assessment').send(body);
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  });

  it('returns 400 for an invalid email', async () => {
    const res = await request(app).post('/api/assessment').send({ ...VALID_BODY, email: 'not-an-email' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /email/i);
  });

  it('returns 400 when mrr is out of range', async () => {
    const res = await request(app).post('/api/assessment').send({ ...VALID_BODY, mrr: 5 });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /mrr/i);
  });

  it('returns 400 when a score value is invalid (not 0/2/3)', async () => {
    const res = await request(app).post('/api/assessment').send({ ...VALID_BODY, dunning: 1 });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /dunning/i);
  });

  it('returns 200 with risk_score and risk_label on valid submission', async () => {
    const res = await request(app).post('/api/assessment').send(VALID_BODY);
    assert.equal(res.status, 200);
    assert.ok('risk_score' in res.body);
    assert.ok('risk_label' in res.body);
    assert.ok(res.body.ok === true);
  });

  it('calculates the correct risk_score (sum of individual scores)', async () => {
    const res = await request(app).post('/api/assessment').send(VALID_BODY);
    // dunning(3) + pricing(2) + churn(3) + expansion(0) + trial(2) + alerts(0) = 10
    assert.equal(res.body.risk_score, 10);
    assert.equal(res.body.risk_label, 'medium');
  });

  it('labels score ≥ 14 as high risk', async () => {
    const body = { ...VALID_BODY, dunning: 3, pricing: 3, churn: 3, expansion: 3, trial: 3, alerts: 0 };
    const res  = await request(app).post('/api/assessment').send(body);
    assert.equal(res.body.risk_label, 'high'); // 3+3+3+3+3+0 = 15
  });

  it('labels score < 8 as low risk', async () => {
    const body = { ...VALID_BODY, dunning: 0, pricing: 0, churn: 0, expansion: 0, trial: 0, alerts: 0 };
    const res  = await request(app).post('/api/assessment').send(body);
    assert.equal(res.body.risk_label, 'low');
    assert.equal(res.body.risk_score, 0);
  });
});

// ── GET /api/admin/leads ──────────────────────────────────────────────────────

describe('GET /api/admin/leads', () => {
  before(async () => {
    // Seed one lead
    await request(app).post('/api/assessment').send(VALID_BODY);
  });

  it('returns 401 with no Authorization header', async () => {
    const res = await request(app).get('/api/admin/leads');
    assert.equal(res.status, 401);
  });

  it('returns 401 with wrong token', async () => {
    const res = await request(app).get('/api/admin/leads').set('Authorization', 'Bearer wrong_token');
    assert.equal(res.status, 401);
  });

  it('returns 200 with leads array using correct token', async () => {
    const res = await request(app)
      .get('/api/admin/leads')
      .set('Authorization', `Bearer ${process.env.ADMIN_TOKEN}`);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.leads));
    assert.ok(typeof res.body.count === 'number');
  });

  it('persisted lead has correct email and risk_score', async () => {
    const res = await request(app)
      .get('/api/admin/leads')
      .set('Authorization', `Bearer ${process.env.ADMIN_TOKEN}`);
    const lead = res.body.leads.find(l => l.email === VALID_BODY.email);
    assert.ok(lead, 'should find the seeded lead');
    assert.equal(lead.risk_score, 10);
    assert.equal(lead.risk_label, 'medium');
  });
});

// ── GET /api/admin/payments ───────────────────────────────────────────────────

describe('GET /api/admin/payments', () => {
  it('returns 401 with no Authorization header', async () => {
    const res = await request(app).get('/api/admin/payments');
    assert.equal(res.status, 401);
  });

  it('returns 401 with wrong token', async () => {
    const res = await request(app).get('/api/admin/payments').set('Authorization', 'Bearer bad');
    assert.equal(res.status, 401);
  });

  it('returns 200 with payments array', async () => {
    const res = await request(app)
      .get('/api/admin/payments')
      .set('Authorization', `Bearer ${process.env.ADMIN_TOKEN}`);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.payments));
  });
});

// ── POST /api/stripe/webhook ──────────────────────────────────────────────────

describe('POST /api/stripe/webhook', () => {
  const secret  = process.env.STRIPE_WEBHOOK_SECRET;

  it('returns 400 for an invalid signature', async () => {
    const payload = JSON.stringify({ type: 'checkout.session.completed', id: 'evt_bad' });
    const res = await request(app)
      .post('/api/stripe/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=0,v1=invalidsig')
      .send(payload);
    assert.equal(res.status, 400);
  });

  it('returns 200 and {received:true} for unhandled event types', async () => {
    const payload = JSON.stringify({ type: 'invoice.created', id: 'evt_invoice1' });
    const sig     = stripeSignatureHeader(payload, secret);
    const res     = await request(app)
      .post('/api/stripe/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', sig)
      .send(payload);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { received: true });
  });

  it('stores a checkout.session.completed payment and returns 200', async () => {
    const session = {
      id:              'cs_test_abc',
      payment_intent:  'pi_test_abc',
      amount_total:    120000,
      currency:        'usd',
      customer_details: { email: 'buyer@example.com' },
      customer_email:  null,
    };
    const event   = { id: 'evt_test_checkout_1', type: 'checkout.session.completed', data: { object: session } };
    const payload = JSON.stringify(event);
    const sig     = stripeSignatureHeader(payload, secret);

    const res = await request(app)
      .post('/api/stripe/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', sig)
      .send(payload);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { received: true });

    // Verify it was persisted
    const admin = await request(app)
      .get('/api/admin/payments')
      .set('Authorization', `Bearer ${process.env.ADMIN_TOKEN}`);
    const payment = admin.body.payments.find(p => p.stripe_event_id === 'evt_test_checkout_1');
    assert.ok(payment, 'payment should be persisted');
    assert.equal(payment.customer_email, 'buyer@example.com');
    assert.equal(payment.amount_total, 120000);
  });

  it('handles duplicate webhook events idempotently', async () => {
    const session = {
      id:              'cs_test_dup',
      payment_intent:  'pi_test_dup',
      amount_total:    120000,
      currency:        'usd',
      customer_details: { email: 'dup@example.com' },
    };
    const event   = { id: 'evt_test_dup', type: 'checkout.session.completed', data: { object: session } };
    const payload = JSON.stringify(event);
    const sig     = stripeSignatureHeader(payload, secret);

    // Send twice
    await request(app)
      .post('/api/stripe/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', sig)
      .send(payload);

    // Second call with same event ID — sig timestamp differs so regenerate
    const sig2 = stripeSignatureHeader(payload, secret);
    const res2  = await request(app)
      .post('/api/stripe/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', sig2)
      .send(payload);

    assert.equal(res2.status, 200);

    // Should still have only one record
    const admin = await request(app)
      .get('/api/admin/payments')
      .set('Authorization', `Bearer ${process.env.ADMIN_TOKEN}`);
    const matches = admin.body.payments.filter(p => p.stripe_event_id === 'evt_test_dup');
    assert.equal(matches.length, 1, 'idempotency: only one payment record should exist');
  });
});
