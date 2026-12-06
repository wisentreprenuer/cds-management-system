import { api } from '../api/client.js';
import { escapeHtml, formatDate, formatNaira, formatNetDue, statusBadge } from '../utils/format.js';
import { downloadMemberStatementPdf, downloadMonthlyGroupPdf } from '../utils/pdfReports.js';
import { renderError, renderKpiCard, renderLoading, showToast } from '../components/ui.js';

export async function renderReportsView(container, group) {
  const currentMonth = new Date().toISOString().slice(0, 7);

  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold text-slate-900">Reports & Financial Analytics</h2>
        <p class="text-sm text-slate-600">Inspect group-wide financial performance, custom dues, and member statements.</p>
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
          <button id="download-group-pdf-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Download Monthly PDF</button>
        </form>
      </div>

      <div id="reports-overview">${renderLoading('Loading reports...')}</div>

      <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <h3 class="text-base font-semibold text-slate-900">Member Financial Statement Lookup</h3>
        <form id="member-statement-form" class="flex flex-wrap items-end gap-3">
          <div>
            <label for="stmt-code" class="block text-xs font-medium text-slate-600">State Code</label>
            <input id="stmt-code" required autocorrect="off" autocapitalize="characters" placeholder="e.g. TEST001" class="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <button id="generate-statement-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors">Generate Statement</button>
          <button id="check-owing-btn" type="button" class="rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors">Check if Owing</button>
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
        <div class="grid gap-4 sm:grid-cols-3">
          ${renderKpiCard({ label: 'All-Time Due', value: formatNaira(dash.overallFinancials.totalAmountDue) })}
          ${renderKpiCard({ label: 'All-Time Collected', value: formatNaira(dash.overallFinancials.totalAmountCollected), accent: 'text-emerald-700' })}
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
                  <th scope="col" class="px-4 py-3">Outstanding</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${
                  customDues.length === 0
                    ? '<tr><td colspan="5" class="px-4 py-4 text-center text-slate-500">No custom dues recorded.</td></tr>'
                    : customDues
                        .map(
                          (d) => `
                    <tr>
                      <td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(d.dueName)}</td>
                      <td class="px-4 py-3">${d.assignedMembers}</td>
                      <td class="px-4 py-3">${escapeHtml(formatNetDue(d.totalAmountDue, d.totalAmountWaived))}</td>
                      <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(d.totalAmountPaid))}</td>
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

  container.querySelector('#group-pdf-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const month = container.querySelector('#report-pdf-month').value;
    if (!month) return;
    const btn = container.querySelector('#download-group-pdf-btn');
    btn.disabled = true;
    btn.textContent = 'Generating PDF...';
    try {
      const firstPage = await api.getMonthlyAnalytics(group.groupId, {
        month,
        page: 1,
        limit: 100,
      });
      const { financials, compliance, pagination } = firstPage.data;
      let allMembers = [...(firstPage.data.members || [])];
      for (let p = 2; p <= (pagination?.totalPages || 1); p++) {
        const nextRes = await api.getMonthlyAnalytics(group.groupId, {
          month,
          page: p,
          limit: 100,
        });
        allMembers = allMembers.concat(nextRes.data.members || []);
      }
      await downloadMonthlyGroupPdf({
        groupName: group.groupName,
        lgaName: group.lgaName,
        stateName: group.stateName,
        month,
        financials,
        compliance,
        members: allMembers,
      });
      showToast('Monthly CDS PDF report downloaded.');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download Monthly PDF';
    }
  });

  const checkOwingBtn = container.querySelector('#check-owing-btn');
  const generateStmtBtn = container.querySelector('#generate-statement-btn');

  checkOwingBtn.addEventListener('click', async () => {
    const code = container.querySelector('#stmt-code').value.trim();
    if (!code) {
      showToast('Enter a State Code first.', 'warning');
      return;
    }
    checkOwingBtn.disabled = true;
    checkOwingBtn.textContent = 'Checking...';
    stmtResult.innerHTML = renderLoading('Checking member balance...');
    try {
      const res = await api.getMemberFinancialSummary(group.groupId, code);
      const { member, obligations } = res.data;
      const unpaid = (obligations || []).filter((o) => Number(o.outstandingBalance) > 0);
      const totalOutstanding = unpaid.reduce(
        (sum, o) => sum + Number(o.outstandingBalance || 0),
        0
      );

      stmtResult.innerHTML = `
        <div class="rounded-xl border ${totalOutstanding > 0 ? 'border-rose-200 bg-rose-50/70' : 'border-emerald-200 bg-emerald-50/70'} p-4 flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-bold text-slate-900">${escapeHtml(member.stateCode)}</span>
              ${member.fullName ? `<span class="text-sm text-slate-600">${escapeHtml(member.fullName)}</span>` : ''}
              ${statusBadge(member.membershipStatus)}
            </div>
            <p class="text-xs ${totalOutstanding > 0 ? 'text-rose-800' : 'text-emerald-800'}">
              ${
                totalOutstanding > 0
                  ? `Owing ${unpaid.length} unpaid due(s).`
                  : 'All dues are settled — no outstanding balance.'
              }
            </p>
          </div>
          <div class="text-right">
            <p class="text-[11px] font-semibold uppercase tracking-wide ${totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700'}">
              ${totalOutstanding > 0 ? 'Owing' : 'Not Owing'}
            </p>
            <p class="text-xl font-extrabold ${totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700'}">
              ${escapeHtml(formatNaira(totalOutstanding))}
            </p>
          </div>
        </div>
      `;
    } catch (error) {
      stmtResult.innerHTML = renderError(error.message);
    } finally {
      checkOwingBtn.disabled = false;
      checkOwingBtn.textContent = 'Check if Owing';
    }
  });

  container.querySelector('#member-statement-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = container.querySelector('#stmt-code').value.trim();
    generateStmtBtn.disabled = true;
    generateStmtBtn.textContent = 'Generating...';
    stmtResult.innerHTML = renderLoading('Generating statement...');
    try {
      const res = await api.getMemberFinancialSummary(group.groupId, code);
      const { member, obligations, payments } = res.data;
      stmtResult.innerHTML = `
        <div class="space-y-4 pt-2">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <div>
                <span class="font-bold text-slate-900">${escapeHtml(member.stateCode)}</span>
                ${member.fullName ? `<span class="ml-1.5 text-sm text-slate-500">${escapeHtml(member.fullName)}</span>` : ''}
              </div>
              ${statusBadge(member.membershipStatus)}
            </div>
            <button id="download-member-pdf-btn" type="button" class="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800">Download Member PDF</button>
          </div>
          <div tabindex="0" role="region" aria-label="Member obligations statement" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-3 py-2">Due</th>
                  <th scope="col" class="px-3 py-2">Period</th>
                  <th scope="col" class="px-3 py-2">Due</th>
                  <th scope="col" class="px-3 py-2">Paid</th>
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
                    <td class="px-3 py-2">${escapeHtml(formatNetDue(o.amountDue, o.amountWaived))}</td>
                    <td class="px-3 py-2 text-emerald-700">${escapeHtml(formatNaira(o.amountPaid))}</td>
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

      stmtResult.querySelector('#download-member-pdf-btn')?.addEventListener('click', async (pdfBtnEvent) => {
        const pdfBtn = pdfBtnEvent.currentTarget;
        pdfBtn.disabled = true;
        pdfBtn.textContent = 'Generating PDF...';
        try {
          await downloadMemberStatementPdf({
            groupName: group.groupName,
            lgaName: group.lgaName,
            stateName: group.stateName,
            member,
            obligations,
            payments,
          });
          showToast('Member statement PDF downloaded.');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          pdfBtn.disabled = false;
          pdfBtn.textContent = 'Download Member PDF';
        }
      });
    } catch (error) {
      stmtResult.innerHTML = renderError(error.message);
    } finally {
      generateStmtBtn.disabled = false;
      generateStmtBtn.textContent = 'Generate Statement';
    }
  });
}
