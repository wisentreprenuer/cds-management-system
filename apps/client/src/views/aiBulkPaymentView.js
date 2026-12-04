import { api } from '../api/client.js';
import { escapeHtml, formatNaira } from '../utils/format.js';
import { renderError, showToast } from '../components/ui.js';

export function renderAiBulkPaymentView(container, group) {
  let latestPreview = null;

  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold text-slate-900">AI-Assisted Bulk Payment Recording</h2>
        <p class="text-sm text-slate-600">Paste natural-language payment notes. The AI only parses text into a preview; the backend validates every member and obligation, and nothing is saved until you approve.</p>
      </div>

      <form id="ai-parse-form" class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="ai-provider" class="block text-xs font-medium text-slate-600">LLM Provider</label>
            <select id="ai-provider" name="provider" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="gemini">Google Gemini</option>
              <option value="groq">Groq</option>
              <option value="cloudflare">Cloudflare Workers AI</option>
            </select>
          </div>
          <div>
            <label for="ai-method" class="block text-xs font-medium text-slate-600">Default Payment Method</label>
            <select id="ai-method" name="paymentMethod" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="pos">POS</option>
            </select>
          </div>
        </div>

        <div>
          <div class="flex items-center justify-between">
            <label for="ai-text" class="block text-sm font-medium text-slate-700">Payment Notes *</label>
            <button id="ai-sample-btn" type="button" class="text-xs font-medium text-teal-700 hover:text-teal-800">Insert example</button>
          </div>
          <textarea
            id="ai-text"
            name="text"
            rows="5"
            required
            placeholder="Example:&#10;TEST001 paid January, February and March 2026.&#10;TEST008 paid January and February 2026."
            class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
          ></textarea>
        </div>

        <div class="flex justify-end">
          <button id="ai-parse-btn" type="submit" class="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Parse & Preview</button>
        </div>
      </form>

      <div id="ai-preview-container" aria-live="polite"></div>
      <div id="ai-result-container" aria-live="polite"></div>
    </div>
  `;

  const form = container.querySelector('#ai-parse-form');
  const textArea = container.querySelector('#ai-text');
  const parseBtn = container.querySelector('#ai-parse-btn');
  const previewContainer = container.querySelector('#ai-preview-container');
  const resultContainer = container.querySelector('#ai-result-container');

  container.querySelector('#ai-sample-btn').addEventListener('click', () => {
    textArea.value =
      'TEST001 paid January, February and March 2026.\nTEST008 paid January and February 2026.';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    previewContainer.innerHTML = '';
    resultContainer.innerHTML = '';
    parseBtn.disabled = true;
    parseBtn.textContent = 'Parsing...';

    const fd = new FormData(form);
    try {
      const res = await api.aiParseBulkPayments(group.groupId, {
        text: fd.get('text'),
        provider: fd.get('provider'),
        paymentMethod: fd.get('paymentMethod'),
      });
      latestPreview = res.data;
      renderPreview(latestPreview);
    } catch (error) {
      previewContainer.innerHTML = renderError(error.message);
    } finally {
      parseBtn.disabled = false;
      parseBtn.textContent = 'Parse & Preview';
    }
  });

  function renderPreview(preview) {
    const items = preview.items || [];
    previewContainer.innerHTML = `
      <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h3 class="text-base font-bold text-slate-900">Validation Preview (${escapeHtml(preview.provider)})</h3>
            <p class="text-xs text-slate-600">${preview.summary.readyCount} ready to execute &middot; ${preview.summary.errorCount} with errors</p>
          </div>
          <button id="ai-approve-btn" type="button" ${preview.summary.readyCount === 0 ? 'disabled' : ''} class="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-40">
            Approve & Execute Selected
          </button>
        </div>

        <div tabindex="0" role="region" aria-label="AI parsed payment preview" class="table-wrapper">
          <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
              <tr>
                <th scope="col" class="px-3 py-3">Approve</th>
                <th scope="col" class="px-3 py-3">Member</th>
                <th scope="col" class="px-3 py-3">Matched Allocations</th>
                <th scope="col" class="px-3 py-3">Amount</th>
                <th scope="col" class="px-3 py-3">Validation</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 bg-white">
              ${items
                .map(
                  (item, idx) => `
                <tr>
                  <td class="px-3 py-3">
                    <input type="checkbox" class="ai-approve-check accent-teal-700" data-idx="${idx}" ${item.valid ? 'checked' : 'disabled'} />
                  </td>
                  <td class="px-3 py-3">
                    <span class="font-semibold text-slate-900">${escapeHtml(item.stateCode)}</span>
                    ${item.fullName ? `<br><span class="text-xs text-slate-500">${escapeHtml(item.fullName)}</span>` : ''}
                  </td>
                  <td class="px-3 py-3 text-xs text-slate-700">
                    ${
                      item.allocations.length
                        ? item.allocations
                            .map(
                              (a) =>
                                `<div>${escapeHtml(a.dueName)} (${escapeHtml(a.billingPeriod || 'Custom')}): <strong>${escapeHtml(formatNaira(a.amount))}</strong></div>`
                            )
                            .join('')
                        : '—'
                    }
                  </td>
                  <td class="px-3 py-3 font-semibold text-slate-900">${escapeHtml(formatNaira(item.suggestedAmountReceived))}</td>
                  <td class="px-3 py-3 text-xs">
                    ${item.errors.map((err) => `<div class="text-rose-700">Error: ${escapeHtml(err)}</div>`).join('')}
                    ${item.warnings.map((w) => `<div class="text-amber-700">Note: ${escapeHtml(w)}</div>`).join('')}
                    ${item.errors.length === 0 && item.warnings.length === 0 ? '<span class="text-emerald-700 font-medium">Valid</span>' : ''}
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

    const approveBtn = previewContainer.querySelector('#ai-approve-btn');
    approveBtn.addEventListener('click', async () => {
      const selected = [...previewContainer.querySelectorAll('.ai-approve-check:checked')].map(
        (cb) => {
          const item = items[Number(cb.dataset.idx)];
          return {
            stateCode: item.stateCode,
            amountReceived: Number(item.suggestedAmountReceived),
            paymentMethod: item.paymentMethod,
            notes: item.notes,
            allocations: item.allocations.map((a) => ({
              obligationId: a.obligationId,
              amount: Number(a.amount),
            })),
          };
        }
      );

      if (!selected.length) {
        showToast('Select at least one valid item to execute.', 'warning');
        return;
      }

      approveBtn.disabled = true;
      approveBtn.textContent = 'Executing...';
      try {
        const res = await api.aiExecuteBulkPayments(group.groupId, selected);
        showToast(res.message);
        resultContainer.innerHTML = `
          <div class="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
            <p class="font-semibold">${escapeHtml(res.message)}</p>
            <ul class="mt-2 list-disc pl-5 text-xs space-y-1">
              ${res.data.results
                .map(
                  (r) =>
                    `<li><strong>${escapeHtml(r.stateCode)}</strong>: ${escapeHtml(r.status)}${r.message ? ` — ${escapeHtml(r.message)}` : ''}</li>`
                )
                .join('')}
            </ul>
          </div>
        `;
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        approveBtn.disabled = false;
        approveBtn.textContent = 'Approve & Execute Selected';
      }
    });
  }
}
