import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  statusBadge,
} from '../utils/format.js';
import { renderError, renderKpiCard } from '../components/ui.js';

export function renderPublicLookupView(container) {
  let lookupMode = 'stateCode';

  container.innerHTML = `
    <div class="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div class="mx-auto max-w-4xl">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">NYSC CDS Dues System</p>
            <h1 class="mt-1 text-2xl font-bold text-slate-900">Public Member Dues Lookup</h1>
            <p class="mt-1 text-sm text-slate-600">Check your monthly and custom CDS dues balance without an account.</p>
          </div>
          <a href="#/login" class="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Admin Login
          </a>
        </div>

        <form id="public-lookup-form" class="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <fieldset class="mb-5">
            <legend class="text-sm font-medium text-slate-700">Lookup Method</legend>
            <div class="mt-2 flex flex-wrap gap-4">
              <label class="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="radio" name="lookupMode" value="stateCode" checked class="accent-teal-700" />
                <span>State Code</span>
              </label>
              <label class="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="radio" name="lookupMode" value="callUpNumber" class="accent-teal-700" />
                <span>Call-up Number</span>
              </label>
            </div>
          </fieldset>

          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label id="identifier-label" for="lookup-identifier" class="block text-sm font-medium text-slate-700">
                State Code <span class="text-rose-600" aria-hidden="true">*</span>
              </label>
              <input
                id="lookup-identifier"
                name="identifier"
                type="text"
                required
                autocorrect="off"
                autocapitalize="characters"
                spellcheck="false"
                placeholder="e.g. TEST001"
                class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <div>
              <label for="lookup-last4" class="block text-sm font-medium text-slate-700">
                Last 4 Digits of Call-up Number <span class="text-rose-600" aria-hidden="true">*</span>
              </label>
              <input
                id="lookup-last4"
                name="lastFourDigits"
                type="text"
                inputmode="numeric"
                maxlength="4"
                pattern="\\d{4}"
                required
                autocorrect="off"
                placeholder="e.g. 1234"
                class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div class="mt-5 flex items-center gap-3">
            <button
              id="lookup-submit-btn"
              type="submit"
              class="inline-flex items-center justify-center rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              Check My Dues
            </button>
          </div>
        </form>

        <div id="public-lookup-result" class="mt-6" aria-live="polite"></div>
      </div>
    </div>
  `;

  const form = container.querySelector('#public-lookup-form');
  const identifierLabel = container.querySelector('#identifier-label');
  const identifierInput = container.querySelector('#lookup-identifier');
  const last4Input = container.querySelector('#lookup-last4');
  const submitBtn = container.querySelector('#lookup-submit-btn');
  const resultBox = container.querySelector('#public-lookup-result');

  form.querySelectorAll('input[name="lookupMode"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      lookupMode = e.target.value;
      if (lookupMode === 'callUpNumber') {
        identifierLabel.innerHTML =
          'Call-up Number <span class="text-rose-600" aria-hidden="true">*</span>';
        identifierInput.placeholder = 'e.g. NYSC/2026/1234';
      } else {
        identifierLabel.innerHTML =
          'State Code <span class="text-rose-600" aria-hidden="true">*</span>';
        identifierInput.placeholder = 'e.g. TEST001';
      }
      identifierInput.value = '';
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = identifierInput.value.trim();
    const lastFourDigits = last4Input.value.trim();

    if (!identifier || !/^\d{4}$/.test(lastFourDigits)) {
      resultBox.innerHTML = renderError('Please provide a valid identifier and exactly 4 digits.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking...';
    resultBox.innerHTML = '';

    try {
      const payload =
        lookupMode === 'callUpNumber'
          ? { callUpNumber: identifier, lastFourDigits }
          : { stateCode: identifier, lastFourDigits };

      const res = await api.publicLookup(payload);
      const { member, dues, totals } = res.data;

      resultBox.innerHTML = `
        <div class="space-y-6">
          <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 class="text-lg font-bold text-slate-900">${escapeHtml(member.fullName)}</h2>
                <p class="mt-0.5 text-sm text-slate-600">State Code: <span class="font-semibold text-slate-800">${escapeHtml(member.stateCode)}</span></p>
              </div>
              <div>${statusBadge(member.membershipStatus)}</div>
            </div>
            <div class="mt-4 flex flex-wrap gap-6 text-xs text-slate-600">
              <span>Joined: <strong class="text-slate-900">${escapeHtml(formatDate(member.joinedOn))}</strong></span>
              ${member.leftOn ? `<span>Left: <strong class="text-slate-900">${escapeHtml(formatDate(member.leftOn))}</strong></span>` : ''}
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            ${renderKpiCard({ label: 'Total Due', value: formatNaira(totals.amountDue) })}
            ${renderKpiCard({ label: 'Total Paid', value: formatNaira(totals.amountPaid), accent: 'text-emerald-700' })}
            ${renderKpiCard({ label: 'Total Waived', value: formatNaira(totals.amountWaived), accent: 'text-sky-700' })}
            ${renderKpiCard({ label: 'Outstanding', value: formatNaira(totals.outstandingBalance), accent: Number(totals.outstandingBalance) > 0 ? 'text-rose-700' : 'text-emerald-700' })}
          </div>

          <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div class="border-b border-slate-200 px-6 py-4">
              <h3 class="text-base font-semibold text-slate-900">Dues Obligations</h3>
            </div>
            <div tabindex="0" role="region" aria-label="Member dues obligations" class="table-wrapper">
              <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" class="px-4 py-3">Due</th>
                    <th scope="col" class="px-4 py-3">Period / Due Date</th>
                    <th scope="col" class="px-4 py-3">Amount Due</th>
                    <th scope="col" class="px-4 py-3">Paid</th>
                    <th scope="col" class="px-4 py-3">Waived</th>
                    <th scope="col" class="px-4 py-3">Outstanding</th>
                    <th scope="col" class="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  ${
                    dues.length === 0
                      ? '<tr><td colspan="7" class="px-4 py-6 text-center text-slate-500">No dues obligations found.</td></tr>'
                      : dues
                          .map(
                            (due) => `
                      <tr>
                        <td class="px-4 py-3 font-medium text-slate-900">${escapeHtml(due.dueName)}</td>
                        <td class="px-4 py-3 text-slate-600">${due.billingPeriod ? escapeHtml(formatMonthLabel(due.billingPeriod)) : escapeHtml(formatDate(due.dueDate))}</td>
                        <td class="px-4 py-3 text-slate-900">${escapeHtml(formatNaira(due.amountDue))}</td>
                        <td class="px-4 py-3 text-emerald-700">${escapeHtml(formatNaira(due.amountPaid))}</td>
                        <td class="px-4 py-3 text-sky-700">${escapeHtml(formatNaira(due.amountWaived))}</td>
                        <td class="px-4 py-3 font-semibold text-slate-900">${escapeHtml(formatNaira(due.outstandingBalance))}</td>
                        <td class="px-4 py-3">${statusBadge(due.status)}</td>
                      </tr>
                    `
                          )
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } catch (error) {
      resultBox.innerHTML = renderError(error.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Check My Dues';
    }
  });
}
