'use strict';

// ── MRR / risk lookup tables ──────────────────────────────────────────────────

const MRR_MAP  = { 1: 7000, 2: 30000, 3: 90000, 4: 180000 };
const MULT_MAP = { low: 0.012, medium: 0.026, high: 0.05 };

// ── Recommendation copy ───────────────────────────────────────────────────────

const REC_MAP = {
  dunning: [
    'Keep tuning retry intervals and reminder sequences to recover failed renewals faster.',
    'Tighten retry timing and customer notifications to reduce avoidable involuntary churn.',
    'Build a full dunning flow: smart retries, reminder emails, and card update nudges.',
  ],
  pricing: [
    'Maintain your quarterly plan cleanup and watch for discount edge cases.',
    'Consolidate legacy plans and remove exception-heavy pricing paths.',
    'Run a plan architecture cleanup to eliminate revenue leakage from outdated pricing logic.',
  ],
  churn: [
    "Your cadence is strong — add deeper cohort diagnostics for early warning signals.",
    'Create a monthly segmented churn review by plan, tenure, and acquisition channel.',
    'Set up a formal churn review process and assign owner-level retention actions.',
  ],
  expansion: [
    'Continue mapping expansion by plan and account behavior for better forecasting.',
    'Track expansion by segment to identify where upsell motion is underperforming.',
    'Instrument expansion metrics so upgrade opportunities are visible and repeatable.',
  ],
  trial: [
    'Use your segmented conversion data to optimize activation bottlenecks.',
    'Break trial conversion down by source and product usage milestone.',
    'Set up consistent trial-to-paid reporting to uncover hidden conversion drag.',
  ],
  alerts: [
    'Keep refining alert thresholds to catch billing anomalies earlier.',
    'Expand alert coverage and add a weekly billing events review loop.',
    'Set proactive alerts for failed invoices, refund spikes, and subscription anomalies.',
  ],
};

// ── Pure scoring functions ────────────────────────────────────────────────────

/**
 * Returns the estimated recoverable revenue range for a given MRR band and
 * risk label.
 * @param {number} mrrBand  1–4 (maps to MRR_MAP values)
 * @param {string} riskLabel 'low' | 'medium' | 'high'
 * @returns {{ low: number, high: number }}
 */
function getEstimate(mrrBand, riskLabel) {
  const base = MRR_MAP[mrrBand] || 7000;
  const mult = MULT_MAP[riskLabel] || 0.012;
  const mid  = base * mult;
  return {
    low:  Math.round(mid * 0.7),
    high: Math.round(mid * 1.3),
  };
}

function fmtCurrency(n) {
  return '$' + n.toLocaleString('en-US');
}

/**
 * Returns the top 3 recommendations sorted by score (highest first), each
 * mapped to the appropriate copy level.
 * @param {Object} scores  e.g. { dunning: 3, pricing: 0, ... }
 * @returns {string[]}
 */
function getTopRecommendations(scores) {
  return Object.entries(scores)
    .filter(([k]) => k in REC_MAP)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, score]) => REC_MAP[key][score >= 3 ? 2 : score >= 2 ? 1 : 0]);
}

module.exports = { MRR_MAP, MULT_MAP, REC_MAP, getEstimate, fmtCurrency, getTopRecommendations };
