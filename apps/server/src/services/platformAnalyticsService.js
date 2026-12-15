import crypto from 'node:crypto';
import { supabase } from '../config/supabase.js';
import { PUBLIC_LOOKUP_WINDOWS } from './platformService.js';

const PAGE_SIZE = 1000;

// ---------------------------------------------------------------------------
// Recording (best-effort: analytics must never break the request it tracks)
// ---------------------------------------------------------------------------

export async function recordActivityEvent(event) {
  try {
    const { error } = await supabase.from('platform_activity_events').insert({
      event_type: event.eventType,
      actor_id: event.actorId ?? null,
      cds_group_id: event.cdsGroupId ?? null,
      success: event.success ?? null,
      failure_reason: event.failureReason ?? null,
      duration_ms: event.durationMs ?? null,
      metadata: event.metadata ?? {},
    });
    if (error) {
      console.error('Failed to record platform activity event:', error.message);
    }
  } catch (error) {
    console.error('Failed to record platform activity event:', error.message);
  }
}

// Hash a client IP for abuse-pattern analysis without storing raw addresses.
export function hashIpAddress(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const raw =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() ||
    req?.ip ||
    req?.socket?.remoteAddress ||
    null;
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

// Coarse, client-safe failure bucket for AI/provider errors (never raw text).
export function classifyAiFailure(error) {
  const message = String(error?.message || '');
  if (error?.statusCode === 402 || /billing|prepaid|402/i.test(message)) return 'gemini_billing';
  if (error?.statusCode === 429 || /quota|rate.?limit|429/i.test(message)) return 'gemini_quota';
  if (error?.statusCode === 403 || /forbidden|not authorized/i.test(message)) return 'forbidden';
  if (error?.statusCode === 400 || /invalid|required|must be/i.test(message)) return 'validation';
  if (error?.statusCode) return `http_${error.statusCode}`;
  return 'error';
}

// ---------------------------------------------------------------------------
// Pure aggregation helpers (unit-tested without a database)
// ---------------------------------------------------------------------------

export function successRate(successful, total) {
  if (!total) return null;
  return Math.round((successful / total) * 1000) / 10;
}

export function summarizeLookupRows(rows, sinceMs) {
  const inWindow = rows.filter((r) => new Date(r.created_at).getTime() >= sinceMs);
  const failures = { not_found: 0, invalid_confirmation: 0, no_membership: 0, other: 0 };
  let successfulCount = 0;
  const uniqueMembers = new Set();
  const outcomes = { cleared: 0, owing: 0 };
  let durationTotal = 0;
  let durationCount = 0;

  for (const row of inWindow) {
    if (row.lookup_success) {
      successfulCount += 1;
      if (row.lookup_outcome === 'cleared' || row.lookup_outcome === 'owing') {
        outcomes[row.lookup_outcome] += 1;
      }
    } else if (failures[row.failure_reason] !== undefined) {
      failures[row.failure_reason] += 1;
    } else {
      failures.other += 1;
    }
    if (row.member_id) uniqueMembers.add(row.member_id);
    if (typeof row.duration_ms === 'number') {
      durationTotal += row.duration_ms;
      durationCount += 1;
    }
  }

  return {
    count: inWindow.length,
    successfulCount,
    failedCount: inWindow.length - successfulCount,
    successRate: successRate(successfulCount, inWindow.length),
    failures,
    uniqueMembers: uniqueMembers.size,
    outcomes,
    avgDurationMs: durationCount ? Math.round(durationTotal / durationCount) : null,
  };
}

// Daily counts for the trailing `days` days (UTC), zero-filled, oldest first.
export function buildDailyTrend(rows, days, now = new Date()) {
  const startOfDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const buckets = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(startOfDay - i * 86400000).toISOString().slice(0, 10);
    buckets.set(date, { date, count: 0, successful: 0 });
  }
  for (const row of rows) {
    const date = String(row.created_at).slice(0, 10);
    const bucket = buckets.get(date);
    if (!bucket) continue;
    bucket.count += 1;
    if (row.lookup_success) bucket.successful += 1;
  }
  return [...buckets.values()];
}

export function summarizeAiEvents(rows, sinceMs) {
  const inWindow = rows.filter(
    (r) => r.event_type === 'ai_assist_call' && new Date(r.created_at).getTime() >= sinceMs
  );
  const byEndpoint = new Map();
  const failureReasons = new Map();
  let successful = 0;
  let durationTotal = 0;
  let durationCount = 0;

  for (const row of inWindow) {
    const endpoint = row.metadata?.endpoint || 'unknown';
    const entry = byEndpoint.get(endpoint) || { endpoint, count: 0, successful: 0 };
    entry.count += 1;
    if (row.success) {
      entry.successful += 1;
      successful += 1;
    } else if (row.failure_reason) {
      failureReasons.set(row.failure_reason, (failureReasons.get(row.failure_reason) || 0) + 1);
    }
    byEndpoint.set(endpoint, entry);
    if (typeof row.duration_ms === 'number') {
      durationTotal += row.duration_ms;
      durationCount += 1;
    }
  }

  return {
    count: inWindow.length,
    successfulCount: successful,
    failedCount: inWindow.length - successful,
    successRate: successRate(successful, inWindow.length),
    avgDurationMs: durationCount ? Math.round(durationTotal / durationCount) : null,
    byEndpoint: [...byEndpoint.values()].sort((a, b) => b.count - a.count),
    failureReasons: [...failureReasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
  };
}

// ---------------------------------------------------------------------------
// Database fetching (paginated; platform scale is small, admin-only page)
// ---------------------------------------------------------------------------

async function fetchAllRows(table, columns, { orderBy = 'created_at', sinceIso = null } = {}) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase.from(table).select(columns).order(orderBy, { ascending: true });
    if (sinceIso) query = query.gte('created_at', sinceIso);
    query = query.range(from, from + PAGE_SIZE - 1);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

function moneyNumber(value) {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

// ---------------------------------------------------------------------------
// Full platform analytics (everything the Platform Admin Analytics view shows)
// ---------------------------------------------------------------------------

export async function getPlatformAnalytics(now = new Date()) {
  const nowMs = now.getTime();
  const windowStart = (hours) => nowMs - hours * 36e5;

  // --- Lookup events (Phase 1: breakdowns already in the stored data) ---
  let lookupRows = [];
  let lookupColumnsAvailable = true;
  try {
    lookupRows = await fetchAllRows(
      'public_lookup_events',
      'created_at, lookup_success, failure_reason, member_id, cds_group_id, duration_ms, lookup_outcome'
    );
  } catch {
    // Migration 024 not applied yet: fall back to the pre-024 columns.
    lookupColumnsAvailable = false;
    try {
      lookupRows = await fetchAllRows(
        'public_lookup_events',
        'created_at, lookup_success, failure_reason, member_id, cds_group_id'
      );
    } catch (lookupError) {
      throw lookupError;
    }
  }

  const windows = PUBLIC_LOOKUP_WINDOWS.map((window) => ({
    key: window.key,
    label: window.label,
    ...summarizeLookupRows(lookupRows, windowStart(window.hours)),
  }));
  const allTimeStats = summarizeLookupRows(lookupRows, 0);

  // Per-group successful+failed attribution (only rows carrying a group id).
  const groupNameById = new Map();
  const groupsRows = await fetchAllRows('cds_groups', 'id, name, created_at').catch(() => []);
  for (const g of groupsRows) groupNameById.set(g.id, g.name);
  const since30d = windowStart(24 * 30);
  const perGroup = new Map();
  for (const row of lookupRows) {
    if (!row.cds_group_id || new Date(row.created_at).getTime() < since30d) continue;
    const entry =
      perGroup.get(row.cds_group_id) || { groupId: row.cds_group_id, count: 0, successful: 0 };
    entry.count += 1;
    if (row.lookup_success) entry.successful += 1;
    perGroup.set(row.cds_group_id, entry);
  }
  const perGroup30d = [...perGroup.values()]
    .map((e) => ({ ...e, groupName: groupNameById.get(e.groupId) || 'Unknown group' }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const lookups = {
    windows,
    allTime: { key: 'all', label: 'All time', ...allTimeStats },
    trend90d: buildDailyTrend(lookupRows, 90, now),
    perGroup30d,
    last30d: summarizeLookupRows(lookupRows, since30d),
    trackingColumnsAvailable: lookupColumnsAvailable,
  };

  // --- Platform scale & money (Phase 2: existing tables, retrospective) ---
  const [membersRows, membershipsRows, profilesRows, paymentsRows, obligationsRows, allocationsRows] =
    await Promise.all([
      fetchAllRows('members', 'created_at').catch(() => []),
      fetchAllRows('memberships', 'id, cds_group_id, status, created_at').catch(() => []),
      fetchAllRows('profiles', 'id, created_at').catch(() => []),
      fetchAllRows('payments', 'membership_id, amount_received, created_at').catch(() => []),
      fetchAllRows('payment_obligations', 'id, amount_due, amount_waived').catch(() => []),
      fetchAllRows('payment_allocations', 'obligation_id, amount_allocated').catch(() => []),
    ]);

  const countSince = (rows, days) =>
    rows.filter((r) => new Date(r.created_at).getTime() >= nowMs - days * 86400000).length;
  const sumSince = (rows, days) =>
    round2(
      rows
        .filter((r) => new Date(r.created_at).getTime() >= nowMs - days * 86400000)
        .reduce((sum, r) => sum + moneyNumber(r.amount_received), 0)
    );

  const scale = {
    groups: groupsRows.length,
    members: membersRows.length,
    activeMemberships: membershipsRows.filter((m) => m.status === 'active').length,
    profiles: profilesRows.length,
    newGroups7d: countSince(groupsRows, 7),
    newGroups30d: countSince(groupsRows, 30),
    newMembers7d: countSince(membersRows, 7),
    newMembers30d: countSince(membersRows, 30),
    newMemberships30d: countSince(membershipsRows, 30),
  };

  const allocatedByObligation = new Map();
  for (const a of allocationsRows) {
    allocatedByObligation.set(
      a.obligation_id,
      (allocatedByObligation.get(a.obligation_id) || 0) + moneyNumber(a.amount_allocated)
    );
  }
  let outstandingTotal = 0;
  let outstandingCount = 0;
  for (const ob of obligationsRows) {
    const outstanding =
      moneyNumber(ob.amount_due) -
      moneyNumber(ob.amount_waived) -
      (allocatedByObligation.get(ob.id) || 0);
    if (outstanding > 0) {
      outstandingTotal += outstanding;
      outstandingCount += 1;
    }
  }

  const money = {
    payments7d: countSince(paymentsRows, 7),
    payments30d: countSince(paymentsRows, 30),
    paymentsAllTime: paymentsRows.length,
    collected7d: sumSince(paymentsRows, 7),
    collected30d: sumSince(paymentsRows, 30),
    collectedAllTime: round2(paymentsRows.reduce((s, p) => s + moneyNumber(p.amount_received), 0)),
    outstandingTotal: round2(outstandingTotal),
    outstandingObligations: outstandingCount,
  };

  // --- Group dormancy (last payment / audit / successful lookup per group) ---
  const groupByMembership = new Map(membershipsRows.map((m) => [m.id, m.cds_group_id]));
  const auditRowsForHealth = await fetchAllRows(
    'audit_logs',
    'cds_group_id, actor_id, created_at'
  ).catch(() => []);
  const lastActivityByGroup = new Map();
  const bumpActivity = (groupId, iso) => {
    if (!groupId || !iso) return;
    const current = lastActivityByGroup.get(groupId);
    if (!current || iso > current) lastActivityByGroup.set(groupId, iso);
  };
  for (const a of auditRowsForHealth) bumpActivity(a.cds_group_id, a.created_at);
  for (const p of paymentsRows) bumpActivity(groupByMembership.get(p.membership_id), p.created_at);
  for (const l of lookupRows) {
    if (l.lookup_success) bumpActivity(l.cds_group_id, l.created_at);
  }

  const dormantGroups = groupsRows
    .map((g) => {
      const last = lastActivityByGroup.get(g.id) || g.created_at;
      const daysInactive = Math.floor((nowMs - new Date(last).getTime()) / 86400000);
      return { groupId: g.id, groupName: g.name, lastActivityAt: last, daysInactive };
    })
    .sort((a, b) => b.daysInactive - a.daysInactive);

  const groupHealth = {
    dormant30d: dormantGroups.filter((g) => g.daysInactive >= 30).length,
    dormant90d: dormantGroups.filter((g) => g.daysInactive >= 90).length,
    neverActive: dormantGroups.filter((g) => !lastActivityByGroup.has(g.groupId)).length,
    list: dormantGroups.slice(0, 10),
  };

  // --- Officer activity proxy from audit logs ---
  const distinctActorsSince = (days) =>
    new Set(
      auditRowsForHealth
        .filter((a) => a.actor_id && new Date(a.created_at).getTime() >= nowMs - days * 86400000)
        .map((a) => a.actor_id)
    ).size;
  const officerActivity = {
    auditEvents7d: countSince(auditRowsForHealth, 7),
    auditEvents30d: countSince(auditRowsForHealth, 30),
    distinctActors7d: distinctActorsSince(7),
    distinctActors30d: distinctActorsSince(30),
  };

  // --- Monthly obligation generation runs ---
  const runs = await fetchAllRows(
    'monthly_obligation_generation_runs',
    'target_month, status, started_at, completed_at, obligations_created, error_message, created_at'
  ).catch(() => []);
  const generation = {
    succeeded: runs.filter((r) => r.status === 'succeeded').length,
    failed: runs.filter((r) => r.status !== 'succeeded').length,
    recent: runs
      .slice(-5)
      .reverse()
      .map((r) => ({
        targetMonth: r.target_month,
        status: r.status,
        createdAt: r.created_at,
        completedAt: r.completed_at,
        obligationsCreated: r.obligations_created,
        errorMessage: r.error_message,
      })),
  };

  // --- Instrumented activity events (Phase 3; needs migration 024) ---
  let activityAvailable = true;
  let activityRows = [];
  try {
    activityRows = await fetchAllRows(
      'platform_activity_events',
      'event_type, actor_id, cds_group_id, success, failure_reason, duration_ms, metadata, created_at'
    );
  } catch {
    activityAvailable = false;
  }

  const activityCount = (type, days) =>
    days === null
      ? activityRows.filter((r) => r.event_type === type).length
      : activityRows.filter(
          (r) => r.event_type === type && new Date(r.created_at).getTime() >= nowMs - days * 86400000
        ).length;

  const loginRows30d = activityRows.filter(
    (r) => r.event_type === 'user_login' && new Date(r.created_at).getTime() >= since30d
  );
  const funnel30d = {
    pageViews: activityCount('lookup_page_view', 30),
    invalidFormat: activityCount('lookup_invalid_format', 30),
    rateLimited: activityCount('lookup_rate_limited', 30),
    submitted: lookups.last30d.count,
    successful: lookups.last30d.successfulCount,
  };

  const instrumentation = {
    available: activityAvailable,
    funnel30d,
    logins: {
      count30d: loginRows30d.length,
      distinctUsers30d: new Set(loginRows30d.map((r) => r.actor_id).filter(Boolean)).size,
      count7d: activityCount('user_login', 7),
      allTime: activityCount('user_login', null),
    },
    aiAssist: {
      last30d: summarizeAiEvents(activityRows, since30d),
      last7d: summarizeAiEvents(activityRows, nowMs - 7 * 86400000),
      allTime: summarizeAiEvents(activityRows, 0),
    },
    errors: {
      apiErrors7d: activityRows.filter(
        (r) => r.event_type === 'api_error' && new Date(r.created_at).getTime() >= nowMs - 7 * 86400000
      ).length,
      apiErrors30d: activityCount('api_error', 30),
      apiErrorsAllTime: activityCount('api_error', null),
      slowRequests30d: activityCount('api_slow_request', 30),
      recentErrors: activityRows
        .filter((r) => r.event_type === 'api_error')
        .slice(-10)
        .reverse()
        .map((r) => ({
          createdAt: r.created_at,
          path: r.metadata?.path || null,
          status: r.metadata?.status || null,
          durationMs: r.duration_ms,
        })),
    },
  };

  return {
    generatedAt: now.toISOString(),
    lookups,
    scale,
    money,
    groupHealth,
    officerActivity,
    generation,
    instrumentation,
  };
}
