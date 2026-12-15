import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_LOOKUP_WINDOWS } from '../src/services/platformService.js';
import {
  buildDailyTrend,
  classifyAiFailure,
  successRate,
  summarizeAiEvents,
  summarizeLookupRows,
} from '../src/services/platformAnalyticsService.js';

test('public lookup analytics windows cover 24h/7d/30d/60d/90d/365d in order', () => {
  assert.deepEqual(
    PUBLIC_LOOKUP_WINDOWS.map((w) => w.key),
    ['24h', '7d', '30d', '60d', '90d', '365d']
  );
  assert.deepEqual(
    PUBLIC_LOOKUP_WINDOWS.map((w) => w.hours),
    [24, 24 * 7, 24 * 30, 24 * 60, 24 * 90, 24 * 365]
  );
  for (const window of PUBLIC_LOOKUP_WINDOWS) {
    assert.ok(window.label.length > 0);
  }
});

test('successRate handles zero totals and rounds to one decimal', () => {
  assert.equal(successRate(0, 0), null);
  assert.equal(successRate(3, 4), 75);
  assert.equal(successRate(1, 3), 33.3);
});

test('summarizeLookupRows breaks down failures, uniques, outcomes and duration', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const rows = [
    { created_at: '2026-12-15T10:00:00Z', lookup_success: true, member_id: 'm1', lookup_outcome: 'cleared', duration_ms: 100 },
    { created_at: '2026-12-15T09:00:00Z', lookup_success: true, member_id: 'm1', lookup_outcome: 'owing', duration_ms: 300 },
    { created_at: '2026-12-15T08:00:00Z', lookup_success: false, failure_reason: 'not_found' },
    { created_at: '2026-12-15T07:00:00Z', lookup_success: false, failure_reason: 'invalid_confirmation', member_id: 'm2' },
    { created_at: '2026-12-10T07:00:00Z', lookup_success: false, failure_reason: 'no_membership', member_id: 'm3' },
  ];

  const last24h = summarizeLookupRows(rows, now - 24 * 36e5);
  assert.equal(last24h.count, 4);
  assert.equal(last24h.successfulCount, 2);
  assert.equal(last24h.failedCount, 2);
  assert.equal(last24h.successRate, 50);
  assert.deepEqual(last24h.failures, {
    not_found: 1,
    invalid_confirmation: 1,
    no_membership: 0,
    other: 0,
  });
  assert.equal(last24h.uniqueMembers, 2);
  assert.deepEqual(last24h.outcomes, { cleared: 1, owing: 1 });
  assert.equal(last24h.avgDurationMs, 200);

  const all = summarizeLookupRows(rows, 0);
  assert.equal(all.count, 5);
  assert.equal(all.failures.no_membership, 1);
});

test('buildDailyTrend zero-fills and buckets by UTC date', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const rows = [
    { created_at: '2026-12-15T01:00:00Z', lookup_success: true },
    { created_at: '2026-12-15T02:00:00Z', lookup_success: false },
    { created_at: '2026-12-13T02:00:00Z', lookup_success: true },
    { created_at: '2026-12-01T02:00:00Z', lookup_success: true },
  ];
  const trend = buildDailyTrend(rows, 3, now);
  assert.deepEqual(trend, [
    { date: '2026-12-13', count: 1, successful: 1 },
    { date: '2026-12-14', count: 0, successful: 0 },
    { date: '2026-12-15', count: 2, successful: 1 },
  ]);
});

test('summarizeAiEvents aggregates by endpoint and failure reason', () => {
  const rows = [
    { event_type: 'ai_assist_call', created_at: '2026-12-15T10:00:00Z', success: true, duration_ms: 200, metadata: { endpoint: 'ai-assist-chat' } },
    { event_type: 'ai_assist_call', created_at: '2026-12-15T09:00:00Z', success: false, failure_reason: 'gemini_billing', duration_ms: 50, metadata: { endpoint: 'ai-assist-chat' } },
    { event_type: 'ai_assist_call', created_at: '2026-12-15T08:00:00Z', success: true, duration_ms: 100, metadata: { endpoint: 'ai-assist-run' } },
    { event_type: 'user_login', created_at: '2026-12-15T08:00:00Z', success: true, metadata: {} },
  ];
  const summary = summarizeAiEvents(rows, 0);
  assert.equal(summary.count, 3);
  assert.equal(summary.successfulCount, 2);
  assert.equal(summary.successRate, 66.7);
  assert.equal(summary.avgDurationMs, 117);
  assert.deepEqual(summary.byEndpoint[0], { endpoint: 'ai-assist-chat', count: 2, successful: 1 });
  assert.deepEqual(summary.failureReasons, [{ reason: 'gemini_billing', count: 1 }]);
});

test('classifyAiFailure buckets billing/quota/validation without leaking messages', () => {
  assert.equal(classifyAiFailure(new Error('Gemini returned 402: prepaid credits depleted')), 'gemini_billing');
  assert.equal(classifyAiFailure(Object.assign(new Error('quota exceeded'), { statusCode: 429 })), 'gemini_quota');
  assert.equal(classifyAiFailure(Object.assign(new Error('Prompt text is required.'), { statusCode: 400 })), 'validation');
  assert.equal(classifyAiFailure(new Error('socket hang up')), 'error');
});
