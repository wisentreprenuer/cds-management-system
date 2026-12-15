import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  statusBadge,
} from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderPaymentsView(container, group) {
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);
  const state = {
    page: 1,
    limit: 20,
    stateCode: '',
    search: '',
    paymentMethod: '',
  };

  container.innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Payment Management</h2>
          <p class="text-xs text-slate-600">Record full payments for monthly or custom dues.</p>
        </div>
      </div>

      ${
        canRecord
          ? `
        <form id="record-payment-form" class="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div class="border-b border-slate-100 pb-2">
            <h3 class="text-sm font-semibold text-slate-900">New Payment</h3>
          </div>

          <div>
            <label for="pay-state-code" class="block text-xs font-medium text-slate-700">State Code *</label>
            <div class="mt-1 flex flex-wrap items-center gap-2">
              <input id="pay-state-code" name="stateCode" type="search" required autocorrect="off" autocapitalize="characters" placeholder="Enter State Code, e.g. AB/26A/4223" class="block w-full sm:w-[30%] rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
              <button id="load-obligations-btn" type="button" class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60">
                <svg id="load-dues-icon" class="h-3.5 w-3.5 shrink-0 origin-center text-teal-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                <span id="load-dues-label">Load Dues</span>
              </button>
            </div>
            <div id="pay-member-status" class="mt-1.5 text-xs space-y-0.5"></div>
          </div>

          <div class="grid gap-4 lg:grid-cols-12 items-start">
            <div class="lg:col-span-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
              <div>
                <label for="pay-amount" class="block text-xs font-medium text-slate-700">Total Amount (₦) *</label>
                <input id="pay-amount" name="amountReceived" type="number" step="0.01" min="0.01" readonly required placeholder="0.00" class="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900" />
              </div>
              <div>
                <label for="pay-ref" class="block text-xs font-medium text-slate-700">Reference</label>
                <input id="pay-ref" name="reference" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
            </div>

            <div class="lg:col-span-7 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <p class="text-xs font-semibold text-slate-900">What is this payment for?</p>
                <div class="flex flex-wrap gap-2 text-xs font-medium text-slate-700">
                  <label class="due-category-option inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 cursor-pointer transition hover:border-slate-400 has-[:checked]:border-teal-600 has-[:checked]:bg-teal-50 has-[:checked]:text-teal-900 has-[:checked]:font-semibold">
                    <input type="radio" name="dueCategory" value="monthly" checked class="accent-teal-700" />
                    <span>Monthly Dues (Month)</span>
                  </label>
                  <label class="due-category-option inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 cursor-pointer transition hover:border-slate-400 has-[:checked]:border-teal-600 has-[:checked]:bg-teal-50 has-[:checked]:text-teal-900 has-[:checked]:font-semibold">
                    <input type="radio" name="dueCategory" value="custom" class="accent-teal-700" />
                    <span>Custom Due</span>
                  </label>
                </div>
              </div>

              <div class="flex flex-wrap items-end justify-between gap-3">
                <div id="pay-month-picker-wrap" class="min-w-[180px] flex-1 max-w-xs">
                  <label for="pay-billing-month" class="block text-xs font-medium text-slate-700">Add a Month to the Selection</label>
                  <input
                    id="pay-billing-month"
                    name="billingMonth"
                    type="month"
                    value="${escapeHtml(new Date().toISOString().slice(0, 7))}"
                    class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </div>

                <div id="pay-custom-picker-wrap" class="hidden min-w-[180px] flex-1 max-w-xs">
                  <label for="pay-custom-due-select" class="block text-xs font-medium text-slate-700">Select Custom Due</label>
                  <select
                    id="pay-custom-due-select"
                    name="customDueId"
                    class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  >
                    <option value="">All unpaid custom dues</option>
                  </select>
                </div>

                <button id="pay-submit-btn" type="submit" class="shrink-0 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Record Month Payment</button>
              </div>
            </div>
          </div>

          <div id="pay-obligations-preview" class="border-t border-slate-200 pt-3 text-xs text-slate-600"></div>
        </form>
      `
          : ''
      }

      <form id="payments-search-form" class="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div class="min-w-[220px] flex-1">
          <label for="payment-search-input" class="block text-xs font-medium text-slate-600">Search Payments</label>
          <input id="payment-search-input" type="search" placeholder="State code, name or reference…" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="payment-method-filter" class="block text-xs font-medium text-slate-600">Method</label>
          <select id="payment-method-filter" class="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">All methods</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="cash">Cash</option>
            <option value="pos">POS</option>
          </select>
        </div>
        <button type="submit" class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 shadow-xs transition-colors">
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path stroke-linecap="round" stroke-linejoin="round" d="m21 21-4.3-4.3" /></svg>
          Search
        </button>
        <button id="payments-search-clear-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Clear</button>
      </form>

      <div id="payments-history-container"></div>
    </div>
  `;

  const historyContainer = container.querySelector('#payments-history-container');

  container.querySelector('#payments-search-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    state.search = container.querySelector('#payment-search-input').value.trim();
    state.paymentMethod = container.querySelector('#payment-method-filter').value;
    state.page = 1;
    await loadPayments();
  });

  container.querySelector('#payments-search-clear-btn')?.addEventListener('click', async () => {
    container.querySelector('#payment-search-input').value = '';
    container.querySelector('#payment-method-filter').value = '';
    state.search = '';
    state.paymentMethod = '';
    state.page = 1;
    await loadPayments();
  });

  if (canRecord) {
    const form = container.querySelector('#record-payment-form');
    const stateCodeInput = container.querySelector('#pay-state-code');
    const amountInput = container.querySelector('#pay-amount');
    const monthPickerWrap = container.querySelector('#pay-month-picker-wrap');
    const monthPickerInput = container.querySelector('#pay-billing-month');
    const customPickerWrap = container.querySelector('#pay-custom-picker-wrap');
    const customSelectInput = container.querySelector('#pay-custom-due-select');
    const previewBox = container.querySelector('#pay-obligations-preview');
    const memberStatusEl = container.querySelector('#pay-member-status');
    const loadDuesBtn = container.querySelector('#load-obligations-btn');
    const loadDuesIcon = container.querySelector('#load-dues-icon');
    const loadDuesLabel = container.querySelector('#load-dues-label');
    let loadedUnpaidObligations = [];
    let loadedMonthlyPeriods = new Set();
    let groupCustomDues = [];
    let verifiedMemberCode = null;
    const selectedIds = new Set();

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
      const singleSubmitBtn = container.querySelector('#pay-submit-btn');
      if (singleSubmitBtn) {
        singleSubmitBtn.textContent =
          category === 'monthly' ? 'Record Month Payment' : 'Record Custom Payment';
      }
      if (monthPickerWrap) {
        monthPickerWrap.classList.toggle('hidden', category !== 'monthly');
      }
      if (customPickerWrap) {
        customPickerWrap.classList.toggle('hidden', category !== 'custom');
      }

      if (!stateCodeInput.value.trim()) {
        previewBox.innerHTML =
          category === 'monthly'
            ? 'Enter a State Code above to match the selected month (or multiple unpaid months).'
            : 'Enter a State Code above to select the custom due.';
        return;
      }

      const filtered = loadedUnpaidObligations.filter((o) => o.dueType === category);
      const pickedMonthValue = monthPickerInput?.value || '';
      const pickedPeriod = pickedMonthValue ? `${pickedMonthValue}-01` : '';
      const pickedCustomName = customSelectInput?.value || '';
      const hasPickedMatch =
        category === 'monthly' &&
        pickedPeriod &&
        filtered.some((o) => o.billingPeriod === pickedPeriod);
      const isPickedAlreadyGenerated =
        category === 'monthly' && pickedPeriod && loadedMonthlyPeriods.has(pickedPeriod);
      const canOfferAdvanceGenerate =
        category === 'monthly' && pickedPeriod && !hasPickedMatch && !isPickedAlreadyGenerated;

      const advanceBannerHtml = canOfferAdvanceGenerate
        ? `<div class="mb-2 flex flex-wrap items-center justify-between gap-2 rounded bg-sky-50 border border-sky-200 px-3 py-2 text-sky-900">
            <span><strong>${escapeHtml(formatMonthLabel(pickedPeriod))}</strong> has not been generated for this member yet.</span>
            <button type="button" id="pay-generate-advance-btn" class="rounded-md bg-teal-700 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-800">+ Add ${escapeHtml(formatMonthLabel(pickedPeriod))} for this member</button>
          </div>`
        : category === 'monthly' && pickedPeriod && !hasPickedMatch
          ? `<p class="mb-2 rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-800"><strong>${escapeHtml(formatMonthLabel(pickedPeriod))}</strong> is already settled or waived for this member.</p>`
          : '';

      if (!filtered.length) {
        if (category === 'monthly') {
          previewBox.innerHTML = `
            ${advanceBannerHtml}
            <p class="text-slate-600">No unpaid monthly dues found for this member.</p>
          `;
          previewBox
            .querySelector('#pay-generate-advance-btn')
            ?.addEventListener('click', handleGenerateAdvanceMonth);
        } else {
          previewBox.innerHTML = 'No unpaid custom dues found for this member.';
        }
        return;
      }
      const hasCustomMatch =
        category === 'custom' &&
        pickedCustomName &&
        filtered.some((o) => o.dueName === pickedCustomName);

      if (hasPickedMatch) {
        const match = filtered.find((o) => o.billingPeriod === pickedPeriod);
        if (match) selectedIds.add(match.id);
      }
      if (hasCustomMatch) {
        const match = filtered.find((o) => o.dueName === pickedCustomName);
        if (match) selectedIds.add(match.id);
      }

      previewBox.innerHTML = `
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p class="font-semibold text-slate-800">
            ${category === 'monthly' ? 'Select Month(s) being Paid for:' : 'Select Custom Due(s) Paid:'}
          </p>
          <div class="flex items-center gap-2">
            <button type="button" id="pay-select-all-btn" class="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100">Select All (${filtered.length})</button>
            <button type="button" id="pay-clear-all-btn" class="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100">Clear</button>
          </div>
        </div>
        ${advanceBannerHtml}
        ${
          category === 'custom' && pickedCustomName && !hasCustomMatch
            ? `<p class="mb-2 rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-800">This member has no unpaid obligation for <strong>${escapeHtml(pickedCustomName)}</strong> (either not assigned or already paid).</p>`
            : ''
        }
        ${
          category === 'monthly'
            ? `<div class="flex flex-wrap gap-2">
          ${filtered
            .map((o) => {
              const isChecked = selectedIds.has(o.id);
              return `
            <label class="month-chip inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition ${isChecked ? 'border-teal-500 bg-teal-50 text-teal-900' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'}">
              <input type="checkbox" class="alloc-check accent-teal-700" data-id="${escapeHtml(o.id)}" data-max="${escapeHtml(o.outstandingBalance)}" ${isChecked ? 'checked' : ''} />
              <span class="font-semibold">${escapeHtml(formatMonthLabel(o.billingPeriod))}</span>
              <span class="${isChecked ? 'text-teal-700' : 'text-slate-500'}">${escapeHtml(formatNaira(o.outstandingBalance))}</span>
            </label>
          `;
            })
            .join('')}
        </div>`
            : `<div class="space-y-2">
          ${filtered
            .map((o) => {
              const isChecked = selectedIds.has(o.id);
              return `
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2.5 border ${isChecked ? 'border-teal-400 ring-1 ring-teal-200' : 'border-slate-200'}">
              <label class="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input type="checkbox" class="alloc-check accent-teal-700" data-id="${escapeHtml(o.id)}" data-max="${escapeHtml(o.outstandingBalance)}" ${isChecked ? 'checked' : ''} />
                <span>
                  <strong>${escapeHtml(o.dueName)}</strong>
                  ${o.dueDate ? `<span class="text-slate-500"> (Due ${escapeHtml(formatDate(o.dueDate))})</span>` : ''}
                </span>
              </label>
              <span class="text-xs font-semibold text-slate-900">${escapeHtml(formatNaira(o.outstandingBalance))}</span>
            </div>
          `;
            })
            .join('')}
        </div>`
        }
        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p id="pay-selected-summary" class="text-[11px] font-medium text-teal-800"></p>
          <button id="pay-multi-submit-btn" type="submit" class="shrink-0 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Record Selected Payments</button>
        </div>
      `;

      const summaryEl = previewBox.querySelector('#pay-selected-summary');
      const syncTotalAmount = () => {
        const checkedBoxes = [...previewBox.querySelectorAll('.alloc-check:checked')];
        const total = checkedBoxes.reduce((sum, cb) => {
          const val = Number(cb.dataset.max || 0);
          return sum + (Number.isFinite(val) ? val : 0);
        }, 0);
        if (total > 0) {
          amountInput.value = total.toFixed(2);
        } else {
          amountInput.value = '';
        }
        if (summaryEl) {
          summaryEl.textContent = checkedBoxes.length
            ? `${checkedBoxes.length} selected — Total: ${formatNaira(total)}`
            : 'No obligations selected yet.';
        }
        if (singleSubmitBtn) {
          singleSubmitBtn.textContent = checkedBoxes.length
            ? category === 'monthly'
              ? `Record Payment (${checkedBoxes.length} month${checkedBoxes.length > 1 ? 's' : ''})`
              : `Record Payment (${checkedBoxes.length} selected)`
            : category === 'monthly'
              ? 'Record Month Payment'
              : 'Record Custom Payment';
        }
      };

      syncTotalAmount();
      previewBox.querySelectorAll('.alloc-check').forEach((cb) => {
        cb.addEventListener('change', () => {
          if (cb.checked) selectedIds.add(cb.dataset.id);
          else selectedIds.delete(cb.dataset.id);
          const chip = cb.closest('.month-chip');
          if (chip) {
            chip.classList.toggle('border-teal-500', cb.checked);
            chip.classList.toggle('bg-teal-50', cb.checked);
            chip.classList.toggle('text-teal-900', cb.checked);
            chip.classList.toggle('border-slate-300', !cb.checked);
            chip.classList.toggle('bg-white', !cb.checked);
            chip.classList.toggle('text-slate-700', !cb.checked);
          } else {
            const row = cb.closest('div');
            row?.classList.toggle('border-teal-400', cb.checked);
            row?.classList.toggle('ring-1', cb.checked);
            row?.classList.toggle('ring-teal-200', cb.checked);
            row?.classList.toggle('border-slate-200', !cb.checked);
          }
          syncTotalAmount();
        });
      });
      previewBox.querySelector('#pay-select-all-btn')?.addEventListener('click', () => {
        filtered.forEach((o) => selectedIds.add(o.id));
        renderFilteredObligations();
      });
      previewBox.querySelector('#pay-clear-all-btn')?.addEventListener('click', () => {
        filtered.forEach((o) => selectedIds.delete(o.id));
        renderFilteredObligations();
      });
      previewBox
        .querySelector('#pay-generate-advance-btn')
        ?.addEventListener('click', handleGenerateAdvanceMonth);
    }

    async function handleGenerateAdvanceMonth() {
      const code = stateCodeInput.value.trim();
      const month = monthPickerInput?.value || '';
      if (!code || !month) return;
      const btn = previewBox.querySelector('#pay-generate-advance-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Adding...';
      }
      try {
        const res = await api.generateMemberAdvanceMonth(group.groupId, code, month);
        showToast(
          res.data?.created
            ? `Added ${formatMonthLabel(`${month}-01`)} for ${code.toUpperCase()}.`
            : `${formatMonthLabel(`${month}-01`)} already exists for ${code.toUpperCase()}.`
        );
        await fetchMemberObligations(false, { preserveSelection: true });
      } catch (error) {
        showToast(error.message, 'error');
        if (btn) {
          btn.disabled = false;
          btn.textContent = `+ Add ${formatMonthLabel(`${month}-01`)} for this member`;
        }
      }
    }

    async function fetchMemberObligations(
      showMissingToast = false,
      { preserveSelection = false } = {}
    ) {
      const code = stateCodeInput.value.trim().toUpperCase();
      if (!code) {
        verifiedMemberCode = null;
        if (memberStatusEl) memberStatusEl.innerHTML = '';
        if (showMissingToast) showToast('Enter a State Code first.', 'warning');
        return false;
      }
      if (loadDuesBtn) loadDuesBtn.disabled = true;
      if (loadDuesIcon) loadDuesIcon.classList.add('animate-spin');
      if (loadDuesLabel) loadDuesLabel.textContent = 'Loading...';
      previewBox.innerHTML = 'Checking member and loading dues...';
      if (!preserveSelection) {
        selectedIds.clear();
      }
      try {
        let res = await api.getMemberFinancialSummary(group.groupId, code);
        verifiedMemberCode = res.data.member?.stateCode || code;
        let allObligations = res.data.obligations || [];
        loadedMonthlyPeriods = new Set(
          allObligations
            .filter((o) => o.dueType === 'monthly' && o.billingPeriod)
            .map((o) => o.billingPeriod)
        );

        const currentMonth = new Date().toISOString().slice(0, 7);
        const currentPeriod = `${currentMonth}-01`;
        if (
          !loadedMonthlyPeriods.has(currentPeriod) &&
          res.data.member?.membershipStatus === 'active'
        ) {
          try {
            const genRes = await api.generateAdvanceMonth(group.groupId, code, currentMonth);
            if (genRes.data?.created) {
              res = await api.getMemberFinancialSummary(group.groupId, code);
              allObligations = res.data.obligations || [];
              loadedMonthlyPeriods = new Set(
                allObligations
                  .filter((o) => o.dueType === 'monthly' && o.billingPeriod)
                  .map((o) => o.billingPeriod)
              );
            }
          } catch {
            // Current month may be outside service dates or lack an active rate
          }
        }

        loadedUnpaidObligations = allObligations.filter((o) => Number(o.outstandingBalance) > 0);
        const totalOutstanding = loadedUnpaidObligations.reduce(
          (sum, o) => sum + Number(o.outstandingBalance || 0),
          0
        );
        if (memberStatusEl) {
          const outstandingClass = totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700';
          const memberName = res.data.member?.fullName || '';
          const clearedAt = res.data.member?.clearedAt || null;
          memberStatusEl.innerHTML = `<span class="block text-emerald-700 font-medium">✓ ${memberName ? `<strong>${escapeHtml(memberName)}</strong> ` : ''}(${escapeHtml(verifiedMemberCode)})${clearedAt ? ` · <span class="font-semibold">Cleared (${escapeHtml(formatDate(clearedAt))})</span>` : ''}</span><span class="block ${outstandingClass} font-semibold">Total Outstanding: ${escapeHtml(formatNaira(totalOutstanding))}</span>`;
        }
        renderFilteredObligations();
        return true;
      } catch (error) {
        verifiedMemberCode = null;
        loadedUnpaidObligations = [];
        loadedMonthlyPeriods = new Set();
        const isNotRegistered = /not found|does not belong/i.test(error.message || '');
        const displayMessage = isNotRegistered
          ? `${code} is not registered in this CDS group.`
          : error.message;
        if (memberStatusEl) {
          memberStatusEl.innerHTML = `<span class="text-rose-700 font-medium">✕ ${escapeHtml(displayMessage)}</span>`;
        }
        previewBox.innerHTML = `<span class="text-rose-700">${escapeHtml(displayMessage)}</span>`;
        return false;
      } finally {
        if (loadDuesBtn) loadDuesBtn.disabled = false;
        if (loadDuesIcon) loadDuesIcon.classList.remove('animate-spin');
        if (loadDuesLabel) loadDuesLabel.textContent = 'Load Dues';
      }
    }

    form.querySelectorAll('input[name="dueCategory"]').forEach((radio) => {
      radio.addEventListener('change', renderFilteredObligations);
    });

    monthPickerInput?.addEventListener('change', renderFilteredObligations);
    customSelectInput?.addEventListener('change', renderFilteredObligations);

    // Explicit search only: typing alone never fetches. Editing the code
    // clears the previously verified member/result; clicking Load Dues
    // (or pressing Enter in the field) looks the member up and shows
    // their dues in the preview below.
    stateCodeInput.addEventListener('input', () => {
      verifiedMemberCode = null;
      if (memberStatusEl) memberStatusEl.innerHTML = '';
    });

    stateCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        fetchMemberObligations(true);
      }
    });

    container.querySelector('#load-obligations-btn').addEventListener('click', () => {
      fetchMemberObligations(true);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const enteredCode = String(fd.get('stateCode') || '')
        .trim()
        .toUpperCase();
      if (!verifiedMemberCode || verifiedMemberCode !== enteredCode) {
        const isValidMember = await fetchMemberObligations(false);
        if (!isValidMember) {
          showToast('State Code must belong to a registered member of this CDS group.', 'error');
          return;
        }
      }
      const category = fd.get('dueCategory');
      const submitterId = e.submitter?.id || 'pay-submit-btn';
      const isMultiSubmit = submitterId === 'pay-multi-submit-btn';

      let allocations = [];
      // Whatever months/dues are checked is exactly what gets recorded,
      // whichever submit button was used. The single month/custom pickers
      // above are only a shortcut that pre-checks their entry (and the
      // fallback when nothing is checked).
      const checkedAllocations = [...previewBox.querySelectorAll('.alloc-check:checked')].map(
        (cb) => ({
          obligationId: cb.dataset.id,
          amount: Number(cb.dataset.max || 0),
        })
      );
      if (checkedAllocations.length > 0) {
        allocations = checkedAllocations;
      } else if (category === 'monthly') {
        const pickedMonth = monthPickerInput?.value || '';
        const pickedPeriod = pickedMonth ? `${pickedMonth}-01` : '';
        const singleMatch = loadedUnpaidObligations.find(
          (o) => o.dueType === 'monthly' && o.billingPeriod === pickedPeriod
        );
        if (!singleMatch) {
          showToast(
            pickedPeriod
              ? `${formatMonthLabel(pickedPeriod)} has no unpaid obligation to record.`
              : 'Pick a month first.',
            'warning'
          );
          return;
        }
        allocations = [
          {
            obligationId: singleMatch.id,
            amount: Number(singleMatch.outstandingBalance || 0),
          },
        ];
      } else {
        const pickedCustomName = customSelectInput?.value || '';
        const singleMatch = pickedCustomName
          ? loadedUnpaidObligations.find(
              (o) => o.dueType === 'custom' && o.dueName === pickedCustomName
            )
          : null;
        if (singleMatch) {
          allocations = [
            {
              obligationId: singleMatch.id,
              amount: Number(singleMatch.outstandingBalance || 0),
            },
          ];
        } else {
          allocations = [...previewBox.querySelectorAll('.alloc-check:checked')].map((cb) => ({
            obligationId: cb.dataset.id,
            amount: Number(cb.dataset.max || 0),
          }));
        }
      }

      if (allocations.length === 0) {
        showToast(
          category === 'monthly'
            ? 'Select at least one unpaid month to record payment.'
            : 'Select at least one unpaid custom due to record payment.',
          'warning'
        );
        return;
      }

      const totalToPay = allocations.reduce((sum, a) => sum + Number(a.amount || 0), 0);
      const btn =
        (isMultiSubmit
          ? container.querySelector('#pay-multi-submit-btn')
          : container.querySelector('#pay-submit-btn')) ||
        container.querySelector('#pay-submit-btn');
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Recording...';
      try {
        await api.recordPayment(group.groupId, {
          stateCode: fd.get('stateCode'),
          amountReceived: Number(totalToPay.toFixed(2)),
          paymentMethod: 'bank_transfer',
          reference: fd.get('reference') || undefined,
          allocations,
        });
        showToast('Payment recorded successfully.');
        form.reset();
        verifiedMemberCode = null;
        if (memberStatusEl) memberStatusEl.innerHTML = '';
        loadedUnpaidObligations = [];
        selectedIds.clear();
        renderFilteredObligations();
        state.page = 1;
        await loadPayments();
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    });
  }

  async function loadPayments() {
    historyContainer.innerHTML = renderLoading('Loading payment history...');
    try {
      const res = await api.getPayments(group.groupId, state);
      const { payments, pagination } = res.data;

      if (!payments.length) {
        historyContainer.innerHTML = renderEmpty(
          state.search || state.paymentMethod
            ? 'No payments found matching your search.'
            : 'No payments found.'
        );
        return;
      }

      historyContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div class="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">Recent Payments</h3>
            <span class="text-xs text-slate-500">${pagination.totalPayments} total</span>
          </div>
          <div tabindex="0" role="region" aria-label="Recently recorded payments" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[42%] px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Amount Paid</th>
                  <th scope="col" class="max-md:w-[18%] px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${payments
                  .map(
                    (p) => `
                  <tr>
                    <td class="px-4 py-3"><span class="font-semibold text-slate-900">${escapeHtml(p.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(p.fullName)}</span></td>
                    <td class="px-4 py-3 whitespace-nowrap">
                      <span class="font-semibold text-emerald-700">${escapeHtml(formatNaira(p.amountReceived))}</span><br>
                      <span class="text-xs font-normal text-slate-400">${escapeHtml(formatDate(p.receivedAt))}</span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap"><a href="#/payments/${escapeHtml(p.id)}" aria-label="View payment from ${escapeHtml(p.stateCode)}" class="inline-block rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">View</a></td>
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
