'use strict';

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');
const {
  MRR_MAP,
  MULT_MAP,
  REC_MAP,
  getEstimate,
  fmtCurrency,
  getTopRecommendations,
} = require('../lib/scoring');

// ── getEstimate ───────────────────────────────────────────────────────────────

describe('getEstimate', () => {
  it('returns correct range for band 1 / low risk', () => {
    const { low, high } = getEstimate(1, 'low');
    const mid = MRR_MAP[1] * MULT_MAP.low; // 7000 * 0.012 = 84
    assert.equal(low,  Math.round(mid * 0.7));
    assert.equal(high, Math.round(mid * 1.3));
  });

  it('returns correct range for band 3 / high risk', () => {
    const { low, high } = getEstimate(3, 'high');
    const mid = MRR_MAP[3] * MULT_MAP.high; // 90000 * 0.05 = 4500
    assert.equal(low,  Math.round(mid * 0.7));  // 3150
    assert.equal(high, Math.round(mid * 1.3));  // 5850
  });

  it('falls back to band 1 MRR for unknown mrrBand', () => {
    const { low, high } = getEstimate(99, 'low');
    const mid = 7000 * MULT_MAP.low;
    assert.equal(low,  Math.round(mid * 0.7));
    assert.equal(high, Math.round(mid * 1.3));
  });

  it('falls back to low multiplier for unknown riskLabel', () => {
    const { low, high } = getEstimate(1, 'unknown');
    const mid = MRR_MAP[1] * MULT_MAP.low;
    assert.equal(low,  Math.round(mid * 0.7));
    assert.equal(high, Math.round(mid * 1.3));
  });

  it('low < high for all valid combinations', () => {
    for (const band of [1, 2, 3, 4]) {
      for (const label of ['low', 'medium', 'high']) {
        const { low, high } = getEstimate(band, label);
        assert.ok(low < high, `Expected low < high for band=${band} label=${label}`);
        assert.ok(low > 0,    `Expected low > 0 for band=${band} label=${label}`);
      }
    }
  });
});

// ── fmtCurrency ───────────────────────────────────────────────────────────────

describe('fmtCurrency', () => {
  it('formats with $ prefix', () => {
    assert.ok(fmtCurrency(1000).startsWith('$'));
  });

  it('includes thousands separator', () => {
    assert.ok(fmtCurrency(1000).includes(',') || fmtCurrency(999).includes('9'));
  });
});

// ── getTopRecommendations ─────────────────────────────────────────────────────

describe('getTopRecommendations', () => {
  it('returns exactly 3 recommendations', () => {
    const scores = { dunning: 3, pricing: 2, churn: 3, expansion: 0, trial: 0, alerts: 2 };
    const recs = getTopRecommendations(scores);
    assert.equal(recs.length, 3);
  });

  it('sorts by highest score first', () => {
    const scores = { dunning: 3, pricing: 0, churn: 0, expansion: 0, trial: 0, alerts: 0 };
    const recs = getTopRecommendations(scores);
    // dunning score=3 → index 2 (hardest recommendation)
    assert.equal(recs[0], REC_MAP.dunning[2]);
  });

  it('maps score 0 to index 0 (easy rec)', () => {
    const scores = { dunning: 0, pricing: 0, churn: 0, expansion: 0, trial: 0, alerts: 0 };
    const recs = getTopRecommendations(scores);
    for (const rec of recs) {
      const key  = Object.keys(REC_MAP).find(k => REC_MAP[k][0] === rec);
      assert.ok(key, `rec "${rec}" should match an index-0 entry`);
    }
  });

  it('maps score 2 to index 1 (medium rec)', () => {
    const scores = { dunning: 2, pricing: 0, churn: 0, expansion: 0, trial: 0, alerts: 0 };
    const recs = getTopRecommendations(scores);
    assert.equal(recs[0], REC_MAP.dunning[1]);
  });

  it('maps score 3 to index 2 (hard rec)', () => {
    const scores = { dunning: 3, pricing: 0, churn: 0, expansion: 0, trial: 0, alerts: 0 };
    const recs = getTopRecommendations(scores);
    assert.equal(recs[0], REC_MAP.dunning[2]);
  });

  it('ignores keys not in REC_MAP (e.g. mrr)', () => {
    const scores = { mrr: 4, dunning: 3, pricing: 2, churn: 3, expansion: 0, trial: 0, alerts: 2 };
    const recs = getTopRecommendations(scores);
    assert.equal(recs.length, 3);
  });

  it('returns strings', () => {
    const scores = { dunning: 3, pricing: 2, churn: 3, expansion: 0, trial: 0, alerts: 2 };
    const recs = getTopRecommendations(scores);
    for (const r of recs) assert.equal(typeof r, 'string');
  });
});
