import { api } from '../api/client.js';
import { escapeHtml, formatDate, formatNaira, statusBadge } from '../utils/format.js';
import { renderError, renderKpiCard, renderLoading } from '../components/ui.js';

export async function renderReportsView(container, group) {
  const currentMonth = new Date().toISOString().slice(0, 7);

  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold text-slate-900">Reports & Financial Analytics</h2>
        <p class="text-sm text-slate-600">Inspect group-wide financial performance, custom dues, and member statements.</p>
      </div>

      <div id="reports-overview">${renderLoading('Loading reports...')}</div>

      <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <h3 class="text-base font-semibold text-slate-900">Member Financial Statement Lookup</h3>
        <form id="member-statement-form" class="flex flex-wrap items-end gap-3">
          <div>
            <label for="stmt-code" class="block text-xs font-medium text-slate-600">State Code</label>
            <input id="stmt-code" required autocorrect="off" autocapitalize="characters" placeholder="e.g. TEST001" class="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <button type="submit" class="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900">Generate Statement</button>
        </form>
        <div id="member-statement-result"></div>
      </div>
    </div>
  `;

  const overviewBox = container.querySelector('#reports-overview');
  const stmtResult = container.querySelector('#member-statement-result');

  try {
    const [dashRes, duesRes] = await Promise.all([
      api.getDashboard(group.groupId, currentMonth),
      api.getCustomDues(group.groupId),
    ]);
    const dash = dashRes.data;
    const customDues = duesRes.data || [];

    overviewBox.innerHTML = `
      <div class="space-y-6">
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          ${renderKpiCard({ label: 'All-Time Due', value: formatNaira(dash.overallFinancials.totalAmountDue) })}
          ${renderKpiCard({ label: 'All-Time Collected', value: formatNaira(dash.overallFinancials.totalAmountCollected), accent: 'text-emerald-700' })}
          ${renderKpiCard({ label: 'All-Time Waived', value: formatNaira(dash.overallFinancials.totalAmountWaived), accent: 'text-sky-700' })}
          ${renderKpiCard({ label: 'All-Time Outstanding', value: formatNaira(dash.overallFinancials.totalOutstanding), accent: Number(dash.overallFinancials.totalOutstanding) > 0 ? 'text-rose-700' : 'text-emerald-700' })}
        </div>

        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div class="border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">Custom Dues Performance</h3>
          </div>
          <div tabindex="0" role="region" aria-label="Custom dues report" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Custom Due</th>
                  <th scope="col" class="px-4 py-3">Assigned</th>
                  <th scope="col" class="px-4 py-3">Total Due</th>
                  <th scope="col" class="px-4 py-3">Collected</th>
                  <th scope="col" class="px-4 py-3">Waived</th>
                  <th scope="col" class="px-4 py-3">Outstanding</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${
                  customDues.length === 0
                    ? '<tr><td colspan="6" class="px-4 py-4 text-center text-slate-500">No custom dues recorded.</td></tr>'
                    : customDues
                        .map(
                          (d) => `
                    <tr>
                      <td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(d.dueName)}</td>
                      <td class="px-4 py-3">${d.assignedMembers}</td>
                      <td class="px-4 py-3">${escapeHtml(formatNaira(d.totalAmountDue))}</td>
                      <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(d.totalAmountPaid))}</td>
                      <td class="px-4 py-3 text-sky-700">${escapeHtml(formatNaira(d.totalAmountWaived))}</td>
                      <td class="px-4 py-3 font-semibold">${escapeHtml(formatNaira(d.totalOutstanding))}</td>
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

  container.querySelector('#member-statement-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = container.querySelector('#stmt-code').value.trim();
    stmtResult.innerHTML = renderLoading('Generating statement...');
    try {
      const res = await api.getMemberFinancialSummary(group.groupId, code);
      const { member, obligations, payments } = res.data;
      stmtResult.innerHTML = `
        <div class="space-y-4 pt-2">
          <div class="flex items-center gap-3">
            <span class="font-bold text-slate-900">${escapeHtml(member.stateCode)}</span>
            ${statusBadge(member.membershipStatus)}
          </div>
          <div tabindex="0" role="region" aria-label="Member obligations statement" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-3 py-2">Due</th>
                  <th scope="col" class="px-3 py-2">Period</th>
                  <th scope="col" class="px-3 py-2">Due</th>
                  <th scope="col" class="px-3 py-2">Paid</th>
                  <th scope="col" class="px-3 py-2">Waived</th>
                  <th scope="col" class="px-3 py-2">Outstanding</th>
                  <th scope="col" class="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${obligations
                  .map(
                    (o) => `
                  <tr>
                    <td class="px-3 py-2 font-medium">${escapeHtml(o.dueName)}</td>
                    <td class="px-3 py-2">${escapeHtml(o.billingPeriod || formatDate(o.dueDate))}</td>
                    <td class="px-3 py-2">${escapeHtml(formatNaira(o.amountDue))}</td>
                    <td class="px-3 py-2 text-emerald-700">${escapeHtml(formatNaira(o.amountPaid))}</td>
                    <td class="px-3 py-2 text-sky-700">${escapeHtml(formatNaira(o.amountWaived))}</td>
                    <td class="px-3 py-2 font-semibold">${escapeHtml(formatNaira(o.outstandingBalance))}</td>
                    <td class="px-3 py-2">${statusBadge(o.status)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <p class="text-xs text-slate-600">Payments recorded: ${payments.length}</p>
        </div>
      `;
    } catch (error) {
      stmtResult.innerHTML = renderError(error.message);
    }
  });
}
