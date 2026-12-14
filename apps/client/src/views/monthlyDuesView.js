import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  statusBadge,
} from '../utils/format.js';
import { downloadMonthlyGroupReport } from '../utils/pdfReports.js';
import {
  buildDefaultersWhatsAppMessage,
  downloadDefaultersCsv,
} from '../utils/defaulterExport.js';
import {
  renderEmpty,
  renderError,
  renderKpiCard,
  renderLoading,
  showToast,
} from '../components/ui.js';

export async function renderMonthlyDuesView(container, group) {
  const canConfigure = ['admin', 'president', 'vice_president'].includes(group.role);
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);
  const state = {
    month: new Date().toISOString().slice(0, 7),
    status: '',
    page: 1,
    limit: 20,
  };
  const pdfButtonLabel = (month) =>
    month ? `Download ${formatMonthLabel(month, 'long')} Report PDF` : 'Download Monthly Report PDF';

  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Monthly CDS Dues</h2>
          <p class="text-sm text-slate-600">Track monthly compliance, waived exemptions, and dues rate history.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="monthly-export-defaulters-btn" type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-100 transition-colors">Export Defaulters CSV</button>
          <button id="monthly-copy-defaulters-btn" type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-100 transition-colors">Copy Defaulters for WhatsApp</button>
          <button id="monthly-download-pdf-btn" type="button" class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors">Download ${escapeHtml(formatMonthLabel(state.month, 'long'))} Report PDF</button>
          ${
            canRecord
              ? `<a href="#/payments" class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors">Record a payment</a>`
              : ''
          }
        </div>
      </div>

      <form id="monthly-filter-form" class="flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div class="w-full sm:w-auto sm:min-w-[210px]">
          <label for="monthly-month" class="block text-xs font-medium text-slate-600">Billing Month</label>
          <input id="monthly-month" type="month" value="${escapeHtml(state.month)}" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div class="w-full sm:w-auto">
          <label for="monthly-status" class="block text-xs font-medium text-slate-600">Payment Status</label>
          <select id="monthly-status" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">All</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
            <option value="waived">Waived</option>
          </select>
        </div>
      </form>

      <div id="monthly-analytics-container"></div>

      ${
        canConfigure
          ? `<div id="monthly-config-container" class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"></div>`
          : ''
      }
    </div>
  `;

  const analyticsContainer = container.querySelector('#monthly-analytics-container');
  const configContainer = container.querySelector('#monthly-config-container');

  const applyMonthlyFilters = async () => {
    state.month = container.querySelector('#monthly-month').value;
    state.status = container.querySelector('#monthly-status').value;
    state.page = 1;
    const pdfBtn = container.querySelector('#monthly-download-pdf-btn');
    if (pdfBtn) pdfBtn.textContent = pdfButtonLabel(state.month);
    await loadAnalytics();
  };

  container.querySelector('#monthly-download-pdf-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const month = state.month;
    if (!month) return;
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

  // Defaulters = members with outstanding (> 0) obligations attributed to the
  // selected month (monthly dues + any other obligations due that month,
  // summed per member server-side). Independent of the status filter above.
  async function fetchMonthDefaulters() {
    const res = await api.getMonthlyDefaulters(group.groupId, state.month);
    return res.data?.members || [];
  }

  container.querySelector('#monthly-export-defaulters-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Preparing CSV...';
    try {
      const members = await fetchMonthDefaulters();
      if (!members.length) {
        showToast(`No defaulters for ${formatMonthLabel(state.month, 'long')}.`);
        return;
      }
      downloadDefaultersCsv(members, state.month);
      showToast(`Exported ${members.length} defaulter(s) for ${formatMonthLabel(state.month, 'long')}.`);
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  container.querySelector('#monthly-copy-defaulters-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Preparing list...';
    try {
      const members = await fetchMonthDefaulters();
      await navigator.clipboard.writeText(
        buildDefaultersWhatsAppMessage(members, state.month)
      );
      showToast(
        members.length
          ? `Copied ${members.length} defaulter(s) — ready to paste into WhatsApp.`
          : 'Copied: no defaulters message.'
      );
    } catch (error) {
      showToast(error.message || 'Could not copy the defaulters list.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  container.querySelector('#monthly-filter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await applyMonthlyFilters();
  });

  container.querySelector('#monthly-month').addEventListener('change', applyMonthlyFilters);
  container.querySelector('#monthly-status').addEventListener('change', applyMonthlyFilters);

  async function loadAnalytics() {
    analyticsContainer.innerHTML = renderLoading('Loading monthly dues...');
    try {
      const res = await api.getMonthlyAnalytics(group.groupId, state);
      const { financials, compliance, members, pagination } = res.data;

      analyticsContainer.innerHTML = `
        <div class="space-y-6">
          <div class="grid gap-4 sm:grid-cols-3">
            ${renderKpiCard({ label: 'Expected', value: formatNaira(financials.expectedAmount), hint: `${compliance.eligibleMembers} obligation(s)` })}
            ${renderKpiCard({ label: 'Collected', value: formatNaira(financials.collectedAmount), accent: 'text-emerald-700', hint: `Rate: ${financials.collectionRate}%` })}
            ${renderKpiCard({ label: 'Outstanding', value: formatNaira(financials.outstandingAmount), accent: Number(financials.outstandingAmount) > 0 ? 'text-rose-700' : 'text-emerald-700', hint: `${compliance.unpaidMembers} unpaid, ${compliance.partiallyPaidMembers} partial` })}
          </div>

          ${
            members.length === 0
              ? renderEmpty('No monthly obligations found for this month and filter.')
              : `
                <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
                  <div tabindex="0" role="region" aria-label="Monthly dues breakdown" class="table-wrapper">
                    <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
                      <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                        <tr>
                          <th scope="col" class="max-md:w-[44%] px-4 py-3">Member</th>
                          <th scope="col" class="px-4 py-3">Paid</th>
                          <th scope="col" class="px-4 py-3">Outstanding</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-100 bg-white">
                        ${members
                          .map(
                            (m) => `
                          <tr>
                            <td class="px-4 py-3 whitespace-nowrap">
                              <span class="font-semibold text-slate-900">${escapeHtml(m.stateCode)}</span><br>
                              <span class="text-xs text-slate-500">${escapeHtml(m.fullName || '—')}</span>
                              <div class="mt-1">${statusBadge(m.status, { compact: true })}</div>
                            </td>
                            <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(m.amountPaid))}</td>
                            <td class="px-4 py-3 font-semibold">${escapeHtml(formatNaira(m.outstandingBalance))}</td>
                          </tr>
                        `
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>
                  <div class="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                    <span>Page ${pagination.currentPage} of ${pagination.totalPages || 1} (${pagination.totalMembers} total)</span>
                    <div class="flex gap-2">
                      <button id="monthly-prev-btn" type="button" ${!pagination.hasPreviousPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</button>
                      <button id="monthly-next-btn" type="button" ${!pagination.hasNextPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Next</button>
                    </div>
                  </div>
                </div>
              `
          }
        </div>
      `;

      const prevBtn = analyticsContainer.querySelector('#monthly-prev-btn');
      const nextBtn = analyticsContainer.querySelector('#monthly-next-btn');
      if (prevBtn && pagination.hasPreviousPage) {
        prevBtn.addEventListener('click', () => {
          state.page--;
          loadAnalytics();
        });
      }
      if (nextBtn && pagination.hasNextPage) {
        nextBtn.addEventListener('click', () => {
          state.page++;
          loadAnalytics();
        });
      }
    } catch (error) {
      analyticsContainer.innerHTML = renderError(error.message);
    }
  }

  async function loadConfig() {
    if (!configContainer) return;
    try {
      const res = await api.getMonthlyDueConfig(group.groupId);
      const { due, history } = res.data;

      configContainer.innerHTML = `
        <div class="grid gap-6 lg:grid-cols-2">
          <div>
            <h3 class="text-base font-semibold text-slate-900">Monthly Dues Rate Configuration</h3>
            <p class="mt-1 text-xs text-slate-600">Current configured rate: <strong>${due ? escapeHtml(formatNaira(due.currentAmount)) : 'Not configured'}</strong></p>
            <form id="rate-update-form" class="mt-4 space-y-3">
              <div>
                <label for="rate-amount" class="block text-xs font-medium text-slate-600">New Monthly Amount (₦) *</label>
                <input id="rate-amount" name="amount" type="number" step="0.01" min="1" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label for="rate-month" class="block text-xs font-medium text-slate-600">Effective From Month *</label>
                <input id="rate-month" name="effectiveMonth" type="month" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <button type="submit" class="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900">Schedule New Rate</button>
            </form>
          </div>
          <div>
            <h4 class="text-sm font-semibold text-slate-900">Rate History</h4>
            <ul class="mt-3 divide-y divide-slate-100 text-sm">
              ${
                history.length === 0
                  ? '<li class="py-2 text-slate-500">No historical rate entries.</li>'
                  : history
                      .map(
                        (h) => `
                  <li class="flex items-center justify-between py-2">
                    <span class="font-medium text-slate-900">${escapeHtml(formatNaira(h.amount))}</span>
                    <span class="text-xs text-slate-500">Effective ${escapeHtml(formatDate(h.effectiveFrom))}</span>
                  </li>
                `
                      )
                      .join('')
              }
            </ul>
          </div>
        </div>
      `;

      configContainer.querySelector('#rate-update-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.addMonthlyDueRate(group.groupId, {
            amount: Number(fd.get('amount')),
            effectiveMonth: fd.get('effectiveMonth'),
          });
          showToast('Monthly dues rate updated.');
          await loadConfig();
        } catch (error) {
          showToast(error.message, 'error');
        }
      });
    } catch (error) {
      configContainer.innerHTML = renderError(error.message);
    }
  }

  await Promise.all([loadAnalytics(), loadConfig()]);
}
