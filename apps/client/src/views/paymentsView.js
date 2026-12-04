import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  formatPaymentMethod,
  statusBadge,
} from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderPaymentsView(container, group) {
  const canRecord = ['owner', 'admin', 'treasurer', 'payment_recorder'].includes(group.role);
  const state = {
    page: 1,
    limit: 20,
    stateCode: '',
    hasUnappliedCredit: false,
  };

  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Payment Management</h2>
          <p class="text-sm text-slate-600">Record payments, allocate to obligations, and manage unapplied credit.</p>
        </div>
      </div>

      ${
        canRecord
          ? `
        <form id="record-payment-form" class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <h3 class="text-base font-semibold text-slate-900">Record New Payment</h3>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label for="pay-state-code" class="block text-sm font-medium text-slate-700">State Code *</label>
              <div class="mt-1 flex gap-2">
                <input id="pay-state-code" name="stateCode" required autocorrect="off" autocapitalize="characters" placeholder="e.g. TEST001" class="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button id="load-obligations-btn" type="button" class="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">Load Dues</button>
              </div>
            </div>
            <div>
              <label for="pay-amount" class="block text-sm font-medium text-slate-700">Amount Received (₦) *</label>
              <input id="pay-amount" name="amountReceived" type="number" step="0.01" min="0.01" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="pay-method" class="block text-sm font-medium text-slate-700">Payment Method</label>
              <select id="pay-method" name="paymentMethod" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="pos">POS</option>
              </select>
            </div>
            <div>
              <label for="pay-ref" class="block text-sm font-medium text-slate-700">Reference</label>
              <input id="pay-ref" name="reference" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label for="pay-notes" class="block text-sm font-medium text-slate-700">Notes</label>
            <input id="pay-notes" name="notes" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div class="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-semibold uppercase tracking-wide text-slate-700">What is this payment for?</span>
              <div class="flex flex-wrap gap-3 text-xs font-medium text-slate-700">
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="dueCategory" value="monthly" checked class="accent-teal-700" />
                  <span>Monthly Dues (Month)</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="dueCategory" value="custom" class="accent-teal-700" />
                  <span>Custom Due</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="dueCategory" value="credit" class="accent-teal-700" />
                  <span>Unapplied Credit</span>
                </label>
              </div>
            </div>

            <div id="pay-month-picker-wrap" class="grid gap-3 sm:grid-cols-2 items-end">
              <div>
                <label for="pay-billing-month" class="block text-xs font-medium text-slate-700">Month Being Paid For</label>
                <input
                  id="pay-billing-month"
                  name="billingMonth"
                  type="month"
                  value="${escapeHtml(new Date().toISOString().slice(0, 7))}"
                  class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <p class="text-xs text-slate-500 pb-2">Pick the month (or check multiple unpaid months below once State Code is entered).</p>
            </div>

            <div id="pay-custom-picker-wrap" class="hidden grid gap-3 sm:grid-cols-2 items-end">
              <div>
                <label for="pay-custom-due-select" class="block text-xs font-medium text-slate-700">Select Custom Due</label>
                <select
                  id="pay-custom-due-select"
                  name="customDueId"
                  class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">All unpaid custom dues</option>
                </select>
              </div>
              <p class="text-xs text-slate-500 pb-2">Pick a specific custom due to pre-select it for this member.</p>
            </div>

            <div id="pay-obligations-preview" class="text-xs text-slate-600">
              Enter a State Code above to load unpaid monthly months or custom dues for this member.
            </div>
          </div>

          <div class="flex justify-end">
            <button id="pay-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Record Payment</button>
          </div>
        </form>
      `
          : ''
      }

      <div class="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <form id="payments-filter-form" class="flex flex-wrap items-end gap-4">
          <div>
            <label for="filter-pay-code" class="block text-xs font-medium text-slate-600">Filter by State Code</label>
            <input id="filter-pay-code" type="search" placeholder="e.g. TEST001" class="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <label class="inline-flex items-center gap-2 text-sm text-slate-700 pb-2 cursor-pointer">
            <input id="filter-unapplied" type="checkbox" class="accent-teal-700" />
            <span>Only payments with unapplied credit</span>
          </label>
          <button type="submit" class="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900">Apply</button>
        </form>
      </div>

      <div id="payments-history-container"></div>
      <div id="allocate-credit-panel"></div>
    </div>
  `;

  const historyContainer = container.querySelector('#payments-history-container');
  const allocatePanel = container.querySelector('#allocate-credit-panel');

  if (canRecord) {
    const form = container.querySelector('#record-payment-form');
    const stateCodeInput = container.querySelector('#pay-state-code');
    const amountInput = container.querySelector('#pay-amount');
    const monthPickerWrap = container.querySelector('#pay-month-picker-wrap');
    const monthPickerInput = container.querySelector('#pay-billing-month');
    const customPickerWrap = container.querySelector('#pay-custom-picker-wrap');
    const customSelectInput = container.querySelector('#pay-custom-due-select');
    const previewBox = container.querySelector('#pay-obligations-preview');
    let loadedUnpaidObligations = [];
    let groupCustomDues = [];

    api
      .getCustomDues(group.groupId)
      .then((res) => {
        groupCustomDues = res.data || [];
        if (customSelectInput) {
          customSelectInput.innerHTML =
            '<option value="">All unpaid custom dues</option>' +
            groupCustomDues
              .map(
                (d) =>
                  `<option value="${escapeHtml(d.dueName)}">${escapeHtml(d.dueName)} (${escapeHtml(formatNaira(d.configuredAmount))})</option>`
              )
              .join('');
        }
      })
      .catch(() => {});

    function renderFilteredObligations() {
      const category = form.querySelector('input[name="dueCategory"]:checked')?.value || 'monthly';
      if (monthPickerWrap) {
        monthPickerWrap.classList.toggle('hidden', category !== 'monthly');
      }
      if (customPickerWrap) {
        customPickerWrap.classList.toggle('hidden', category !== 'custom');
      }

      if (category === 'credit') {
        previewBox.innerHTML =
          'No obligation selected. The full payment amount will be saved as unapplied credit on the member account.';
        return;
      }

      if (!stateCodeInput.value.trim()) {
        previewBox.innerHTML =
          category === 'monthly'
            ? 'Enter a State Code above to match the selected month (or multiple unpaid months).'
            : 'Enter a State Code above to select the custom due.';
        return;
      }

      const filtered = loadedUnpaidObligations.filter((o) => o.dueType === category);

      if (!filtered.length) {
        previewBox.innerHTML =
          category === 'monthly'
            ? 'No unpaid monthly dues found for this member.'
            : 'No unpaid custom dues found for this member.';
        return;
      }

      const pickedPeriod = monthPickerInput?.value ? `${monthPickerInput.value}-01` : '';
      const pickedCustomName = customSelectInput?.value || '';
      const hasPickedMatch =
        category === 'monthly' &&
        pickedPeriod &&
        filtered.some((o) => o.billingPeriod === pickedPeriod);
      const hasCustomMatch =
        category === 'custom' &&
        pickedCustomName &&
        filtered.some((o) => o.dueName === pickedCustomName);

      previewBox.innerHTML = `
        <p class="mb-2 font-semibold text-slate-800">
          ${category === 'monthly' ? 'Select Month(s) Paid:' : 'Select Custom Due(s) Paid:'}
        </p>
        ${
          category === 'monthly' && pickedPeriod && !hasPickedMatch
            ? `<p class="mb-2 rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-800">No unpaid obligation for <strong>${escapeHtml(formatMonthLabel(pickedPeriod))}</strong> (already settled/waived or not generated yet). You can pick another unpaid month below:</p>`
            : ''
        }
        ${
          category === 'custom' && pickedCustomName && !hasCustomMatch
            ? `<p class="mb-2 rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-800">This member has no unpaid obligation for <strong>${escapeHtml(pickedCustomName)}</strong> (either not assigned or already paid).</p>`
            : ''
        }
        <div class="space-y-2">
          ${filtered
            .map((o) => {
              const isPicked =
                (category === 'monthly' && o.billingPeriod === pickedPeriod) ||
                (category === 'custom' && pickedCustomName && o.dueName === pickedCustomName);
              return `
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2.5 border ${isPicked ? 'border-teal-400 ring-1 ring-teal-200' : 'border-slate-200'}">
              <label class="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input type="checkbox" class="alloc-check accent-teal-700" data-id="${escapeHtml(o.id)}" data-max="${escapeHtml(o.outstandingBalance)}" ${isPicked ? 'checked' : ''} />
                <span>
                  <strong>${o.dueType === 'monthly' ? escapeHtml(formatMonthLabel(o.billingPeriod)) : escapeHtml(o.dueName)}</strong>
                  ${o.dueType === 'custom' && o.dueDate ? `<span class="text-slate-500"> (Due ${escapeHtml(formatDate(o.dueDate))})</span>` : ''}
                  — Balance: <strong class="text-slate-900">${escapeHtml(formatNaira(o.outstandingBalance))}</strong>
                </span>
              </label>
              <input type="number" step="0.01" min="0.01" max="${escapeHtml(o.outstandingBalance)}" value="${escapeHtml(o.outstandingBalance)}" data-alloc-amount="${escapeHtml(o.id)}" class="alloc-amt-input w-28 rounded border border-slate-300 px-2 py-1 text-xs" />
            </div>
          `;
            })
            .join('')}
        </div>
      `;

      const syncTotalAmount = () => {
        const total = [...previewBox.querySelectorAll('.alloc-check:checked')].reduce((sum, cb) => {
          const val = Number(
            previewBox.querySelector(`input[data-alloc-amount="${cb.dataset.id}"]`)?.value || 0
          );
          return sum + (Number.isFinite(val) ? val : 0);
        }, 0);
        if (total > 0) {
          amountInput.value = total.toFixed(2);
        }
      };

      syncTotalAmount();
      previewBox.querySelectorAll('.alloc-check').forEach((cb) => {
        cb.addEventListener('change', syncTotalAmount);
      });
      previewBox.querySelectorAll('.alloc-amt-input').forEach((inp) => {
        inp.addEventListener('input', syncTotalAmount);
      });
    }

    async function fetchMemberObligations(showMissingToast = false) {
      const code = stateCodeInput.value.trim();
      if (!code) {
        if (showMissingToast) showToast('Enter a State Code first.', 'warning');
        return;
      }
      previewBox.innerHTML = 'Loading member dues...';
      try {
        const res = await api.getMemberFinancialSummary(group.groupId, code);
        loadedUnpaidObligations = (res.data.obligations || []).filter(
          (o) => Number(o.outstandingBalance) > 0
        );
        renderFilteredObligations();
      } catch (error) {
        loadedUnpaidObligations = [];
        previewBox.innerHTML = `<span class="text-rose-700">${escapeHtml(error.message)}</span>`;
      }
    }

    form.querySelectorAll('input[name="dueCategory"]').forEach((radio) => {
      radio.addEventListener('change', renderFilteredObligations);
    });

    monthPickerInput?.addEventListener('change', renderFilteredObligations);
    customSelectInput?.addEventListener('change', renderFilteredObligations);

    stateCodeInput.addEventListener('blur', () => {
      if (stateCodeInput.value.trim()) {
        fetchMemberObligations(false);
      }
    });

    container.querySelector('#load-obligations-btn').addEventListener('click', () => {
      fetchMemberObligations(true);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const category = fd.get('dueCategory');
      const allocations =
        category === 'credit'
          ? []
          : [...previewBox.querySelectorAll('.alloc-check:checked')].map((cb) => {
              const id = cb.dataset.id;
              const amtInput = previewBox.querySelector(`input[data-alloc-amount="${id}"]`);
              return {
                obligationId: id,
                amount: Number(amtInput.value),
              };
            });

      if (
        category !== 'credit' &&
        loadedUnpaidObligations.some((o) => o.dueType === category) &&
        allocations.length === 0
      ) {
        showToast(
          category === 'monthly'
            ? 'Select at least one month or switch to Unapplied Credit.'
            : 'Select a custom due or switch to Unapplied Credit.',
          'warning'
        );
        return;
      }

      const btn = container.querySelector('#pay-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Recording...';
      try {
        await api.recordPayment(group.groupId, {
          stateCode: fd.get('stateCode'),
          amountReceived: Number(fd.get('amountReceived')),
          paymentMethod: fd.get('paymentMethod'),
          reference: fd.get('reference') || undefined,
          notes: fd.get('notes') || undefined,
          allocations,
        });
        showToast('Payment recorded successfully.');
        form.reset();
        loadedUnpaidObligations = [];
        renderFilteredObligations();
        await loadPayments();
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Record Payment';
      }
    });
  }

  container.querySelector('#payments-filter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.stateCode = container.querySelector('#filter-pay-code').value.trim();
    state.hasUnappliedCredit = container.querySelector('#filter-unapplied').checked;
    state.page = 1;
    await loadPayments();
  });

  async function openAllocateCredit(payment) {
    allocatePanel.innerHTML = renderLoading('Loading unpaid obligations...');
    try {
      const res = await api.getMemberFinancialSummary(group.groupId, payment.stateCode);
      const unpaid = (res.data.obligations || []).filter((o) => Number(o.outstandingBalance) > 0);

      allocatePanel.innerHTML = `
        <div class="rounded-xl border border-teal-200 bg-white p-6 shadow-xs space-y-4">
          <div class="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 class="text-base font-bold text-slate-900">Allocate Unapplied Credit (${escapeHtml(payment.stateCode)})</h3>
              <p class="text-xs text-slate-600">Available credit on this payment: <strong class="text-teal-700">${escapeHtml(formatNaira(payment.unappliedCredit))}</strong></p>
            </div>
            <button id="close-alloc-btn" type="button" class="text-xs font-medium text-slate-600 hover:text-slate-900">Close</button>
          </div>
          ${
            unpaid.length === 0
              ? renderEmpty('No unpaid obligations found for this member.')
              : `
            <form id="alloc-credit-form" class="grid gap-4 sm:grid-cols-3 items-end">
              <div class="sm:col-span-2">
                <label for="alloc-obligation" class="block text-xs font-medium text-slate-600">Target Obligation *</label>
                <select id="alloc-obligation" name="obligationId" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  ${unpaid
                    .map(
                      (o) =>
                        `<option value="${escapeHtml(o.id)}">${escapeHtml(o.dueName)} (${escapeHtml(o.billingPeriod || formatDate(o.dueDate))}) — Outstanding: ${escapeHtml(formatNaira(o.outstandingBalance))}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label for="alloc-amount" class="block text-xs font-medium text-slate-600">Amount (₦) *</label>
                <input id="alloc-amount" name="amount" type="number" step="0.01" min="0.01" max="${escapeHtml(payment.unappliedCredit)}" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div class="sm:col-span-3 flex justify-end">
                <button type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Allocate Credit</button>
              </div>
            </form>
          `
          }
        </div>
      `;

      allocatePanel.querySelector('#close-alloc-btn').addEventListener('click', () => {
        allocatePanel.innerHTML = '';
      });

      const allocForm = allocatePanel.querySelector('#alloc-credit-form');
      if (allocForm) {
        allocForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(allocForm);
          try {
            await api.allocatePayment(group.groupId, payment.id, {
              obligationId: fd.get('obligationId'),
              amount: Number(fd.get('amount')),
            });
            showToast('Unapplied credit allocated successfully.');
            allocatePanel.innerHTML = '';
            await loadPayments();
          } catch (error) {
            showToast(error.message, 'error');
          }
        });
      }
    } catch (error) {
      allocatePanel.innerHTML = renderError(error.message);
    }
  }

  async function loadPayments() {
    historyContainer.innerHTML = renderLoading('Loading payment history...');
    try {
      const res = await api.getPayments(group.groupId, state);
      const { payments, pagination } = res.data;

      if (!payments.length) {
        historyContainer.innerHTML = renderEmpty('No payments found.');
        return;
      }

      historyContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Payment history" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Received</th>
                  <th scope="col" class="px-4 py-3">Allocated</th>
                  <th scope="col" class="px-4 py-3">Unapplied Credit</th>
                  <th scope="col" class="px-4 py-3">Method</th>
                  <th scope="col" class="px-4 py-3">Reference</th>
                  <th scope="col" class="px-4 py-3">Date</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${payments
                  .map(
                    (p, idx) => `
                  <tr>
                    <td class="px-4 py-3"><span class="font-semibold text-slate-900">${escapeHtml(p.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(p.fullName)}</span></td>
                    <td class="px-4 py-3 font-semibold text-slate-900">${escapeHtml(formatNaira(p.amountReceived))}</td>
                    <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(p.allocatedAmount))}</td>
                    <td class="px-4 py-3 font-semibold ${Number(p.unappliedCredit) > 0 ? 'text-amber-700' : 'text-slate-500'}">${escapeHtml(formatNaira(p.unappliedCredit))}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(formatPaymentMethod(p.paymentMethod))}</td>
                    <td class="px-4 py-3 text-slate-500">${escapeHtml(p.reference || '—')}</td>
                    <td class="px-4 py-3 text-slate-500">${escapeHtml(formatDate(p.receivedAt))}</td>
                    <td class="px-4 py-3 whitespace-nowrap flex items-center gap-2">
                      <button type="button" data-view-pay-id="${escapeHtml(p.id)}" class="view-pay-detail-btn inline-flex items-center rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100">View</button>
                      ${
                        canRecord && Number(p.unappliedCredit) > 0
                          ? `<button type="button" data-pay-idx="${idx}" class="alloc-credit-btn text-xs font-semibold text-amber-700 hover:text-amber-800">Allocate</button>`
                          : ''
                      }
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <div class="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>Page ${pagination.currentPage} of ${pagination.totalPages || 1} (${pagination.totalPayments} total)</span>
            <div class="flex gap-2">
              <button id="pay-prev-btn" type="button" ${!pagination.hasPreviousPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</button>
              <button id="pay-next-btn" type="button" ${!pagination.hasNextPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>
      `;

      historyContainer.querySelectorAll('.view-pay-detail-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          btn.disabled = true;
          btn.classList.remove('bg-teal-50', 'text-teal-800');
          btn.classList.add('bg-teal-700', 'text-white');
          btn.textContent = 'Opening...';
          window.location.hash = `#/payments/${btn.dataset.viewPayId}`;
        });
      });

      historyContainer.querySelectorAll('.alloc-credit-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const payment = payments[Number(btn.dataset.payIdx)];
          openAllocateCredit(payment);
        });
      });

      const prevBtn = historyContainer.querySelector('#pay-prev-btn');
      const nextBtn = historyContainer.querySelector('#pay-next-btn');
      if (prevBtn && pagination.hasPreviousPage) {
        prevBtn.addEventListener('click', () => {
          state.page--;
          loadPayments();
        });
      }
      if (nextBtn && pagination.hasNextPage) {
        nextBtn.addEventListener('click', () => {
          state.page++;
          loadPayments();
        });
      }
    } catch (error) {
      historyContainer.innerHTML = renderError(error.message);
    }
  }

  await loadPayments();
}
