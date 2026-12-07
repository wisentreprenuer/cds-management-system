import { api } from '../api/client.js';
import {
  attachAutoCapitalize,
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  normalizeCallUpNumber,
  normalizeFullName,
} from '../utils/format.js';
import { showToast } from './ui.js';

function attachLightDismiss(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e)) dialog.close();
  });
}

function createModalDialog(id, titleText, bodyHtml) {
  document.getElementById(id)?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = id;
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.className =
    'modal-pop m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl max-h-[88dvh] overflow-y-auto';

  dialog.innerHTML = `
    <div class="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
      <h1 id="${id}-title" class="text-base font-bold text-slate-900">${escapeHtml(titleText)}</h1>
      <button type="button" data-close-dialog class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label="Close popup">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
    <div class="p-5">${bodyHtml}</div>
  `;

  document.body.appendChild(dialog);
  attachLightDismiss(dialog);
  dialog.querySelector('[data-close-dialog]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}

export function openQuickActionsSheet(group, onActionSuccess) {
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);
  const canManage = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );

  document.getElementById('quick-actions-sheet')?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'quick-actions-sheet';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'quick-actions-title');
  dialog.className =
    'mt-auto mb-0 mx-auto w-full max-w-lg rounded-t-3xl sm:my-auto sm:rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl touch-pan-x';

  dialog.innerHTML = `
    <div class="px-5 pt-3 pb-6 sm:p-6">
      <div id="sheet-drag-zone" class="cursor-grab active:cursor-grabbing select-none">
        <div class="mx-auto mb-4 h-1.5 w-12 rounded-full bg-slate-300 sm:hidden"></div>
        <div class="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h1 id="quick-actions-title" class="text-base font-bold text-slate-900">Quick Actions</h1>
            <p class="text-xs text-slate-500">${escapeHtml(group.groupName)} &middot; ${escapeHtml(group.role)}</p>
          </div>
          <button type="button" data-close-sheet class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      <div class="mt-4 grid grid-cols-2 gap-3">
        ${
          canRecord
            ? `
          <button type="button" data-action="record-payment" class="quick-action-card flex flex-col items-start gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-left hover:bg-teal-100/70 transition-colors">
            <span class="rounded-lg bg-teal-700 p-2 text-white">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6v12m6-6H6" /></svg>
            </span>
            <span class="text-sm font-semibold text-slate-900">Record Payment</span>
            <span class="text-xs text-slate-600">Log cash or transfer</span>
          </button>
        `
            : ''
        }

        ${
          canRecord || canManage
            ? `
          <button type="button" data-action="ai-assist" class="quick-action-card flex flex-col items-start gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left hover:bg-slate-100 transition-colors">
            <span class="rounded-lg bg-slate-800 p-2 text-white">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
            </span>
            <span class="text-sm font-semibold text-slate-900">AI Assist</span>
            <span class="text-xs text-slate-600">Prompt bulk tasks</span>
          </button>
        `
            : ''
        }

        ${
          canManage
            ? `
          <button type="button" data-action="register-member" class="quick-action-card flex flex-col items-start gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left hover:bg-slate-100 transition-colors">
            <span class="rounded-lg bg-indigo-600 p-2 text-white">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" /></svg>
            </span>
            <span class="text-sm font-semibold text-slate-900">Register Member</span>
            <span class="text-xs text-slate-600">Add new Corp Member</span>
          </button>

          <button type="button" data-action="create-custom-due" class="quick-action-card flex flex-col items-start gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left hover:bg-slate-100 transition-colors">
            <span class="rounded-lg bg-amber-600 p-2 text-white">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" /></svg>
            </span>
            <span class="text-sm font-semibold text-slate-900">Create Custom Due</span>
            <span class="text-xs text-slate-600">Project or excursion</span>
          </button>
        `
            : ''
        }

        <button type="button" data-action="reports" class="quick-action-card flex flex-col items-start gap-1.5 rounded-xl border border-slate-200 bg-white p-4 text-left hover:bg-slate-50 transition-colors">
          <span class="text-sm font-semibold text-slate-900">Reports</span>
          <span class="text-xs text-slate-500">Financial summaries</span>
        </button>

        <button type="button" data-action="governance" class="quick-action-card flex flex-col items-start gap-1.5 rounded-xl border border-slate-200 bg-white p-4 text-left hover:bg-slate-50 transition-colors">
          <span class="text-sm font-semibold text-slate-900">Leadership & Admin</span>
          <span class="text-xs text-slate-500">Roles & audit trail</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(dialog);
  attachLightDismiss(dialog);

  const animateClose = () => {
    dialog.style.transition = 'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.2s ease';
    dialog.style.transform = 'translateY(100%)';
    dialog.style.opacity = '0';
    setTimeout(() => {
      if (dialog.open) dialog.close();
    }, 220);
  };

  // Drag-to-dismiss gesture for mobile bottom sheet
  const dragZone = dialog.querySelector('#sheet-drag-zone');
  let startY = 0;
  let startTime = 0;
  let currentDy = 0;
  let dragging = false;

  const onPointerDown = (e) => {
    if (e.target.closest('[data-close-sheet]')) return;
    dragging = true;
    startY = e.clientY;
    startTime = Date.now();
    currentDy = 0;
    dialog.style.transition = 'none';
    dragZone.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!dragging) return;
    const dy = Math.max(0, e.clientY - startY);
    currentDy = dy;
    dialog.style.transform = `translateY(${dy}px)`;
    dialog.style.opacity = String(Math.max(0.45, 1 - dy / 420));
  };

  const onPointerEnd = () => {
    if (!dragging) return;
    dragging = false;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentDy / elapsed;
    if (currentDy > 100 || velocity > 0.55) {
      animateClose();
    } else {
      dialog.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease';
      dialog.style.transform = 'translateY(0)';
      dialog.style.opacity = '1';
    }
  };

  dragZone.addEventListener('pointerdown', onPointerDown);
  dragZone.addEventListener('pointermove', onPointerMove);
  dragZone.addEventListener('pointerup', onPointerEnd);
  dragZone.addEventListener('pointercancel', onPointerEnd);

  dialog.querySelector('[data-close-sheet]').addEventListener('click', animateClose);
  dialog.addEventListener('close', () => dialog.remove());

  dialog.querySelector('[data-action="record-payment"]')?.addEventListener('click', () => {
    dialog.close();
    openQuickPaymentModal(group, onActionSuccess);
  });
  dialog.querySelector('[data-action="register-member"]')?.addEventListener('click', () => {
    dialog.close();
    openQuickMemberModal(group, onActionSuccess);
  });
  dialog.querySelector('[data-action="create-custom-due"]')?.addEventListener('click', () => {
    dialog.close();
    openQuickCustomDueModal(group, onActionSuccess);
  });
  dialog.querySelector('[data-action="ai-assist"]')?.addEventListener('click', () => {
    dialog.close();
    window.location.hash = '#/ai-assist';
  });
  dialog.querySelector('[data-action="reports"]')?.addEventListener('click', () => {
    dialog.close();
    window.location.hash = '#/reports';
  });
  dialog.querySelector('[data-action="governance"]')?.addEventListener('click', () => {
    dialog.close();
    window.location.hash = '#/governance';
  });

  dialog.showModal();
}

export function openQuickPaymentModal(group, onSuccess) {
  const dialog = createModalDialog(
    'quick-payment-dialog',
    'Record Payment',
    `
      <form id="qp-form" class="space-y-4">
        <div>
          <label for="qp-state-code" class="block text-sm font-medium text-slate-700">State Code *</label>
          <div class="mt-1 flex gap-2">
            <input id="qp-state-code" name="stateCode" required autofocus autocorrect="off" autocapitalize="characters" placeholder="e.g. TEST001" class="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <button id="qp-load-dues" type="button" class="shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">Load Dues</button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="qp-amount" class="block text-sm font-medium text-slate-700">Total Amount (₦) *</label>
            <input id="qp-amount" name="amountReceived" type="number" step="0.01" min="0.01" readonly required placeholder="0.00" class="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900" />
          </div>
          <div>
            <label for="qp-method" class="block text-sm font-medium text-slate-700">Method</label>
            <select id="qp-method" name="paymentMethod" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="pos">POS</option>
            </select>
          </div>
        </div>

        <div>
          <label for="qp-ref" class="block text-sm font-medium text-slate-700">Reference (optional)</label>
          <input id="qp-ref" name="reference" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div class="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div class="flex flex-wrap gap-3 text-xs font-medium text-slate-700">
            <label class="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="qpCategory" value="monthly" checked class="accent-teal-700" />
              <span>Monthly Dues</span>
            </label>
            <label class="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="qpCategory" value="custom" class="accent-teal-700" />
              <span>Custom Due</span>
            </label>
          </div>
          <div id="qp-month-wrap">
            <label for="qp-billing-month" class="block text-xs font-medium text-slate-700">Month Being Paid For</label>
            <input id="qp-billing-month" name="billingMonth" type="month" value="${escapeHtml(new Date().toISOString().slice(0, 7))}" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" />
          </div>
          <div id="qp-custom-wrap" class="hidden">
            <label for="qp-custom-due-select" class="block text-xs font-medium text-slate-700">Select Custom Due</label>
            <select id="qp-custom-due-select" name="customDueId" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
              <option value="">All unpaid custom dues</option>
            </select>
          </div>
          <div id="qp-dues-box" class="text-xs text-slate-600">
            Enter a State Code to load unpaid month(s) or custom dues.
          </div>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" data-cancel-qp class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
          <button id="qp-submit" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Save Payment</button>
        </div>
      </form>
    `
  );

  dialog.querySelector('[data-cancel-qp]').addEventListener('click', () => dialog.close());
  const stateInput = dialog.querySelector('#qp-state-code');
  const amountInput = dialog.querySelector('#qp-amount');
  const monthWrap = dialog.querySelector('#qp-month-wrap');
  const monthInput = dialog.querySelector('#qp-billing-month');
  const customWrap = dialog.querySelector('#qp-custom-wrap');
  const customSelect = dialog.querySelector('#qp-custom-due-select');
  const duesBox = dialog.querySelector('#qp-dues-box');
  let unpaidObligations = [];
  const selectedIds = new Set();

  api
    .getCustomDues(group.groupId)
    .then((res) => {
      const dues = res.data || [];
      if (customSelect) {
        customSelect.innerHTML =
          '<option value="">All unpaid custom dues</option>' +
          dues
            .map(
              (d) =>
                `<option value="${escapeHtml(d.dueName)}">${escapeHtml(d.dueName)} (${escapeHtml(formatNaira(d.configuredAmount))})</option>`
            )
            .join('');
      }
    })
    .catch(() => {});

  function renderQpDues() {
    const category = dialog.querySelector('input[name="qpCategory"]:checked')?.value || 'monthly';
    monthWrap.classList.toggle('hidden', category !== 'monthly');
    customWrap.classList.toggle('hidden', category !== 'custom');
    if (!stateInput.value.trim()) {
      duesBox.textContent =
        category === 'monthly'
          ? 'Enter a State Code to match the selected month (or other unpaid months).'
          : 'Enter a State Code to select a custom due.';
      return;
    }
    const filtered = unpaidObligations.filter((o) => o.dueType === category);
    if (!filtered.length) {
      duesBox.textContent =
        category === 'monthly'
          ? 'No unpaid monthly dues found for this member.'
          : 'No unpaid custom dues found for this member.';
      return;
    }
    const pickedPeriod = monthInput?.value ? `${monthInput.value}-01` : '';
    const pickedCustomName = customSelect?.value || '';
    const hasMatch =
      category === 'monthly' &&
      pickedPeriod &&
      filtered.some((o) => o.billingPeriod === pickedPeriod);
    const hasCustomMatch =
      category === 'custom' &&
      pickedCustomName &&
      filtered.some((o) => o.dueName === pickedCustomName);

    if (hasMatch) {
      const m = filtered.find((o) => o.billingPeriod === pickedPeriod);
      if (m) selectedIds.add(m.id);
    }
    if (hasCustomMatch) {
      const m = filtered.find((o) => o.dueName === pickedCustomName);
      if (m) selectedIds.add(m.id);
    }

    duesBox.innerHTML = `
      <div class="mb-2 flex items-center justify-between gap-2">
        <span class="font-semibold text-slate-800">${category === 'monthly' ? 'Check Month(s) Paid:' : 'Check Custom Due(s):'}</span>
        <div class="flex gap-1.5">
          <button type="button" id="qp-select-all" class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700">All (${filtered.length})</button>
          <button type="button" id="qp-clear-all" class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">Clear</button>
        </div>
      </div>
      ${
        category === 'monthly' && pickedPeriod && !hasMatch
          ? `<p class="mb-2 rounded bg-amber-50 border border-amber-200 px-2 py-1 text-amber-800">No unpaid obligation for <strong>${escapeHtml(formatMonthLabel(pickedPeriod))}</strong>. Select any unpaid month(s) below:</p>`
          : ''
      }
      ${
        category === 'custom' && pickedCustomName && !hasCustomMatch
          ? `<p class="mb-2 rounded bg-amber-50 border border-amber-200 px-2 py-1 text-amber-800">No unpaid obligation for <strong>${escapeHtml(pickedCustomName)}</strong> for this member.</p>`
          : ''
      }
      ${filtered
        .map((o) => {
          const isChecked = selectedIds.has(o.id);
          return `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-200 last:border-0">
          <label class="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
            <input type="checkbox" class="qp-alloc-check accent-teal-700" data-id="${escapeHtml(o.id)}" data-max="${escapeHtml(o.outstandingBalance)}" ${isChecked ? 'checked' : ''} />
            <span><strong>${o.dueType === 'monthly' ? escapeHtml(formatMonthLabel(o.billingPeriod)) : escapeHtml(o.dueName)}</strong></span>
          </label>
          <span class="text-xs font-semibold text-slate-900">${escapeHtml(formatNaira(o.outstandingBalance))}</span>
        </div>
      `;
        })
        .join('')}
      <p id="qp-selected-summary" class="mt-1.5 text-[11px] font-medium text-teal-800"></p>
    `;

    const summaryEl = duesBox.querySelector('#qp-selected-summary');
    const syncTotal = () => {
      const checked = [...duesBox.querySelectorAll('.qp-alloc-check:checked')];
      const total = checked.reduce((sum, cb) => {
        const val = Number(cb.dataset.max || 0);
        return sum + (Number.isFinite(val) ? val : 0);
      }, 0);
      amountInput.value = total > 0 ? total.toFixed(2) : '';
      if (summaryEl) {
        summaryEl.textContent = checked.length
          ? `${checked.length} selected — Total: ${formatNaira(total)}`
          : 'No obligations selected yet.';
      }
    };
    syncTotal();
    duesBox.querySelectorAll('.qp-alloc-check').forEach((cb) =>
      cb.addEventListener('change', () => {
        if (cb.checked) selectedIds.add(cb.dataset.id);
        else selectedIds.delete(cb.dataset.id);
        syncTotal();
      })
    );
    duesBox
      .querySelectorAll('.qp-amt-input')
      .forEach((inp) => inp.addEventListener('input', syncTotal));
    duesBox.querySelector('#qp-select-all')?.addEventListener('click', () => {
      filtered.forEach((o) => selectedIds.add(o.id));
      renderQpDues();
    });
    duesBox.querySelector('#qp-clear-all')?.addEventListener('click', () => {
      filtered.forEach((o) => selectedIds.delete(o.id));
      renderQpDues();
    });
  }

  async function loadQpDues(warnIfEmpty = false) {
    const code = stateInput.value.trim();
    if (!code) {
      if (warnIfEmpty) showToast('Enter a State Code first.', 'warning');
      return;
    }
    duesBox.textContent = 'Loading unpaid obligations...';
    selectedIds.clear();
    try {
      const res = await api.getMemberFinancialSummary(group.groupId, code);
      unpaidObligations = (res.data.obligations || []).filter(
        (o) => Number(o.outstandingBalance) > 0
      );
      renderQpDues();
    } catch (err) {
      unpaidObligations = [];
      duesBox.innerHTML = `<span class="text-rose-700">${escapeHtml(err.message)}</span>`;
    }
  }

  dialog
    .querySelectorAll('input[name="qpCategory"]')
    .forEach((r) => r.addEventListener('change', renderQpDues));
  monthInput?.addEventListener('change', renderQpDues);
  customSelect?.addEventListener('change', renderQpDues);
  stateInput.addEventListener('blur', () => {
    if (stateInput.value.trim()) loadQpDues(false);
  });
  dialog.querySelector('#qp-load-dues').addEventListener('click', () => loadQpDues(true));

  dialog.querySelector('#qp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const allocations = [...duesBox.querySelectorAll('.qp-alloc-check:checked')].map((cb) => ({
      obligationId: cb.dataset.id,
      amount: Number(cb.dataset.max || 0),
    }));
    if (allocations.length === 0) {
      showToast('Select at least one unpaid due to record payment.', 'warning');
      return;
    }

    const btn = dialog.querySelector('#qp-submit');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      await api.recordPayment(group.groupId, {
        stateCode: fd.get('stateCode'),
        amountReceived: Number(fd.get('amountReceived')),
        paymentMethod: fd.get('paymentMethod'),
        reference: fd.get('reference') || undefined,
        allocations,
      });
      showToast('Payment recorded successfully.');
      dialog.close();
      if (typeof onSuccess === 'function') await onSuccess();
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Save Payment';
    }
  });
}

export function openQuickMemberModal(group, onSuccess) {
  const dialog = createModalDialog(
    'quick-member-dialog',
    'Register Corp Member',
    `
      <form id="qm-form" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="qm-state" class="block text-xs font-medium text-slate-700">NYSC State Code *</label>
            <input id="qm-state" name="stateCode" required autofocus autocorrect="off" autocapitalize="characters" placeholder="e.g. DT/26A/1234" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="qm-callup" class="block text-xs font-medium text-slate-700">Call-up Number *</label>
            <input id="qm-callup" name="callUpNumber" required autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <div>
          <label for="qm-name" class="block text-xs font-medium text-slate-700">Full Name *</label>
          <input id="qm-name" name="fullName" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="qm-phone" class="block text-xs font-medium text-slate-700">Phone Number *</label>
          <input id="qm-phone" name="phoneNumber" type="tel" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="qm-joined" class="block text-xs font-medium text-slate-700">Joined Date *</label>
            <input id="qm-joined" name="joinedOn" type="date" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="qm-end" class="block text-xs font-medium text-slate-700">Passing-Out Date *</label>
            <input id="qm-end" name="serviceEndDate" type="date" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" data-cancel-qm class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
          <button id="qm-submit" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Register</button>
        </div>
      </form>
    `
  );

  attachAutoCapitalize(dialog.querySelector('#qm-state'), 'upper');
  attachAutoCapitalize(dialog.querySelector('#qm-callup'), 'upper');
  attachAutoCapitalize(dialog.querySelector('#qm-name'), 'words');
  dialog.querySelector('[data-cancel-qm]').addEventListener('click', () => dialog.close());
  dialog.querySelector('#qm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = dialog.querySelector('#qm-submit');
    btn.disabled = true;
    btn.textContent = 'Registering...';
    try {
      await api.registerMember(group.groupId, {
        stateCode: normalizeCallUpNumber(String(fd.get('stateCode') || '')),
        callUpNumber: normalizeCallUpNumber(String(fd.get('callUpNumber') || '')),
        fullName: normalizeFullName(String(fd.get('fullName') || '')),
        phoneNumber: fd.get('phoneNumber'),
        joinedOn: fd.get('joinedOn'),
        serviceEndDate: fd.get('serviceEndDate'),
      });
      showToast('Member registered successfully.');
      dialog.close();
      if (typeof onSuccess === 'function') await onSuccess();
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Register';
    }
  });
}

export function openQuickCustomDueModal(group, onSuccess) {
  const dialog = createModalDialog(
    'quick-custom-due-dialog',
    'Create Custom Due (All Active Members)',
    `
      <form id="qcd-form" class="space-y-3">
        <div>
          <label for="qcd-name" class="block text-xs font-medium text-slate-700">Due Name *</label>
          <input id="qcd-name" name="name" required autofocus class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="qcd-amount" class="block text-xs font-medium text-slate-700">Amount (₦) *</label>
            <input id="qcd-amount" name="amount" type="number" step="0.01" min="1" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="qcd-date" class="block text-xs font-medium text-slate-700">Due Date</label>
            <input id="qcd-date" name="dueDate" type="date" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <div>
          <label for="qcd-desc" class="block text-xs font-medium text-slate-700">Description</label>
          <input id="qcd-desc" name="description" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" data-cancel-qcd class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
          <button id="qcd-submit" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Create Due</button>
        </div>
      </form>
    `
  );

  dialog.querySelector('[data-cancel-qcd]').addEventListener('click', () => dialog.close());
  dialog.querySelector('#qcd-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = dialog.querySelector('#qcd-submit');
    btn.disabled = true;
    btn.textContent = 'Creating...';
    try {
      await api.createCustomDue(group.groupId, {
        name: fd.get('name'),
        amount: Number(fd.get('amount')),
        dueDate: fd.get('dueDate') || undefined,
        description: fd.get('description') || undefined,
      });
      showToast('Custom due created for all active members.');
      dialog.close();
      if (typeof onSuccess === 'function') await onSuccess();
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Create Due';
    }
  });
}
