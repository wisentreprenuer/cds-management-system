import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  formatPaymentMethod,
  statusBadge,
} from '../utils/format.js';
import { renderEmpty, renderError, renderKpiCard, renderLoading } from '../components/ui.js';

export async function renderPaymentDetailView(container, group, paymentId) {
  container.innerHTML = renderLoading('Loading transaction details...');

  try {
    const res = await api.getPaymentDetails(group.groupId, paymentId);
    const p = res.data;

    container.innerHTML = `
      <div class="space-y-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <a
              href="#/dashboard"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
              Back to Dashboard
            </a>
            <a
              href="#/payments"
              class="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              All Payments
            </a>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-3">
          ${renderKpiCard({ label: 'Amount Received', value: formatNaira(p.amountReceived), accent: 'text-slate-900' })}
          ${renderKpiCard({ label: 'Allocated', value: formatNaira(p.allocatedAmount), accent: 'text-emerald-700' })}
          ${renderKpiCard({ label: 'Unapplied Credit', value: formatNaira(p.unappliedCredit), accent: Number(p.unappliedCredit) > 0 ? 'text-amber-700' : 'text-slate-600' })}
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 class="text-lg font-bold text-slate-900">Transaction Details</h2>
              <div class="mt-1 flex flex-wrap items-center gap-2">
                <span class="text-sm font-semibold text-teal-700">${escapeHtml(p.stateCode)}</span>
                <span class="text-sm text-slate-700">&middot; ${escapeHtml(p.fullName)}</span>
                ${statusBadge(p.membershipStatus)}
              </div>
            </div>
            <a href="#/members/${escapeHtml(p.membershipId)}" class="text-xs font-semibold text-teal-700 hover:text-teal-800">
              View Member Profile &rarr;
            </a>
          </div>

          <dl class="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt class="text-xs font-medium text-slate-500">Payment Method</dt>
              <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(formatPaymentMethod(p.paymentMethod))}</dd>
            </div>
            <div>
              <dt class="text-xs font-medium text-slate-500">Reference</dt>
              <dd class="mt-0.5 font-mono text-xs text-slate-900">${escapeHtml(p.reference || '—')}</dd>
            </div>
            <div>
              <dt class="text-xs font-medium text-slate-500">Received Date</dt>
              <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(new Date(p.receivedAt).toLocaleString())}</dd>
            </div>
            <div>
              <dt class="text-xs font-medium text-slate-500">Recorded By</dt>
              <dd class="mt-0.5 font-medium text-slate-900">${escapeHtml(p.recordedByName || 'Administrator')}</dd>
            </div>
            <div class="sm:col-span-2">
              <dt class="text-xs font-medium text-slate-500">Notes</dt>
              <dd class="mt-0.5 text-slate-800">${escapeHtml(p.notes || '—')}</dd>
            </div>
          </dl>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div class="border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">Payment Allocations (${p.allocations.length})</h3>
          </div>
          ${
            p.allocations.length === 0
              ? `<div class="p-6">${renderEmpty('This payment has no allocations yet.', 'The full amount is currently held as unapplied credit.')}</div>`
              : `
            <div tabindex="0" role="region" aria-label="Transaction allocations" class="table-wrapper">
              <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" class="px-4 py-3">Due</th>
                    <th scope="col" class="px-4 py-3">Type</th>
                    <th scope="col" class="px-4 py-3">Period / Due Date</th>
                    <th scope="col" class="px-4 py-3">Obligation Total</th>
                    <th scope="col" class="px-4 py-3">Allocated</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  ${p.allocations
                    .map(
                      (a) => `
                    <tr>
                      <td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(a.dueName)}</td>
                      <td class="px-4 py-3 capitalize text-slate-600">${escapeHtml(a.dueType)}</td>
                      <td class="px-4 py-3 text-slate-600">${a.billingPeriod ? escapeHtml(formatMonthLabel(a.billingPeriod)) : escapeHtml(formatDate(a.dueDate))}</td>
                      <td class="px-4 py-3 text-slate-700">${escapeHtml(formatNaira(a.amountDue))}</td>
                      <td class="px-4 py-3 font-semibold text-emerald-700">${escapeHtml(formatNaira(a.amountAllocated))}</td>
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
  } catch (error) {
    container.innerHTML = `
      <div class="space-y-4">
        <a href="#/dashboard" class="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">&larr; Back to Dashboard</a>
        ${renderError(error.message)}
      </div>
    `;
  }
}
