import { api } from '../api/client.js';
import { escapeHtml, formatDate, formatNaira, formatNetDue, statusBadge } from '../utils/format.js';
import { downloadMemberStatementPdf } from '../utils/pdfReports.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderMemberDetailView(container, group, membershipId) {
  const canEdit = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );
  const canClear = group.role === 'treasurer';

  async function load() {
    container.innerHTML = renderLoading('Loading Corp Member details...', 'detail');
    try {
      const detailRes = await api.getMemberDetails(group.groupId, membershipId);
      const d = detailRes.data;
      const finRes = await api.getMemberFinancialSummary(group.groupId, d.members.state_code);
      const fin = finRes.data;
      const totalOutstanding = (fin.obligations || []).reduce(
        (sum, o) => sum + Number(o.outstandingBalance || 0),
        0
      );
      const isCleared = Boolean(d.cleared_at);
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
                <dt class="text-xs font-medium text-slate-500">Joined Date</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(formatDate(d.joined_on))}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Passing-Out Date</dt>
                <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(formatDate(d.service_end_date))}</dd>
              </div>
              <div>
                <dt class="text-xs font-medium text-slate-500">Total Outstanding</dt>
                <dd class="mt-0.5 font-semibold ${totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700'}">${totalOutstanding > 0 ? escapeHtml(formatNaira(totalOutstanding)) : '₦0.00'}</dd>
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
            <div class="border-b border-slate-200 px-5 py-4">
              <h3 class="text-base font-semibold text-slate-900">Dues Obligations (${fin.obligations.length})</h3>
            </div>
            ${
              fin.obligations.length === 0
                ? `<div class="p-5">${renderEmpty('No obligations recorded for this member.')}</div>`
                : `
              <div tabindex="0" role="region" aria-label="Member obligations" class="table-wrapper">
                <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                    <tr>
                      <th scope="col" class="px-4 py-3">Due</th>
                      <th scope="col" class="px-4 py-3">Period</th>
                      <th scope="col" class="px-4 py-3">Due</th>
                      <th scope="col" class="px-4 py-3">Paid</th>
                      <th scope="col" class="px-4 py-3">Outstanding</th>
                      <th scope="col" class="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 bg-white">
                    ${fin.obligations
                      .map(
                        (o) => `
                      <tr>
                        <td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(o.dueName)}</td>
                        <td class="px-4 py-3 text-slate-600">${escapeHtml(o.billingPeriod || formatDate(o.dueDate))}</td>
                        <td class="px-4 py-3">${escapeHtml(formatNetDue(o.amountDue, o.amountWaived))}</td>
                        <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(o.amountPaid))}</td>
                        <td class="px-4 py-3 font-semibold">${escapeHtml(formatNaira(o.outstandingBalance))}</td>
                        <td class="px-4 py-3">${statusBadge(o.status)}</td>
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
                      <th scope="col" class="px-4 py-3">Amount Paid</th>
                      <th scope="col" class="px-4 py-3">Method</th>
                      <th scope="col" class="px-4 py-3">Reference</th>
                      <th scope="col" class="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 bg-white">
                    ${fin.payments
                      .map(
                        (p) => `
                      <tr>
                        <td class="px-4 py-3 font-semibold text-emerald-700">${escapeHtml(formatNaira(p.amountReceived))}</td>
                        <td class="px-4 py-3 capitalize text-slate-600">${escapeHtml(String(p.paymentMethod || '').replace(/_/g, ' '))}</td>
                        <td class="px-4 py-3 text-slate-500">${escapeHtml(p.reference || '—')}</td>
                        <td class="px-4 py-3 text-slate-500">${escapeHtml(formatDate(p.receivedAt))}</td>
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
        editForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = container.querySelector('#save-member-btn');
          btn.disabled = true;
          btn.textContent = 'Saving...';
          const fd = new FormData(editForm);
          try {
            await api.updateMember(group.groupId, membershipId, {
              stateCode: fd.get('stateCode'),
              callUpNumber: fd.get('callUpNumber'),
              fullName: fd.get('fullName'),
              phoneNumber: fd.get('phoneNumber'),
              joinedOn: fd.get('joinedOn'),
              serviceEndDate: fd.get('serviceEndDate') || null,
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
