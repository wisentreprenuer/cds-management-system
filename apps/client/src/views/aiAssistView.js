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
        ${
          canRecord
            ? `
          <div class="max-w-xs">
            <label for="ai-method" class="block text-xs font-medium text-slate-600">Default Payment Method</label>
            <select id="ai-method" name="paymentMethod" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="pos">POS</option>
            </select>
          </div>
        `
            : ''
        }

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
        paymentMethod: fd.get('paymentMethod') || 'bank_transfer',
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

  function renderExecutionResult(data, headline) {
    const items = data.items || [];
    const { totalParsed, executedCount, skippedCount, failedCount } = data.summary;

    if (data.intent === 'register_members') {
      resultContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div class="border-b border-slate-200 pb-4">
            <h3 class="text-base font-bold text-slate-900">Bulk Member Registration Results</h3>
            <p class="text-xs text-slate-600">${escapeHtml(headline)} (${totalParsed} parsed &middot; ${executedCount} registered &middot; ${skippedCount} skipped &middot; ${failedCount} failed)</p>
          </div>

          <div tabindex="0" role="region" aria-label="AI member registration results" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-3 py-3">Status</th>
                  <th scope="col" class="px-3 py-3">Member</th>
                  <th scope="col" class="px-3 py-3">Call-up &amp; Phone</th>
                  <th scope="col" class="px-3 py-3">Service Dates</th>
                  <th scope="col" class="px-3 py-3">Details</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${items
                  .map(
                    (item) => `
                  <tr>
                    <td class="px-3 py-3 whitespace-nowrap">${statusPill(item.executionStatus)}</td>
                    <td class="px-3 py-3">
                      <span class="font-semibold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                      <br><span class="text-xs text-slate-500">${escapeHtml(item.fullName || '—')}</span>
                    </td>
                    <td class="px-3 py-3 text-xs text-slate-600">
                      ${escapeHtml(item.callUpNumber || '—')}
                      <br>${escapeHtml(item.phoneNumber || '—')}
                    </td>
                    <td class="px-3 py-3 text-xs text-slate-600">
                      ${escapeHtml(item.joinedOn || '—')} &rarr; ${escapeHtml(item.serviceEndDate || '—')}
                    </td>
                    <td class="px-3 py-3 text-xs">
                      ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                      ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                      ${item.executionStatus === 'executed' ? '<span class="text-emerald-700 font-medium">Registered</span>' : ''}
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      return;
    }

    resultContainer.innerHTML = `
      <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div class="border-b border-slate-200 pb-4">
          <h3 class="text-base font-bold text-slate-900">Bulk Payment Execution Results</h3>
          <p class="text-xs text-slate-600">${escapeHtml(headline)} (${totalParsed} parsed &middot; ${executedCount} recorded &middot; ${skippedCount} skipped &middot; ${failedCount} failed)</p>
        </div>

        <div tabindex="0" role="region" aria-label="AI payment execution results" class="table-wrapper">
          <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
              <tr>
                <th scope="col" class="px-3 py-3">Status</th>
                <th scope="col" class="px-3 py-3">Member</th>
                <th scope="col" class="px-3 py-3">Matched Allocations</th>
                <th scope="col" class="px-3 py-3">Method &amp; Amount</th>
                <th scope="col" class="px-3 py-3">Details</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 bg-white">
              ${items
                .map(
                  (item) => `
                <tr>
                  <td class="px-3 py-3 whitespace-nowrap">${statusPill(item.executionStatus)}</td>
                  <td class="px-3 py-3">
                    <span class="font-semibold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                    ${item.fullName ? `<br><span class="text-xs text-slate-500">${escapeHtml(item.fullName)}</span>` : ''}
                  </td>
                  <td class="px-3 py-3 text-xs text-slate-600">
                    ${
                      item.allocations?.length
                        ? item.allocations
                            .map(
                              (a) =>
                                `<div>${escapeHtml(a.dueName)} ${a.billingPeriod ? `(${escapeHtml(a.billingPeriod.slice(0, 7))})` : ''}: <strong>${escapeHtml(formatNaira(a.amount))}</strong></div>`
                            )
                            .join('')
                        : '—'
                    }
                  </td>
                  <td class="px-3 py-3">
                    <span class="font-semibold text-slate-900">${escapeHtml(formatNaira(item.suggestedAmountReceived))}</span>
                    ${item.paymentMethod ? `<br><span class="text-xs capitalize text-slate-500">${escapeHtml(item.paymentMethod.replace(/_/g, ' '))}</span>` : ''}
                  </td>
                  <td class="px-3 py-3 text-xs">
                    ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                    ${(item.warnings || []).map((w) => `<div class="text-amber-700">${escapeHtml(w)}</div>`).join('')}
                    ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                    ${item.executionStatus === 'executed' && !(item.warnings || []).length ? '<span class="text-emerald-700 font-medium">Recorded</span>' : ''}
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}
