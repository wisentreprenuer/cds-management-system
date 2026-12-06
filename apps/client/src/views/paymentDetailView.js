import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  formatPaymentMethod,
  statusBadge,
} from '../utils/format.js';
import { renderError, renderLoading } from '../components/ui.js';

export async function renderPaymentDetailView(container, group, paymentId) {
  container.innerHTML = renderLoading('Loading transaction details...', 'detail');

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
              <dt class="text-xs font-medium text-slate-500">Amount Received</dt>
              <dd class="mt-0.5 text-base font-bold text-emerald-700">${escapeHtml(formatNaira(p.amountReceived))}</dd>
            </div>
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
            <div class="sm:col-span-2 lg:col-span-3">
              <dt class="text-xs font-medium text-slate-500">Dues Paid</dt>
              <dd class="mt-1.5 flex flex-wrap gap-2">
                ${
                  p.allocations.length === 0
                    ? '<span class="text-slate-500">—</span>'
                    : p.allocations
                        .map(
                          (a) => `
                    <span class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-800">
                      <span>${escapeHtml(a.dueName)}</span>
                      <span class="text-slate-400">&middot;</span>
                      <span class="text-slate-600">${a.billingPeriod ? escapeHtml(formatMonthLabel(a.billingPeriod)) : escapeHtml(formatDate(a.dueDate))}</span>
                      <span class="text-slate-400">&middot;</span>
                      <span class="font-semibold text-emerald-700">${escapeHtml(formatNaira(a.amountAllocated))}</span>
                    </span>
                  `
                        )
                        .join('')
                }
              </dd>
            </div>
          </dl>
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
