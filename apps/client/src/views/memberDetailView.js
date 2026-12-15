import { api } from '../api/client.js';
import {
  attachAutoCapitalize,
  batchOptionsHtml,
  escapeHtml,
  formatDate,
  formatNaira,
  formatNetDue,
  normalizeCallUpNumber,
  normalizeFullName,
  statusBadge,
  syncBatchSelect,
} from '../utils/format.js';
import { downloadMemberStatementPdf } from '../utils/pdfReports.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderMemberDetailView(container, group, membershipId) {
  const canEdit = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );
  const canClear = group.role === 'treasurer';
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);

  async function load() {
    container.innerHTML = renderLoading('Loading Corp Member details...', 'detail');
    try {
      const detailRes = await api.getMemberDetails(group.groupId, membershipId);
      const d = detailRes.data;
      const finRes = await api.getMemberFinancialSummary(group.groupId, d.members.state_code);
      const fin = finRes.data;
      const unpaidObligations = (fin.obligations || []).filter(
        (o) => Number(o.outstandingBalance) > 0
      );
      const totalOutstanding = (fin.obligations || []).reduce(
        (sum, o) => sum + Number(o.outstandingBalance || 0),
        0
      );
      const isCleared = Boolean(d.cleared_at);
      const today = new Date().toISOString().slice(0, 10);
      const activePositions = (d.leadershipAssignments || [])
        .filter((a) => !a.ends_on || String(a.ends_on).slice(0, 10) >= today)
        .map((a) => a.position)
        .filter(Boolean);
      const positionLabel =
        activePositions.length > 0 ? [...new Set(activePositions)].join(', ') : 'Member';
      const hasPosition = activePositions.length > 0;
      const multiSelectLabel = hasPosition
        ? 'Select Obligations to Waive'
        : 'Select Obligations to Pay';
      const multiActionLabel = hasPosition ? 'Waive Selected' : 'Mark Selected as Paid';
      const currentMonth = new Date().toISOString().slice(0, 7);
      const passOutMonth = d.service_end_date ? String(d.service_end_date).slice(0, 7) : '';
      const hasReachedPassOutMonth = Boolean(passOutMonth) && currentMonth >= passOutMonth;
      const clearBlockReason = !hasReachedPassOutMonth
        ? 'Cannot clear member before their passing-out month'
        : totalOutstanding > 0
          ? 'Member must settle all outstanding dues before clearance'
          : '';

      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex items-center justify-between gap-3">
            <a
              href="#/members"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
              Back to Members
            </a>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 class="text-xl font-bold text-slate-900">${escapeHtml(d.members.full_name)}</h2>
                <div class="mt-1.5 flex flex-wrap items-center gap-2.5">
                  <p class="text-sm font-semibold text-teal-700">${escapeHtml(d.members.state_code)}</p>
                  ${statusBadge(d.status)}
                  ${
                    isCleared
                      ? `<span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">Cleared (${escapeHtml(formatDate(d.cleared_at))})</span>`
                      : `<span class="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-500/20">Not Cleared</span>`
                  }
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-3">
                ${
                  canClear && !isCleared && ['active', 'completed'].includes(d.status)
                    ? `<button id="clear-member-btn" type="button" ${clearBlockReason ? `disabled title="${escapeHtml(clearBlockReason)}"` : ''} class="rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed">Clear Member</button>`
                    : ''
                }
                <button id="download-member-detail-pdf-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Download Report (PDF)</button>
              </div>
            </div>

            <dl class="mt-4 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt class="text-xs font-medium text-slate-500">Call-up Number</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(d.members.call_up_number || '—')}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Phone Number</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(d.members.phone_number || '—')}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Batch</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${d.members.batch ? `Batch ${escapeHtml(d.members.batch)}` : '—'}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Position</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(positionLabel)}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Joined Date</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(formatDate(d.joined_on))}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Passing-Out Date</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(formatDate(d.service_end_date))}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Total Outstanding</dt>
                <dd id="member-total-outstanding" class="mt-0.5 font-semibold ${totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700'}">${totalOutstanding > 0 ? escapeHtml(formatNaira(totalOutstanding)) : '₦0.00'}</dd>
              </div>
              ${
                d.left_on
                  ? `
                <div>
                  <dt class="text-xs font-medium text-slate-500">Left Date</dt>
                  <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(formatDate(d.left_on))}</dd>
                </div>
              `
                  : ''
              }
            </dl>
          </div>

          ${
            canEdit
              ? `
            <div class="grid gap-6 md:grid-cols-2">
              <form id="edit-member-form" class="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 class="text-base font-semibold text-slate-900">Edit Member Details</h3>
                <div>
                  <label for="edit-state-code" class="block text-xs font-medium text-slate-600">NYSC State Code</label>
                  <input id="edit-state-code" name="stateCode" value="${escapeHtml(d.members.state_code || '')}" required autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label for="edit-callup" class="block text-xs font-medium text-slate-600">Call-up Number</label>
                  <input id="edit-callup" name="callUpNumber" value="${escapeHtml(d.members.call_up_number || '')}" required autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label for="edit-fullname" class="block text-xs font-medium text-slate-600">Full Name</label>
                  <input id="edit-fullname" name="fullName" value="${escapeHtml(d.members.full_name)}" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label for="edit-phone" class="block text-xs font-medium text-slate-600">Phone Number</label>
                  <input id="edit-phone" name="phoneNumber" type="tel" value="${escapeHtml(d.members.phone_number || '')}" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label for="edit-batch" class="block text-xs font-medium text-slate-600">Batch</label>
                  <select id="edit-batch" name="batch" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    ${batchOptionsHtml({ selected: d.members.batch || '' })}
                  </select>
                  <p class="mt-1 text-[11px] text-slate-500">Leave blank if the stream is not yet confirmed. Must match the State Code letter.</p>
                </div>
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="edit-joined" class="block text-xs font-medium text-slate-600">Joined Date</label>
                    <input id="edit-joined" name="joinedOn" type="date" value="${escapeHtml(formatDate(d.joined_on) === '—' ? '' : formatDate(d.joined_on))}" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label for="edit-end" class="block text-xs font-medium text-slate-600">Passing-Out Date</label>
                    <input id="edit-end" name="serviceEndDate" type="date" value="${escapeHtml(formatDate(d.service_end_date) === '—' ? '' : formatDate(d.service_end_date))}" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>
                <button id="save-member-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Save Changes</button>
              </form>

              ${
                d.status === 'active'
                  ? `
                <form id="relocate-member-form" class="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-5 shadow-xs">
                  <h3 class="text-base font-semibold text-amber-900">Mark Member as Relocated</h3>
                  <p class="text-xs text-amber-800">Marks membership as relocated, waives remaining balance for the departure month, stops future monthly dues, and revokes admin roles.</p>
                  <div>
                    <label for="relocate-date" class="block text-xs font-medium text-amber-900">Departure Date *</label>
                    <input id="relocate-date" name="relocationDate" type="date" required class="mt-1 block w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" />
                  </div>
                  <button id="relocate-member-btn" type="submit" class="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800">Confirm Relocation</button>
                </form>
              `
                  : ''
              }
            </div>
          `
              : ''
          }

          <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <h3 class="text-base font-semibold text-slate-900">Dues Obligations (${fin.obligations.length})</h3>
              ${
                canRecord && unpaidObligations.length > 0
                  ? `<button id="toggle-multi-pay-btn" type="button" class="rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition">${multiSelectLabel}</button>`
                  : ''
              }
            </div>
            ${
              canRecord && unpaidObligations.length > 0
                ? `
              <div id="multi-pay-bar" class="hidden border-b border-slate-200 bg-slate-50 px-5 py-3.5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div class="flex flex-wrap items-center gap-2">
                    <button id="ob-select-all-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100">Mark All (${unpaidObligations.length})</button>
                    <button id="ob-clear-all-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100">Clear</button>
                    <span id="ob-selected-summary" class="text-xs font-semibold text-teal-700">0 selected — ₦0.00</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button id="ob-mark-paid-btn" type="button" disabled class="rounded-lg ${hasPosition ? 'bg-amber-700 hover:bg-amber-800' : 'bg-teal-700 hover:bg-teal-800'} px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed transition">${multiActionLabel}</button>
                  </div>
                </div>
              </div>
            `
                : ''
            }
            ${
              fin.obligations.length === 0
                ? `<div class="p-5">${renderEmpty('No obligations recorded for this member.')}</div>`
                : `
              <div tabindex="0" role="region" aria-label="Member obligations" class="table-wrapper">
                <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                    <tr>
                      ${canRecord && unpaidObligations.length > 0 ? '<th scope="col" class="ob-select-col hidden w-10 px-4 py-3">Select</th>' : ''}
                      <th scope="col" class="max-md:w-[48%] px-4 py-3">Due</th>
                      <th scope="col" class="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 bg-white">
                    ${fin.obligations
                      .map((o) => {
                        const isUnpaid = Number(o.outstandingBalance) > 0;
                        return `
                      <tr>
                        ${
                          canRecord && unpaidObligations.length > 0
                            ? `<td class="ob-select-col hidden px-4 py-3">
                                ${
                                  isUnpaid
                                    ? `<label class="inline-flex items-center cursor-pointer select-none">
                                        <input type="checkbox" class="ob-select-check peer sr-only" data-id="${escapeHtml(o.id)}" data-amount="${escapeHtml(o.outstandingBalance)}" />
                                        <span class="flex h-5 w-5 items-center justify-center rounded-md border-2 border-slate-300 bg-white text-transparent transition peer-checked:border-teal-600 peer-checked:bg-teal-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-teal-500">
                                          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                            <polyline points="20 6 9 17 4 12" />
                                          </svg>
                                        </span>
                                      </label>`
                                    : '<span class="text-slate-400">—</span>'
                                }
                              </td>`
                            : ''
                        }
                        <td class="px-4 py-3 whitespace-nowrap">
                          <span class="font-medium text-slate-900">${escapeHtml(o.dueName)}</span><br>
                          <span class="font-normal text-slate-400">${escapeHtml(o.billingPeriod || formatDate(o.dueDate))}</span><br>
                          <span class="font-medium text-slate-500">${escapeHtml(formatNetDue(o.amountDue, o.amountWaived))} due</span>
                        </td>
                        <td class="px-4 py-3">
                          <div class="flex flex-wrap items-center gap-1.5">
                            ${statusBadge(o.status)}
                            ${
                              canRecord
                                ? `<button
                                    type="button"
                                    aria-label="Change status for ${escapeHtml(o.dueName)}"
                                    title="Change status"
                                    data-obligation-id="${escapeHtml(o.id)}"
                                    data-due-name="${escapeHtml(o.dueName)}"
                                    data-due-period="${escapeHtml(o.billingPeriod || formatDate(o.dueDate))}"
                                    data-current-status="${escapeHtml(o.status)}"
                                    class="ob-edit-status-btn inline-flex items-center justify-center rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-teal-700 transition"
                                  >
                                    <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                      <path d="M12 20h9" />
                                      <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                    </svg>
                                  </button>`
                                : ''
                            }
                          </div>
                        </td>
                      </tr>
                    `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
            }
          </div>

          <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div class="border-b border-slate-200 px-5 py-4">
              <h3 class="text-base font-semibold text-slate-900">Payment History (${fin.payments.length})</h3>
            </div>
            ${
              fin.payments.length === 0
                ? `<div class="p-5">${renderEmpty('No payments recorded for this member.')}</div>`
                : `
              <div tabindex="0" role="region" aria-label="Member payment history" class="table-wrapper">
                <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                    <tr>
                      <th scope="col" class="max-md:w-[45%] px-4 py-3">Amount Paid</th>
                      <th scope="col" class="px-4 py-3">Reference</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 bg-white">
                    ${fin.payments
                      .map(
                        (p) => `
                      <tr>
                        <td class="px-4 py-3 whitespace-nowrap">
                          <span class="font-semibold text-emerald-700">${escapeHtml(formatNaira(p.amountReceived))}</span><br>
                          <span class="font-normal capitalize text-slate-400">${p.paymentMethod ? `${escapeHtml(String(p.paymentMethod).replace(/_/g, ' '))} · ` : ''}${escapeHtml(formatDate(p.receivedAt))}</span>
                        </td>
                        <td class="px-4 py-3 text-slate-500">${escapeHtml(p.reference || '—')}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
            }
          </div>
        </div>
      `;

      container.querySelector('#download-member-detail-pdf-btn')?.addEventListener('click', async (e) => {
        const pdfBtn = e.currentTarget;
        pdfBtn.disabled = true;
        pdfBtn.textContent = 'Generating PDF...';
        try {
          await downloadMemberStatementPdf({
            groupName: group.groupName,
            lgaName: group.lgaName,
            stateName: group.stateName,
            member: {
              stateCode: d.members.state_code,
              fullName: d.members.full_name,
              membershipStatus: d.status,
            },
            obligations: fin.obligations,
            payments: fin.payments,
          });
          showToast('Member report PDF downloaded.');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          pdfBtn.disabled = false;
          pdfBtn.textContent = 'Download Report (PDF)';
        }
      });

      if (canRecord && unpaidObligations.length > 0) {
        const toggleMultiBtn = container.querySelector('#toggle-multi-pay-btn');
        const multiPayBar = container.querySelector('#multi-pay-bar');
        const selectCols = container.querySelectorAll('.ob-select-col');
        const checks = [...container.querySelectorAll('.ob-select-check')];
        const selectAllBtn = container.querySelector('#ob-select-all-btn');
        const clearAllBtn = container.querySelector('#ob-clear-all-btn');
        const summaryEl = container.querySelector('#ob-selected-summary');
        const markPaidBtn = container.querySelector('#ob-mark-paid-btn');

        const syncMultiPaySummary = () => {
          const checked = checks.filter((cb) => cb.checked);
          const total = checked.reduce((sum, cb) => sum + Number(cb.dataset.amount || 0), 0);
          if (summaryEl) {
            summaryEl.textContent = `${checked.length} selected — ${formatNaira(total)}`;
          }
          if (markPaidBtn) {
            markPaidBtn.disabled = checked.length === 0;
          }
        };

        toggleMultiBtn?.addEventListener('click', () => {
          const isOpening = multiPayBar?.classList.contains('hidden');
          multiPayBar?.classList.toggle('hidden', !isOpening);
          selectCols.forEach((col) => col.classList.toggle('hidden', !isOpening));
          toggleMultiBtn.textContent = isOpening ? 'Cancel Selection' : multiSelectLabel;
          if (!isOpening) {
            checks.forEach((cb) => {
              cb.checked = false;
            });
            syncMultiPaySummary();
          }
        });

        checks.forEach((cb) => cb.addEventListener('change', syncMultiPaySummary));

        selectAllBtn?.addEventListener('click', () => {
          checks.forEach((cb) => {
            cb.checked = true;
          });
          syncMultiPaySummary();
        });

        clearAllBtn?.addEventListener('click', () => {
          checks.forEach((cb) => {
            cb.checked = false;
          });
          syncMultiPaySummary();
        });

        markPaidBtn?.addEventListener('click', async () => {
          const checked = checks.filter((cb) => cb.checked);
          if (!checked.length) return;
          markPaidBtn.disabled = true;
          markPaidBtn.textContent = hasPosition ? 'Waiving...' : 'Recording...';
          try {
            if (hasPosition) {
              const obligationIds = checked.map((cb) => cb.dataset.id);
              const res = await api.waiveMemberObligations(group.groupId, membershipId, obligationIds);
              showToast(`Waived ${res.data?.waivedCount ?? obligationIds.length} obligation(s).`);
            } else {
              const allocations = checked.map((cb) => ({
                obligationId: cb.dataset.id,
                amount: Number(cb.dataset.amount || 0),
              }));
              const amountReceived = Number(
                allocations.reduce((sum, a) => sum + a.amount, 0).toFixed(2)
              );
              await api.recordPayment(group.groupId, {
                stateCode: d.members.state_code,
                amountReceived,
                paymentMethod: 'bank_transfer',
                allocations,
              });
              showToast(`Recorded payment for ${allocations.length} obligation(s).`);
            }
            await load();
          } catch (error) {
            showToast(error.message, 'error');
            markPaidBtn.disabled = false;
            markPaidBtn.textContent = multiActionLabel;
          }
        });
      }

      if (canRecord) {
        let statusDialog = container.querySelector('#ob-status-dialog');
        if (!statusDialog) {
          statusDialog = document.createElement('dialog');
          statusDialog.id = 'ob-status-dialog';
          statusDialog.setAttribute('closedby', 'any');
          statusDialog.className =
            'modal-pop m-auto w-full max-w-xs rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50';
          container.appendChild(statusDialog);
        }

        const statusOptions = [
          { value: 'paid', label: 'Paid', currentText: 'text-emerald-700' },
          { value: 'unpaid', label: 'Unpaid', currentText: 'text-rose-700' },
          { value: 'waived', label: 'Waived', currentText: 'text-sky-700' },
        ];

        container.querySelectorAll('.ob-edit-status-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const obligationId = btn.dataset.obligationId;
            const dueName = btn.dataset.dueName || 'Obligation';
            const duePeriod = btn.dataset.duePeriod || '';
            const currentStatus = btn.dataset.currentStatus || '';

            statusDialog.innerHTML = `
              <div class="space-y-4">
                <div>
                  <h4 class="text-sm font-bold text-slate-900">Change Status</h4>
                  <p class="mt-0.5 text-xs font-medium text-slate-700">${escapeHtml(d.members.full_name || 'Member')} · ${escapeHtml(d.members.state_code)}</p>
                  <p class="mt-0.5 text-xs text-slate-500">${escapeHtml(dueName)}${duePeriod ? ` (${escapeHtml(duePeriod)})` : ''}</p>
                </div>
                <div class="space-y-2">
                  ${statusOptions
                    .map((opt) => {
                      const isCurrent = opt.value === currentStatus;
                      const textClass = isCurrent ? opt.currentText : 'text-slate-800';
                      return `
                        <button
                          type="button"
                          data-target-status="${opt.value}"
                          ${isCurrent ? 'disabled' : ''}
                          class="ob-status-option flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold ${textClass} hover:bg-slate-100 transition disabled:cursor-default"
                        >
                          <span>${opt.label}</span>
                          ${isCurrent ? '<span class="text-[11px] font-medium">Current</span>' : ''}
                        </button>
                      `;
                    })
                    .join('')}
                </div>
                <div class="flex justify-end pt-1">
                  <button id="ob-status-cancel-btn" type="button" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
                </div>
              </div>
            `;

            statusDialog.querySelector('#ob-status-cancel-btn')?.addEventListener('click', () => {
              statusDialog.close();
            });

            statusDialog.querySelectorAll('.ob-status-option').forEach((optBtn) => {
              optBtn.addEventListener('click', () => {
                const nextStatus = optBtn.dataset.targetStatus;
                if (!obligationId || !nextStatus || nextStatus === btn.dataset.currentStatus) return;

                // Optimistic update: reflect the new status immediately, tell
                // the user it's done, and persist in the background. On
                // failure, roll the row back and surface the error.
                const obligation = (fin.obligations || []).find(
                  (o) => String(o.id) === String(obligationId)
                );
                const snapshot = obligation ? { ...obligation } : null;
                const amountDue = obligation ? Number(obligation.amountDue || 0) : 0;
                const nextOutstanding = nextStatus === 'unpaid' ? amountDue : 0;
                const row = btn.closest('tr');

                const syncSelectionSummaryFromDom = () => {
                  const checked = [
                    ...container.querySelectorAll('.ob-select-check'),
                  ].filter((cb) => cb.checked);
                  const total = checked.reduce(
                    (sum, cb) => sum + Number(cb.dataset.amount || 0),
                    0
                  );
                  const summaryEl = container.querySelector('#ob-selected-summary');
                  if (summaryEl) {
                    summaryEl.textContent = `${checked.length} selected — ${formatNaira(total)}`;
                  }
                  const markBtn = container.querySelector('#ob-mark-paid-btn');
                  if (markBtn) markBtn.disabled = checked.length === 0;
                };

                const applyStatusToDom = (status, { restore = false } = {}) => {
                  if (obligation && !restore) {
                    obligation.status = status;
                    obligation.outstandingBalance = (
                      status === 'unpaid' ? amountDue : 0
                    ).toFixed(2);
                    obligation.amountWaived = (status === 'waived' ? amountDue : 0).toFixed(2);
                    obligation.amountPaid = (status === 'paid' ? amountDue : 0).toFixed(2);
                  }
                  const outstandingNow = obligation
                    ? Number(obligation.outstandingBalance || 0)
                    : status === 'unpaid'
                      ? amountDue
                      : 0;

                  btn.dataset.currentStatus = status;

                  const statusCell = btn.closest('td');
                  const badge = statusCell?.querySelector('span');
                  if (badge) badge.outerHTML = statusBadge(status);

                  if (row) {
                    const dueSpan = [...row.querySelectorAll('span')].find((s) =>
                      s.textContent.trim().endsWith('due')
                    );
                    if (dueSpan) {
                      dueSpan.textContent = `${formatNetDue(
                        String(amountDue),
                        obligation
                          ? String(obligation.amountWaived || 0)
                          : status === 'waived'
                            ? String(amountDue)
                            : '0'
                      )} due`;
                    }

                    const selectCell = row.querySelector('.ob-select-col');
                    if (selectCell) {
                      if (outstandingNow > 0) {
                        selectCell.innerHTML = `<label class="inline-flex items-center cursor-pointer select-none">
                            <input type="checkbox" class="ob-select-check peer sr-only" data-id="${escapeHtml(obligationId)}" data-amount="${escapeHtml(String(outstandingNow))}" />
                            <span class="flex h-5 w-5 items-center justify-center rounded-md border-2 border-slate-300 bg-white text-transparent transition peer-checked:border-teal-600 peer-checked:bg-teal-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-teal-500">
                              <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                            </span>
                          </label>`;
                        selectCell
                          .querySelector('.ob-select-check')
                          ?.addEventListener('change', syncSelectionSummaryFromDom);
                      } else {
                        selectCell.innerHTML = '<span class="text-slate-400">—</span>';
                      }
                    }
                  }

                  syncSelectionSummaryFromDom();

                  const unpaidCount = container.querySelectorAll('.ob-select-check').length;
                  const selectAllBtn = container.querySelector('#ob-select-all-btn');
                  if (selectAllBtn) {
                    selectAllBtn.textContent = selectAllBtn.textContent.replace(
                      /Mark All \(\d+\)/,
                      `Mark All (${unpaidCount})`
                    );
                  }

                  const totalEl = container.querySelector('#member-total-outstanding');
                  if (totalEl) {
                    const total = (fin.obligations || []).reduce(
                      (sum, o) => sum + Number(o.outstandingBalance || 0),
                      0
                    );
                    totalEl.textContent = formatNaira(total);
                    totalEl.className = `mt-0.5 font-semibold ${
                      total > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`;
                  }
                };

                statusDialog.close();
                applyStatusToDom(nextStatus);
                showToast(`Obligation marked as ${nextStatus}.`);

                api
                  .updateObligationStatus(group.groupId, membershipId, obligationId, nextStatus)
                  .then(() => {
                    // Saved in the background — optimistic state already shown.
                  })
                  .catch((error) => {
                    if (obligation && snapshot) Object.assign(obligation, snapshot);
                    applyStatusToDom(currentStatus, { restore: true });
                    showToast(`Couldn't update the status — reverted. ${error.message}`, 'error');
                  });
              });
            });

            statusDialog.showModal();
          });
        });
      }

      if (canClear) {
        const clearBtn = container.querySelector('#clear-member-btn');
        if (clearBtn && !clearBtn.disabled) {
          clearBtn.addEventListener('click', async () => {
            clearBtn.disabled = true;
            clearBtn.textContent = 'Clearing...';
            try {
              await api.clearMember(group.groupId, membershipId);
              showToast('Member cleared for passing out.');
              await load();
            } catch (error) {
              showToast(error.message, 'error');
              clearBtn.disabled = false;
              clearBtn.textContent = 'Clear Member';
            }
          });
        }
      }

      const editForm = container.querySelector('#edit-member-form');
      if (editForm) {
        attachAutoCapitalize(editForm.querySelector('#edit-state-code'), 'upper');
        const editBatchSelect = editForm.querySelector('#edit-batch');
        const editStateCodeInput = editForm.querySelector('#edit-state-code');
        syncBatchSelect(editBatchSelect, editStateCodeInput.value);
        editStateCodeInput.addEventListener('input', (e) => {
          syncBatchSelect(editBatchSelect, e.target.value);
        });
        attachAutoCapitalize(editForm.querySelector('#edit-callup'), 'upper');
        attachAutoCapitalize(editForm.querySelector('#edit-fullname'), 'words');
        editForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = container.querySelector('#save-member-btn');
          btn.disabled = true;
          btn.textContent = 'Saving...';
          const fd = new FormData(editForm);
          try {
            await api.updateMember(group.groupId, membershipId, {
              stateCode: normalizeCallUpNumber(String(fd.get('stateCode') || '')),
              callUpNumber: normalizeCallUpNumber(String(fd.get('callUpNumber') || '')),
              fullName: normalizeFullName(String(fd.get('fullName') || '')),
              phoneNumber: fd.get('phoneNumber'),
              joinedOn: fd.get('joinedOn'),
              serviceEndDate: fd.get('serviceEndDate') || null,
              batch: fd.get('batch') || null,
            });
            showToast('Member updated.');
            await load();
          } catch (error) {
            showToast(error.message, 'error');
            btn.disabled = false;
            btn.textContent = 'Save Changes';
          }
        });
      }

      const relForm = container.querySelector('#relocate-member-form');
      if (relForm) {
        relForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = container.querySelector('#relocate-member-btn');
          btn.disabled = true;
          btn.textContent = 'Processing...';
          const date = new FormData(relForm).get('relocationDate');
          try {
            await api.relocateMember(group.groupId, membershipId, date);
            showToast('Member marked as relocated.');
            await load();
          } catch (error) {
            showToast(error.message, 'error');
            btn.disabled = false;
            btn.textContent = 'Confirm Relocation';
          }
        });
      }
    } catch (error) {
      container.innerHTML = `
        <div class="space-y-4">
          <a href="#/members" class="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">&larr; Back to Members</a>
          ${renderError(error.message)}
        </div>
      `;
    }
  }

  await load();
}
