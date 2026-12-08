import { api } from '../api/client.js';
import { escapeHtml, formatNaira } from '../utils/format.js';
import { renderError, showToast } from '../components/ui.js';

export function renderAiAssistView(container, group) {
  const canRegister = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);

  const capabilities = [];
  if (canRegister) capabilities.push('register multiple Corp Members');
  if (canRecord) capabilities.push('record single-member or multi-member payments');

  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold text-slate-900">AI Assist</h2>
        <p class="text-sm text-slate-600">
          Paste a prompt with all task details and AI Assist will parse, validate, and auto-execute valid actions.
          Your role can ${escapeHtml(capabilities.join(' and ') || 'run permitted tasks')}.
        </p>
      </div>

      <form id="ai-assist-form" class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label for="ai-text" class="block text-sm font-medium text-slate-700">Task Prompt *</label>
            <div class="flex flex-wrap items-center gap-3">
              ${
                canRegister
                  ? `<button id="ai-sample-members-btn" type="button" class="text-xs font-medium text-teal-700 hover:text-teal-800">Insert member example</button>`
                  : ''
              }
              ${
                canRecord
                  ? `<button id="ai-sample-payments-btn" type="button" class="text-xs font-medium text-teal-700 hover:text-teal-800">Insert payment example</button>`
                  : ''
              }
            </div>
          </div>
          <textarea
            id="ai-text"
            name="text"
            rows="6"
            required
            placeholder="${
              canRegister && !canRecord
                ? 'Example:\nRegister AB/26A/1001, Jane Doe, Call-up NYSC/ABJ/2026/001122, Phone 08012345678, joined 2026-04-01, passing out 2027-03-31.'
                : 'Example:\nAB/26A/4223 paid Jan and Feb 2026 via bank transfer, and also paid Excursion Levy via cash.\nAB/26A/0556 paid March 2026.'
            }"
            class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
          ></textarea>
        </div>

        <div class="flex justify-end">
          <button id="ai-run-btn" type="submit" class="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Run AI Assist</button>
        </div>
      </form>

      <div id="ai-result-container" aria-live="polite"></div>
    </div>
  `;

  const form = container.querySelector('#ai-assist-form');
  const textArea = container.querySelector('#ai-text');
  const runBtn = container.querySelector('#ai-run-btn');
  const resultContainer = container.querySelector('#ai-result-container');

  container.querySelector('#ai-sample-members-btn')?.addEventListener('click', () => {
    textArea.value =
      'Register these members (all joined 2026-04-01, passing out 2027-03-31):\n' +
      '1. Adaobi Okafor | State Code: AB/26A/1101 | Call-up: NYSC/ABJ/2026/110011 | Phone: 08011112222\n' +
      '2. Tunde Balogun | State Code: AB/26A/1102 | Call-up: NYSC/ABJ/2026/110022 | Phone: 08033334444';
  });

  container.querySelector('#ai-sample-payments-btn')?.addEventListener('click', () => {
    textArea.value =
      'AB/26A/4223 paid January and February 2026 via bank transfer.\n' +
      'AB/26A/0556 paid January 2026 via cash.';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    resultContainer.innerHTML = '';
    runBtn.disabled = true;
    runBtn.textContent = 'Running...';

    const fd = new FormData(form);
    try {
      const res = await api.aiAssistRun(group.groupId, {
        text: fd.get('text'),
        paymentMethod: 'bank_transfer',
      });
      showToast(res.message);
      renderExecutionResult(res.data, res.message);
    } catch (error) {
      resultContainer.innerHTML = renderError(error.message);
    } finally {
      runBtn.disabled = false;
      runBtn.textContent = 'Run AI Assist';
    }
  });

  function statusPill(status) {
    if (status === 'executed') {
      return '<span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Executed</span>';
    }
    if (status === 'skipped') {
      return '<span class="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Skipped</span>';
    }
    return '<span class="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">Failed</span>';
  }

  function renderSummaryHeader(title, { executedCount, skippedCount, failedCount }) {
    return `
      <div class="border-b border-slate-200 pb-4 space-y-3">
        <h3 class="text-base font-bold text-slate-900">${escapeHtml(title)}</h3>
        <div class="grid grid-cols-3 gap-2.5">
          <div class="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-emerald-700">Successful</p>
            <p class="text-lg font-extrabold text-emerald-700">${executedCount}</p>
          </div>
          <div class="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-amber-800">Duplicates / Skipped</p>
            <p class="text-lg font-extrabold text-amber-800">${skippedCount}</p>
          </div>
          <div class="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-rose-700">Failed</p>
            <p class="text-lg font-extrabold text-rose-700">${failedCount}</p>
          </div>
        </div>
      </div>
    `;
  }

  function targetStatusBadge(targetStatus) {
    const styleMap = {
      paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
      unpaid: 'bg-rose-50 text-rose-700 ring-rose-600/20',
      waived: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    };
    const cls = styleMap[targetStatus] || 'bg-slate-100 text-slate-700 ring-slate-500/20';
    return `<span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ring-1 ring-inset ${cls}">Target: ${escapeHtml(targetStatus || '—')}</span>`;
  }

  function renderExecutionResult(data) {
    const items = data.items || [];
    const summary = data.summary || { executedCount: 0, skippedCount: 0, failedCount: 0 };

    if (data.intent === 'register_members') {
      resultContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          ${renderSummaryHeader('Bulk Member Registration', summary)}

          <div class="space-y-3">
            ${items
              .map(
                (item, idx) => `
              <div data-action-card="${idx}" class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                      <span data-status-slot>${statusPill(item.executionStatus)}</span>
                    </div>
                    <p class="text-xs font-medium text-slate-700 mt-0.5">${escapeHtml(item.fullName || '—')}</p>
                  </div>
                  ${
                    item.executionStatus === 'executed'
                      ? `<button
                          type="button"
                          data-reverse-idx="${idx}"
                          data-intent="register_members"
                          data-state-code="${escapeHtml(item.stateCode || '')}"
                          class="ai-reverse-btn rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 transition"
                        >
                          Reverse
                        </button>`
                      : ''
                  }
                </div>
                <div class="grid gap-1 text-xs text-slate-600 sm:grid-cols-2">
                  <div>Call-up: <span class="font-medium text-slate-800">${escapeHtml(item.callUpNumber || '—')}</span></div>
                  <div>Phone: <span class="font-medium text-slate-800">${escapeHtml(item.phoneNumber || '—')}</span></div>
                  <div class="sm:col-span-2">Service Dates: <span class="font-medium text-slate-800">${escapeHtml(item.joinedOn || '—')} &rarr; ${escapeHtml(item.serviceEndDate || '—')}</span></div>
                </div>
                ${
                  (item.errors || []).length || item.executionMessage
                    ? `<div class="text-xs space-y-0.5">
                        ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                        ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                      </div>`
                    : ''
                }
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    } else if (data.intent === 'update_dues_status') {
      resultContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          ${renderSummaryHeader('Dues Status Update', summary)}

          <div class="space-y-3">
            ${items
              .map(
                (item) => `
              <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                      <span>${statusPill(item.executionStatus)}</span>
                      ${targetStatusBadge(item.targetStatus)}
                    </div>
                    ${item.fullName ? `<p class="text-xs font-medium text-slate-700 mt-0.5">${escapeHtml(item.fullName)}</p>` : ''}
                  </div>
                </div>
                ${
                  item.updatedObligations?.length
                    ? `<div class="rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs text-slate-600 space-y-1">
                        ${item.updatedObligations
                          .map(
                            (o) =>
                              `<div class="flex items-center justify-between gap-2"><span>${escapeHtml(o.dueName)}${o.billingPeriod ? ` (${escapeHtml(o.billingPeriod.slice(0, 7))})` : ''}</span><strong class="capitalize text-slate-900">${escapeHtml(o.targetStatus)}</strong></div>`
                          )
                          .join('')}
                      </div>`
                    : ''
                }
                ${
                  (item.errors || []).length || (item.warnings || []).length || item.executionMessage
                    ? `<div class="text-xs space-y-0.5">
                        ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                        ${(item.warnings || []).map((w) => `<div class="text-amber-700">${escapeHtml(w)}</div>`).join('')}
                        ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                      </div>`
                    : ''
                }
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    } else {
      resultContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          ${renderSummaryHeader('Bulk Payment Recording', summary)}

          <div class="space-y-3">
            ${items
              .map(
                (item, idx) => `
              <div data-action-card="${idx}" class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                      <span data-status-slot>${statusPill(item.executionStatus)}</span>
                    </div>
                    ${item.fullName ? `<p class="text-xs font-medium text-slate-700 mt-0.5">${escapeHtml(item.fullName)}</p>` : ''}
                  </div>
                  <div class="flex items-center gap-2">
                    <div class="text-right">
                      <p class="text-sm font-bold text-slate-900">${escapeHtml(formatNaira(item.suggestedAmountReceived))}</p>
                      ${item.paymentMethod ? `<p class="text-[11px] capitalize text-slate-500">${escapeHtml(item.paymentMethod.replace(/_/g, ' '))}</p>` : ''}
                    </div>
                    ${
                      item.executionStatus === 'executed' && item.paymentId
                        ? `<button
                            type="button"
                            data-reverse-idx="${idx}"
                            data-intent="record_payments"
                            data-payment-id="${escapeHtml(item.paymentId)}"
                            class="ai-reverse-btn rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 transition"
                          >
                            Reverse
                          </button>`
                        : ''
                    }
                  </div>
                </div>
                ${
                  item.allocations?.length
                    ? `<div class="rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs text-slate-600 space-y-1">
                        ${item.allocations
                          .map(
                            (a) =>
                              `<div class="flex items-center justify-between gap-2"><span>${escapeHtml(a.dueName)}${a.billingPeriod ? ` (${escapeHtml(a.billingPeriod.slice(0, 7))})` : ''}</span><strong class="text-slate-900">${escapeHtml(formatNaira(a.amount))}</strong></div>`
                          )
                          .join('')}
                      </div>`
                    : ''
                }
                ${
                  (item.errors || []).length || (item.warnings || []).length || item.executionMessage
                    ? `<div class="text-xs space-y-0.5">
                        ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                        ${(item.warnings || []).map((w) => `<div class="text-amber-700">${escapeHtml(w)}</div>`).join('')}
                        ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                      </div>`
                    : ''
                }
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    }

    resultContainer.querySelectorAll('.ai-reverse-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = btn.dataset.reverseIdx;
        const card = resultContainer.querySelector(`[data-action-card="${idx}"]`);
        const statusSlot = card?.querySelector('[data-status-slot]');
        btn.disabled = true;
        btn.textContent = 'Reversing...';
        try {
          await api.aiAssistReverse(group.groupId, {
            intent: btn.dataset.intent,
            paymentId: btn.dataset.paymentId || undefined,
            stateCode: btn.dataset.stateCode || undefined,
          });
          if (statusSlot) {
            statusSlot.innerHTML =
              '<span class="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">Reversed</span>';
          }
          btn.textContent = 'Reversed';
          showToast('Action reversed.');
        } catch (error) {
          showToast(error.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Reverse';
        }
      });
    });
  }
}
