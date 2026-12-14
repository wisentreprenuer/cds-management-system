import { api } from '../api/client.js';
import {
  escapeHtml,
  formatMonthLabel,
  formatNaira,
} from '../utils/format.js';
import { downloadMonthlyGroupReport } from '../utils/pdfReports.js';
import { renderError, renderKpiCard, renderLoading, showToast } from '../components/ui.js';

export async function renderReportsView(container, group) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const pdfButtonLabel = (month) =>
    month ? `Download ${formatMonthLabel(month, 'long')} Report PDF` : 'Download Monthly Report PDF';

  // Selected-month KPIs. Attendance and expenditure tracking are not built
  // yet (see roadmap), so those cards are muted "Coming Soon" placeholders.
  // Cards are returned bare so they join the parent KPI grid (via `contents`)
  // and stay equal in size with the all-time cards.
  function renderMonthKpiCards(financials, month) {
    const monthLabel = formatMonthLabel(month, 'long');
    return `
        ${renderKpiCard({ label: `Collected (${monthLabel})`, value: formatNaira(financials?.collectedAmount), accent: 'text-emerald-700', hint: `Collection rate: ${financials?.collectionRate ?? 0}%` })}
        ${renderKpiCard({ label: `Monthly Expenditure (${monthLabel})`, value: 'Coming Soon', tier: 'muted' })}
        ${renderKpiCard({ label: `Outstanding (${monthLabel})`, value: formatNaira(financials?.outstandingAmount), accent: Number(financials?.outstandingAmount) > 0 ? 'text-rose-700' : 'text-emerald-700' })}
        ${renderKpiCard({ label: `Monthly Attendance Rate (${monthLabel})`, value: 'Coming Soon', tier: 'muted' })}
    `;
  }

  async function loadMonthKpis(month) {
    const box = container.querySelector('#reports-month-kpis');
    if (!box || !month) return;
    try {
      const res = await api.getMonthlyAnalytics(group.groupId, { month, page: 1, limit: 1 });
      box.innerHTML = renderMonthKpiCards(res.data.financials, month);
    } catch (error) {
      box.innerHTML = renderError(error.message);
    }
  }

  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold text-slate-900">Reports & Financial Analytics</h2>
        <p class="text-sm text-slate-600">Inspect group-wide financial performance, monthly dues, and custom dues.</p>
      </div>

      <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
        <div>
          <h3 class="text-base font-semibold text-slate-900">Export Monthly CDS Report (PDF)</h3>
          <p class="text-xs text-slate-500">Download a complete monthly financial summary and member breakdown PDF for the entire CDS group.</p>
        </div>
        <form id="group-pdf-form" class="flex flex-wrap items-end gap-3">
          <div>
            <label for="report-pdf-month" class="block text-xs font-medium text-slate-600">Billing Month</label>
            <input id="report-pdf-month" type="month" value="${escapeHtml(currentMonth)}" required class="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <button id="download-group-pdf-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Download ${escapeHtml(formatMonthLabel(currentMonth, 'long'))} Report PDF</button>
        </form>
      </div>

      <div id="reports-overview">${renderLoading('Loading reports...')}</div>
    </div>
  `;

  const overviewBox = container.querySelector('#reports-overview');

  try {
    const [dashRes, monthlyPerfRes, duesRes] = await Promise.all([
      api.getDashboard(group.groupId, currentMonth),
      api.getMonthlyDuesPerformance(group.groupId),
      api.getCustomDues(group.groupId),
    ]);
    const dash = dashRes.data;
    const monthlyPerformance = monthlyPerfRes.data || [];
    const customDues = duesRes.data || [];

    overviewBox.innerHTML = `
      <div class="space-y-6">
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div id="reports-month-kpis" class="contents">
            ${renderMonthKpiCards(dash.monthlyPerformance?.financials, currentMonth)}
          </div>
          ${renderKpiCard({ label: 'All-Time Collected', value: formatNaira(dash.overallFinancials.totalAmountCollected), accent: 'text-emerald-700' })}
          ${renderKpiCard({ label: 'All-Time Outstanding', value: formatNaira(dash.overallFinancials.totalOutstanding), accent: Number(dash.overallFinancials.totalOutstanding) > 0 ? 'text-rose-700' : 'text-emerald-700' })}
        </div>

        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div class="border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">Monthly Dues Performance</h3>
          </div>
          <div tabindex="0" role="region" aria-label="Monthly dues performance report" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[40%] px-4 py-3">Month</th>
                  <th scope="col" class="px-4 py-3">Collected</th>
                  <th scope="col" class="px-4 py-3">Outstanding</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${
                  monthlyPerformance.length === 0
                    ? '<tr><td colspan="3" class="px-4 py-4 text-center text-slate-500">No monthly dues recorded.</td></tr>'
                    : monthlyPerformance
                        .map(
                          (m) => `
                    <tr>
                      <td class="px-4 py-3 whitespace-nowrap">
                        <span class="font-medium text-slate-900">${escapeHtml(formatMonthLabel(m.billingPeriod))}</span><br>
                        <span class="text-xs font-normal text-slate-400">${m.paidMembers} paid${m.waivedMembers > 0 ? ` · ${m.waivedMembers} waived` : ''}</span>
                      </td>
                      <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(m.totalAmountCollected))}</td>
                      <td class="px-4 py-3 font-semibold ${Number(m.totalOutstanding) > 0 ? 'text-rose-700' : 'text-emerald-700'}">${escapeHtml(formatNaira(m.totalOutstanding))}</td>
                    </tr>
                  `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div class="border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">Custom Dues Performance</h3>
          </div>
          <div tabindex="0" role="region" aria-label="Custom dues report" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[44%] px-4 py-3">Custom Due</th>
                  <th scope="col" class="px-4 py-3">Collected</th>
                  <th scope="col" class="px-4 py-3">Outstanding</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${
                  customDues.length === 0
                    ? '<tr><td colspan="3" class="px-4 py-4 text-center text-slate-500">No custom dues recorded.</td></tr>'
                    : customDues
                        .map(
                          (d) => `
                    <tr>
                      <td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(d.dueName)}</td>
                      <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(d.totalAmountPaid))}</td>
                      <td class="px-4 py-3 font-semibold ${Number(d.totalOutstanding) > 0 ? 'text-rose-700' : 'text-emerald-700'}">${escapeHtml(formatNaira(d.totalOutstanding))}</td>
                    </tr>
                  `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  } catch (error) {
    overviewBox.innerHTML = renderError(error.message);
  }

  container.querySelector('#report-pdf-month').addEventListener('change', async (e) => {
    container.querySelector('#download-group-pdf-btn').textContent = pdfButtonLabel(e.target.value);
    await loadMonthKpis(e.target.value);
  });

  container.querySelector('#group-pdf-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const month = container.querySelector('#report-pdf-month').value;
    if (!month) return;
    const btn = container.querySelector('#download-group-pdf-btn');
    btn.disabled = true;
    btn.textContent = 'Generating PDF...';
    try {
      await downloadMonthlyGroupReport({
        fetchPage: (m, page) =>
          api.getMonthlyAnalytics(group.groupId, { month: m, page, limit: 100 }),
        groupName: group.groupName,
        lgaName: group.lgaName,
        stateName: group.stateName,
        month,
      });
      showToast('Monthly CDS PDF report downloaded.');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = pdfButtonLabel(month);
    }
  });
}
