import { api } from '../api/client.js';
import { escapeHtml } from '../utils/format.js';
import { renderError, renderKpiCard, renderLoading } from '../components/ui.js';

export async function renderAnalyticsView(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">Super Admin</p>
          <h2 class="text-xl font-bold text-slate-900">Analytics</h2>
          <p class="text-sm text-slate-600">Public member lookup activity across all CDS groups.</p>
        </div>
        <button id="analytics-refresh-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Refresh</button>
      </div>

      <div id="analytics-content">${renderLoading('Loading analytics...')}</div>
    </div>
  `;

  const contentBox = container.querySelector('#analytics-content');

  async function loadAnalytics() {
    contentBox.innerHTML = renderLoading('Loading analytics...');
    try {
      const res = await api.getPublicLookupAnalytics();
      const { windows, allTime, generatedAt } = res.data || {};
      const cards = [...(windows || []), allTime].filter(Boolean);

      contentBox.innerHTML = `
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            ${cards
              .map((card) =>
                renderKpiCard({
                  label: card.label,
                  value: String(card.count ?? 0),
                  hint: `${card.successfulCount ?? 0} successful`,
                  accent: card.key === 'all' ? 'text-teal-700' : 'text-slate-900',
                  tier: card.key === 'all' ? 'primary' : 'default',
                })
              )
              .join('')}
          </div>
          <p class="text-xs text-slate-500">
            Counts every public lookup submitted with a valid state code and 4-digit confirmation
            (successful matches are shown under each total; failed attempts are included in the totals).
            Tracking began when this feature shipped, so earlier periods reflect recorded lookups only.
            ${generatedAt ? `Last updated ${escapeHtml(new Date(generatedAt).toLocaleString())}.` : ''}
          </p>
        </div>
      `;
    } catch (error) {
      contentBox.innerHTML = renderError(error.message);
    }
  }

  container.querySelector('#analytics-refresh-btn')?.addEventListener('click', loadAnalytics);

  await loadAnalytics();
}
