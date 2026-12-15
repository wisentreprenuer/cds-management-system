import { api } from '../api/client.js';
import { escapeHtml, formatDate, formatNaira } from '../utils/format.js';
import { renderError, renderKpiCard, renderLoading } from '../components/ui.js';

function pct(value) {
  return value === null || value === undefined ? '—' : `${value}%`;
}

function fmtMs(ms) {
  if (ms === null || ms === undefined) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function fmtInt(value) {
  return String(value ?? 0);
}

function groupSuccessRate(g) {
  return g.count ? Math.round((g.successful / g.count) * 1000) / 10 : null;
}

function section(title, subtitle, inner) {
  return `
    <section class="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div class="border-b border-slate-200 px-6 py-4">
        <h3 class="text-base font-semibold text-slate-900">${escapeHtml(title)}</h3>
        ${subtitle ? `<p class="mt-0.5 text-sm text-slate-600">${escapeHtml(subtitle)}</p>` : ''}
      </div>
      <div class="p-6">${inner}</div>
    </section>
  `;
}

function kpiGrid(cards) {
  return `<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">${cards.join('')}</div>`;
}

function simpleTable(headers, rows) {
  return `
    <div tabindex="0" role="region" aria-label="Analytics table" class="table-wrapper">
      <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
        <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
          <tr>${headers.map((h) => `<th scope="col" class="px-4 py-3">${escapeHtml(h)}</th>`).join('')}</tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">${rows}</tbody>
      </table>
    </div>
  `;
}

function renderTrendChart(trend) {
  const days = trend || [];
  if (!days.length) return '<p class="text-sm text-slate-500">No lookup activity recorded yet.</p>';
  const max = Math.max(1, ...days.map((d) => d.count));
  const bars = days
    .map((d) => {
      const height = Math.max(2, Math.round((d.count / max) * 100));
      return `<div title="${escapeHtml(d.date)}: ${d.count} lookups (${d.successful} successful)" class="flex-1 rounded-t bg-teal-600/80 hover:bg-teal-500" style="height:${height}%"></div>`;
    })
    .join('');
  const total = days.reduce((s, d) => s + d.count, 0);
  const successful = days.reduce((s, d) => s + d.successful, 0);
  const peak = days.reduce((best, d) => (d.count > best.count ? d : best), days[0]);
  return `
    <div>
      <div class="flex h-36 items-end gap-[2px]" role="img" aria-label="Daily public lookups for the last 90 days">${bars}</div>
      <div class="mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
        <span>${escapeHtml(days[0].date)} → ${escapeHtml(days[days.length - 1].date)}</span>
        <span>${total} lookups · ${successful} successful · peak ${peak.count} on ${escapeHtml(peak.date)}</span>
      </div>
    </div>
  `;
}

const ANALYTICS_TABS = [
  { key: 'lookups', label: 'Lookups' },
  { key: 'trends', label: 'Trends' },
  { key: 'platform', label: 'Platform' },
  { key: 'groups', label: 'Groups' },
  { key: 'activity', label: 'Activity' },
  { key: 'ai', label: 'AI Assist' },
];

const TAB_ACTIVE_CLASSES =
  'analytics-tab whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition';
const TAB_INACTIVE_CLASSES =
  'analytics-tab whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition';

export async function renderAnalyticsView(container) {
  // Selected tab survives Refresh re-renders.
  let activeTab = 'lookups';
  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">Super Admin</p>
          <h2 class="text-xl font-bold text-slate-900">Analytics</h2>
          <p class="text-sm text-slate-600">Platform-wide lookup activity, scale, money, group health, officer & AI activity, and system errors.</p>
        </div>
        <button id="analytics-refresh-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Refresh</button>
      </div>

      <div id="analytics-content">${renderLoading('Loading analytics...')}</div>
    </div>
  `;

  const contentBox = container.querySelector('#analytics-content');

  function activateTab(key) {
    activeTab = key;
    contentBox.querySelectorAll('[data-analytics-tab]').forEach((btn) => {
      const isActive = btn.dataset.analyticsTab === key;
      btn.setAttribute('aria-selected', String(isActive));
      btn.tabIndex = isActive ? 0 : -1;
      btn.className = isActive ? TAB_ACTIVE_CLASSES : TAB_INACTIVE_CLASSES;
    });
    contentBox.querySelectorAll('[data-analytics-panel]').forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.analyticsPanel !== key);
    });
  }

  function bindAnalyticsTabs() {
    const tabButtons = [...contentBox.querySelectorAll('[data-analytics-tab]')];
    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => activateTab(btn.dataset.analyticsTab));
    });
    contentBox.querySelector('[role="tablist"]')?.addEventListener('keydown', (event) => {
      const currentIndex = tabButtons.findIndex((b) => b.dataset.analyticsTab === activeTab);
      let nextIndex = null;
      if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabButtons.length;
      if (event.key === 'ArrowLeft')
        nextIndex = (currentIndex - 1 + tabButtons.length) % tabButtons.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = tabButtons.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      const nextKey = tabButtons[nextIndex].dataset.analyticsTab;
      activateTab(nextKey);
      tabButtons[nextIndex].focus();
    });
    activateTab(activeTab);
  }

  async function loadAnalytics() {
    contentBox.innerHTML = renderLoading('Loading analytics...');
    try {
      const res = await api.getPlatformAnalytics();
      const data = res.data || {};
      const lookups = data.lookups || {};
      const windows = lookups.windows || [];
      const allTime = lookups.allTime || {};
      const last30 = lookups.last30d || {};
      const instrumentation = data.instrumentation || {};
      const scale = data.scale || {};
      const money = data.money || {};
      const groupHealth = data.groupHealth || {};
      const officers = data.officerActivity || {};
      const generation = data.generation || {};
      const ai30 = instrumentation.aiAssist?.last30d || {};
      const funnel = instrumentation.funnel30d || {};
      const aiAvailable = instrumentation.available !== false;

      const notices = [];
      if (!aiAvailable) {
        notices.push(
          'Activity instrumentation (migration 024) is not applied yet — funnel, login, AI and error sections show zeros until it runs in the SQL Editor.'
        );
      }
      if (lookups.trackingColumnsAvailable === false) {
        notices.push(
          'Lookup latency/outcome tracking (migration 024) is not active yet — durations and cleared-vs-owing are unavailable.'
        );
      }

      const lookupCards = [...windows, allTime].filter(Boolean);
      const failureRows = [
        ['Not found (unknown state code)', last30.failures?.not_found ?? 0, allTime.failures?.not_found ?? 0],
        ['Invalid confirmation (wrong last 4)', last30.failures?.invalid_confirmation ?? 0, allTime.failures?.invalid_confirmation ?? 0],
        ['No membership', last30.failures?.no_membership ?? 0, allTime.failures?.no_membership ?? 0],
        ['Failed (total)', last30.failedCount ?? 0, allTime.failedCount ?? 0],
        ['Successful', last30.successfulCount ?? 0, allTime.successfulCount ?? 0],
      ]
        .map(
          ([label, d30, all]) =>
            `<tr><td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(label)}</td><td class="px-4 py-3">${fmtInt(d30)}</td><td class="px-4 py-3">${fmtInt(all)}</td></tr>`
        )
        .join('');

      const perGroupRows = (lookups.perGroup30d || []).length
        ? lookups.perGroup30d
            .map(
              (g) =>
                `<tr><td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(g.groupName)}</td><td class="px-4 py-3">${fmtInt(g.count)}</td><td class="px-4 py-3">${fmtInt(g.successful)}</td><td class="px-4 py-3">${pct(groupSuccessRate(g))}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="4" class="px-4 py-6 text-center text-slate-500">No attributed lookups in the last 30 days.</td></tr>';

      const dormantRows = (groupHealth.list || []).length
        ? groupHealth.list
            .map(
              (g) =>
                `<tr><td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(g.groupName)}</td><td class="px-4 py-3">${escapeHtml(formatDate(g.lastActivityAt))}</td><td class="px-4 py-3">${fmtInt(g.daysInactive)} days</td></tr>`
            )
            .join('')
        : '<tr><td colspan="3" class="px-4 py-6 text-center text-slate-500">No CDS groups onboarded yet.</td></tr>';

      const generationRows = (generation.recent || []).length
        ? generation.recent
            .map(
              (r) =>
                `<tr><td class="px-4 py-3">${escapeHtml(String(r.targetMonth || '').slice(0, 7))}</td><td class="px-4 py-3">${escapeHtml(r.status || '—')}</td><td class="px-4 py-3">${fmtInt(r.obligationsCreated)}</td><td class="px-4 py-3">${escapeHtml(formatDate(r.createdAt))}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="4" class="px-4 py-6 text-center text-slate-500">No generation runs recorded.</td></tr>';

      const aiEndpointRows = (ai30.byEndpoint || []).length
        ? ai30.byEndpoint
            .map(
              (e) =>
                `<tr><td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(e.endpoint)}</td><td class="px-4 py-3">${fmtInt(e.count)}</td><td class="px-4 py-3">${fmtInt(e.successful)}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="3" class="px-4 py-6 text-center text-slate-500">No AI Assist calls recorded in the last 30 days.</td></tr>';

      const aiFailureRows = (ai30.failureReasons || []).length
        ? ai30.failureReasons
            .map(
              (f) =>
                `<tr><td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(f.reason)}</td><td class="px-4 py-3">${fmtInt(f.count)}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="2" class="px-4 py-6 text-center text-slate-500">No AI failures in the last 30 days.</td></tr>';

      const errorRows = (instrumentation.errors?.recentErrors || []).length
        ? instrumentation.errors.recentErrors
            .map(
              (e) =>
                `<tr><td class="px-4 py-3">${escapeHtml(formatDate(e.createdAt))}</td><td class="px-4 py-3">${escapeHtml(e.path || '—')}</td><td class="px-4 py-3">${escapeHtml(String(e.status ?? '—'))}</td><td class="px-4 py-3">${escapeHtml(fmtMs(e.durationMs))}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="4" class="px-4 py-6 text-center text-slate-500">No server errors recorded.</td></tr>';

      const tabsHtml = `
        <div role="tablist" aria-label="Analytics sections" class="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs">
          ${ANALYTICS_TABS.map(
            (tab) => `
              <button
                type="button"
                role="tab"
                data-analytics-tab="${tab.key}"
                aria-selected="${tab.key === activeTab ? 'true' : 'false'}"
                tabindex="${tab.key === activeTab ? '0' : '-1'}"
                class="${tab.key === activeTab ? TAB_ACTIVE_CLASSES : TAB_INACTIVE_CLASSES}"
              >${escapeHtml(tab.label)}</button>`
          ).join('')}
        </div>
      `;

      contentBox.innerHTML = `
        <div class="space-y-6">
          ${notices.map((n) => `<div class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">${escapeHtml(n)}</div>`).join('')}

          ${tabsHtml}

          <div data-analytics-panel="lookups" class="${activeTab === 'lookups' ? 'space-y-6' : 'hidden'}">
          ${section(
            'Public lookups by window',
            'Every valid-format public lookup (successful and failed) per trailing window.',
            kpiGrid(
              lookupCards.map((card) =>
                renderKpiCard({
                  label: card.label,
                  value: String(card.count ?? 0),
                  hint: `${card.successfulCount ?? 0} successful · ${pct(card.successRate)} success rate`,
                  accent: card.key === 'all' ? 'text-teal-700' : 'text-slate-900',
                  tier: card.key === 'all' ? 'primary' : 'default',
                })
              )
            )
          )}

          ${section(
            'Lookup health (last 30 days)',
            'Failure breakdown, uniqueness, outcomes and speed. Failed lookups cannot be attributed to a group, so per-group figures count successful lookups only.',
            `
              ${kpiGrid([
                renderKpiCard({ label: 'Success rate (30d)', value: pct(last30.successRate), hint: `${last30.successfulCount ?? 0} of ${last30.count ?? 0} lookups` }),
                renderKpiCard({ label: 'Unique members checked (30d)', value: fmtInt(last30.uniqueMembers), hint: 'Distinct members looked up' }),
                renderKpiCard({ label: 'Avg lookup time (30d)', value: fmtMs(last30.avgDurationMs), hint: 'Needs migration 024 for durations' }),
                renderKpiCard({ label: 'Cleared vs owing (30d)', value: `${last30.outcomes?.cleared ?? 0} / ${last30.outcomes?.owing ?? 0}`, hint: 'Cleared / owing at lookup time' }),
              ])}
              <div class="mt-6">${simpleTable(['Outcome', 'Last 30 days', 'All time'], failureRows)}</div>
            `
          )}

          </div>

          <div data-analytics-panel="trends" class="${activeTab === 'trends' ? 'space-y-6' : 'hidden'}">
          ${section(
            'Lookup funnel (last 30 days)',
            'From page view to successful check. Page views, malformed submissions and rate-limit hits start counting when instrumentation (migration 024) is live.',
            kpiGrid([
              renderKpiCard({ label: 'Page views', value: fmtInt(funnel.pageViews), hint: 'Public lookup page opened' }),
              renderKpiCard({ label: 'Invalid format', value: fmtInt(funnel.invalidFormat), hint: 'Missing code / bad last-4' }),
              renderKpiCard({ label: 'Rate-limited', value: fmtInt(funnel.rateLimited), hint: 'Blocked by abuse limiter' }),
              renderKpiCard({ label: 'Submitted → successful', value: `${fmtInt(funnel.successful)} / ${fmtInt(funnel.submitted)}`, hint: pct(last30.successRate) + ' of submissions succeeded' }),
            ])
          )}

          ${section('Daily lookups (last 90 days)', 'Hover a bar for its exact date and counts.', renderTrendChart(lookups.trend90d))}

          ${section(
            'Top groups by lookups (last 30 days)',
            'Successful lookups attributed to each CDS group.',
            kpiGrid([
              ...((lookups.perGroup30d || []).slice(0, 3).map((g) =>
                renderKpiCard({ label: g.groupName, value: fmtInt(g.count), hint: `${g.successful} successful` })
              )),
            ]) +
              `<div class="mt-6">${simpleTable(['CDS group', 'Lookups', 'Successful', 'Success rate'], perGroupRows)}</div>`
          )}

          </div>

          <div data-analytics-panel="platform" class="${activeTab === 'platform' ? 'space-y-6' : 'hidden'}">
          ${section(
            'Platform scale',
            'Totals across every CDS group, plus onboarding growth.',
            kpiGrid([
              renderKpiCard({ label: 'CDS groups', value: fmtInt(scale.groups), hint: `${scale.newGroups30d ?? 0} new in 30 days` }),
              renderKpiCard({ label: 'Members', value: fmtInt(scale.members), hint: `${scale.newMembers30d ?? 0} new in 30 days` }),
              renderKpiCard({ label: 'Active memberships', value: fmtInt(scale.activeMemberships), hint: `${scale.newMemberships30d ?? 0} started in 30 days` }),
              renderKpiCard({ label: 'Officer accounts', value: fmtInt(scale.profiles), hint: 'Login profiles' }),
            ])
          )}

          ${section(
            'Money platform-wide',
            'Payments recorded and total outstanding across all groups.',
            kpiGrid([
              renderKpiCard({ label: 'Collected (30d)', value: formatNaira(money.collected30d), hint: `${money.payments30d ?? 0} payments` }),
              renderKpiCard({ label: 'Collected (7d)', value: formatNaira(money.collected7d), hint: `${money.payments7d ?? 0} payments` }),
              renderKpiCard({ label: 'Collected (all time)', value: formatNaira(money.collectedAllTime), hint: `${money.paymentsAllTime ?? 0} payments` }),
              renderKpiCard({
                label: 'Outstanding (all groups)',
                value: formatNaira(money.outstandingTotal),
                hint: `${money.outstandingObligations ?? 0} unpaid obligations`,
                accent: (money.outstandingTotal ?? 0) > 0 ? 'text-rose-700' : 'text-emerald-700',
              }),
            ])
          )}

          </div>

          <div data-analytics-panel="groups" class="${activeTab === 'groups' ? 'space-y-6' : 'hidden'}">
          ${section(
            'Group health & dormancy',
            'Last activity = latest payment, officer audit action, or successful public lookup. Groups silent for 30+ days are listed.',
            `
              ${kpiGrid([
                renderKpiCard({ label: 'Dormant 30d+', value: fmtInt(groupHealth.dormant30d) }),
                renderKpiCard({ label: 'Dormant 90d+', value: fmtInt(groupHealth.dormant90d) }),
                renderKpiCard({ label: 'Never active', value: fmtInt(groupHealth.neverActive), hint: 'No payment/audit/lookup yet' }),
              ])}
              <div class="mt-6">${simpleTable(['CDS group (most dormant first)', 'Last activity', 'Days inactive'], dormantRows)}</div>
            `
          )}

          </div>

          <div data-analytics-panel="activity" class="${activeTab === 'activity' ? 'space-y-6' : 'hidden'}">
          ${section(
            'Officer & system activity',
            'Officer usage from audit logs, logins, obligation generation runs and server errors.',
            `
              ${kpiGrid([
                renderKpiCard({ label: 'Active officers (30d)', value: fmtInt(officers.distinctActors30d), hint: `${officers.auditEvents30d ?? 0} audit events` }),
                renderKpiCard({ label: 'Active officers (7d)', value: fmtInt(officers.distinctActors7d), hint: `${officers.auditEvents7d ?? 0} audit events` }),
                renderKpiCard({ label: 'Logins (30d)', value: fmtInt(instrumentation.logins?.count30d), hint: `${instrumentation.logins?.distinctUsers30d ?? 0} distinct users` }),
                renderKpiCard({ label: 'Server errors (30d)', value: fmtInt(instrumentation.errors?.apiErrors30d), hint: `${instrumentation.errors?.apiErrors7d ?? 0} in 7 days · ${instrumentation.errors?.slowRequests30d ?? 0} slow requests` }),
              ])}
              <div class="mt-6">
                <h4 class="mb-2 text-sm font-semibold text-slate-900">Monthly obligation generation runs</h4>
                ${simpleTable(['Target month', 'Status', 'Obligations created', 'Recorded'], generationRows)}
                <p class="mt-2 text-xs text-slate-500">${generation.succeeded ?? 0} succeeded · ${generation.failed ?? 0} failed (all time)</p>
              </div>
              <div class="mt-6">
                <h4 class="mb-2 text-sm font-semibold text-slate-900">Recent server errors</h4>
                ${simpleTable(['When', 'Path', 'Status', 'Duration'], errorRows)}
              </div>
            `
          )}

          </div>

          <div data-analytics-panel="ai" class="${activeTab === 'ai' ? 'space-y-6' : 'hidden'}">
          ${section(
            'AI Assist usage',
            'Calls, outcomes, speed and failure buckets (last 30 days). Counting starts when instrumentation (migration 024) is live; Gemini billing/quota failures surface here first.',
            `
              ${kpiGrid([
                renderKpiCard({ label: 'AI calls (30d)', value: fmtInt(ai30.count), hint: `${ai30.successfulCount ?? 0} successful · ${pct(ai30.successRate)}` }),
                renderKpiCard({ label: 'AI calls (7d)', value: fmtInt(instrumentation.aiAssist?.last7d?.count), hint: pct(instrumentation.aiAssist?.last7d?.successRate) + ' success rate' }),
                renderKpiCard({ label: 'Avg AI response (30d)', value: fmtMs(ai30.avgDurationMs) }),
                renderKpiCard({ label: 'AI calls (all time)', value: fmtInt(instrumentation.aiAssist?.allTime?.count) }),
              ])}
              <div class="mt-6 grid gap-6 lg:grid-cols-2">
                <div>
                  <h4 class="mb-2 text-sm font-semibold text-slate-900">By endpoint</h4>
                  ${simpleTable(['Endpoint', 'Calls', 'Successful'], aiEndpointRows)}
                </div>
                <div>
                  <h4 class="mb-2 text-sm font-semibold text-slate-900">Failure reasons</h4>
                  ${simpleTable(['Reason', 'Count'], aiFailureRows)}
                </div>
              </div>
            `
          )}

          </div>

          <p class="text-xs text-slate-500">
            Lookup totals include every valid-format submission; failed attempts are included in totals and broken out above.
            Retention note: lookup counting began with the public-lookup tracker; funnel/login/AI/error counters begin when migration 024 is applied.
            ${data.generatedAt ? `Last updated ${escapeHtml(new Date(data.generatedAt).toLocaleString())}.` : ''}
          </p>
        </div>
      `;

      bindAnalyticsTabs();
    } catch (error) {
      contentBox.innerHTML = renderError(error.message);
    }
  }

  container.querySelector('#analytics-refresh-btn')?.addEventListener('click', loadAnalytics);

  await loadAnalytics();
}
