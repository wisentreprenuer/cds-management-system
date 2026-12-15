import { api } from '../api/client.js';
import { escapeHtml, formatMonthLabel, formatNaira } from '../utils/format.js';
import { renderEmpty, renderError, renderKpiCard, renderLoading } from '../components/ui.js';

export async function renderDashboardView(container, group) {
  const canRecordPayment = ['treasurer', 'payment_recorder'].includes(group.role);
  const canManageMembers = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );
  let selectedMonth = new Date().toISOString().slice(0, 7);
  let dashboardData = null;
  let recentPage = 1;
  const RECENT_PAGE_SIZE = 10;

  function renderRecentPaymentsSection() {
    const card = container.querySelector('#dashboard-recent-card');
    if (!card || !dashboardData) return;

    const monthLabel = formatMonthLabel(dashboardData.currentMonth, 'long');
    const filtered = dashboardData.recentPayments || [];
    const totalPages = Math.max(1, Math.ceil(filtered.length / RECENT_PAGE_SIZE));
    if (recentPage > totalPages) recentPage = totalPages;
    const pageItems = filtered.slice(
      (recentPage - 1) * RECENT_PAGE_SIZE,
      recentPage * RECENT_PAGE_SIZE
    );

    card.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">Payments in ${escapeHtml(monthLabel)}</h3>
            <a href="#/payments" class="text-sm font-medium text-teal-700 hover:text-teal-800">View all</a>
          </div>
          ${
            pageItems.length === 0
              ? `<div class="p-6">${renderEmpty(`No payments recorded in ${monthLabel}.`)}</div>`
              : `
                <div tabindex="0" role="region" aria-label="Recent payments" class="table-wrapper">
                  <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
                    <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                      <tr>
                        <th scope="col" class="max-md:w-[44%] px-4 py-3">Member</th>
                        <th scope="col" class="px-4 py-3">Amount</th>
                        <th scope="col" class="max-md:w-[18%] px-4 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100 bg-white">
                      ${pageItems
                        .map(
                          (p) => `
                        <tr>
                          <td class="px-4 py-3 whitespace-nowrap"><span class="font-semibold text-slate-900">${escapeHtml(p.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(p.fullName || '—')}</span></td>
                          <td class="px-4 py-3 font-semibold text-emerald-700 whitespace-nowrap">${escapeHtml(formatNaira(p.amountReceived))}</td>
                          <td class="px-4 py-3 whitespace-nowrap"><a href="#/payments/${escapeHtml(p.id)}" aria-label="View payment from ${escapeHtml(p.stateCode)}" class="inline-block rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">View</a></td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
                <div class="flex items-center justify-between border-t border-slate-200 px-6 py-3 text-xs text-slate-600">
                  <span>Page ${recentPage} of ${totalPages} (${filtered.length} total)</span>
                  <div class="flex gap-2">
                    <button id="dashboard-recent-prev-btn" type="button" ${recentPage <= 1 ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</button>
                    <button id="dashboard-recent-next-btn" type="button" ${recentPage >= totalPages ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Next</button>
                  </div>
                </div>
              `
          }
    `;

    card.querySelector('#dashboard-recent-prev-btn')?.addEventListener('click', () => {
      if (recentPage > 1) {
        recentPage--;
        renderRecentPaymentsSection();
      }
    });
    card.querySelector('#dashboard-recent-next-btn')?.addEventListener('click', () => {
      if (recentPage < totalPages) {
        recentPage++;
        renderRecentPaymentsSection();
      }
    });
  }

  async function loadDashboard() {
    container.innerHTML = renderLoading('Loading dashboard summary...', 'dashboard');

    try {
      const res = await api.getDashboard(group.groupId, selectedMonth);
      const data = res.data;
      const monthly = data.monthlyPerformance.financials;
      const overall = data.overallFinancials;
      const monthLabel = formatMonthLabel(data.currentMonth, 'long');

      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 class="text-xl font-bold text-slate-900">Dashboard</h2>
              <div class="mt-1 flex flex-wrap items-center gap-2">
                <label for="dashboard-month-input" class="text-xs font-medium text-slate-600">Month:</label>
                <input
                  id="dashboard-month-input"
                  type="month"
                  value="${escapeHtml(selectedMonth)}"
                  class="min-w-[12rem] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800"
                />
              </div>
            </div>
          <div class="flex flex-wrap gap-2">
            ${
              canRecordPayment
                ? `<a href="#/payments" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Record Payment</a>`
                : ''
            }
            <a href="#/members" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">${canManageMembers ? 'Manage Members' : 'View Members'}</a>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          ${renderKpiCard({ label: `Monthly Collected (${monthLabel})`, value: formatNaira(monthly.collectedAmount), accent: 'text-emerald-700', hint: `Collection rate: ${monthly.collectionRate}%`, tier: 'primary' })}
          ${renderKpiCard({ label: `Total Outstanding (${monthLabel})`, value: formatNaira(monthly.outstandingAmount), accent: Number(monthly.outstandingAmount) > 0 ? 'text-rose-700' : 'text-emerald-700', hint: `Overall collected: ${formatNaira(overall.totalAmountCollected)}`, tier: 'primary' })}
          ${renderKpiCard({ label: `Monthly Expected (${monthLabel})`, value: formatNaira(monthly.expectedAmount), accent: 'text-slate-800', tier: 'default' })}
          ${renderKpiCard({ label: 'Active Members', value: String(data.activeMembers), hint: `${data.membersWithOutstandingDues} member(s) with outstanding balance`, tier: 'muted' })}
        </div>

        <div id="dashboard-recent-card" class="rounded-xl border border-slate-200 bg-white shadow-xs"></div>
      </div>
    `;

      dashboardData = data;
      recentPage = 1;
      renderRecentPaymentsSection();

      container.querySelector('#dashboard-month-input')?.addEventListener('change', (e) => {
        const nextMonth = e.target.value;
        if (!nextMonth) return;
        selectedMonth = nextMonth;
        loadDashboard();
      });

    } catch (error) {
      container.innerHTML = renderError(error.message);
    }
  }

  await loadDashboard();
}
