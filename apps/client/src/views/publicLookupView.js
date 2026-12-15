import { api } from '../api/client.js';
import {
  escapeHtml,
  formatDate,
  formatMonthLabel,
  formatNaira,
  formatNetDue,
  statusBadge,
} from '../utils/format.js';
import { renderError, renderKpiCard, showToast } from '../components/ui.js';
import { downloadMemberStatementPdf } from '../utils/pdfReports.js';
import { bindPublicHeaderEvents, renderPublicHeader } from '../components/publicHeader.js';

export function renderPublicLookupView(container, { embedded = false } = {}) {
  // Platform analytics funnel: record this page view (best-effort).
  void api
    .recordActivity({ eventType: 'lookup_page_view', source: embedded ? 'embedded' : 'public' })
    .catch(() => {});
  if (embedded) {
    container.innerHTML = `
      <div class="space-y-6">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Check Report</h2>
          <p class="text-sm text-slate-600">Look up a Corp Member's monthly and custom CDS dues report using their State Code and the last 4 digits of their Call-up Number.</p>
        </div>

        <form id="public-lookup-form" class="max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div class="space-y-4">
            <div>
              <label for="lookup-identifier" class="block text-sm font-medium text-slate-700">
                State Code <span class="text-rose-500" aria-hidden="true">*</span>
              </label>
              <input
                id="lookup-identifier"
                name="stateCode"
                type="text"
                required
                autocorrect="off"
                autocapitalize="characters"
                spellcheck="false"
                placeholder="e.g. TEST001"
                class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label for="lookup-last4" class="block text-sm font-medium text-slate-700">
                Last 4 Digits of Call-up Number <span class="text-rose-500" aria-hidden="true">*</span>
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
                class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          <div class="pt-1">
            <button
              id="lookup-submit-btn"
              type="submit"
              class="w-full inline-flex items-center justify-center rounded-lg bg-teal-700 px-7 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition"
            >
              Check My Report
            </button>
          </div>
        </form>

        <div id="public-lookup-result" aria-live="polite"></div>
      </div>
    `;
  } else {
    container.innerHTML = `
    <div
      class="relative flex min-h-dvh w-full flex-col bg-slate-950 bg-cover bg-center bg-no-repeat px-4 pt-3 pb-8 sm:px-8 lg:px-12"
      style="background-image: url('/images/cds-hero-bg.jpg');"
    >
      <div class="fixed inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/70 to-slate-950/90 backdrop-blur-xs" aria-hidden="true"></div>

      <div class="relative z-20 w-full">
        ${renderPublicHeader({ activeRoute: '#/lookup', variant: 'glass' })}
      </div>

      <div class="relative z-10 mx-auto my-auto w-full max-w-2xl pt-6">
        <div class="text-center">
          <h1 class="text-2xl font-bold text-white sm:text-3xl">Check Your CDS Report</h1>
          <p class="mt-2 text-sm text-slate-200">Check your monthly and custom CDS dues balance using your State Code and the last 4 digits of your Call-up Number.</p>
        </div>

        <form id="public-lookup-form" class="mt-6 rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-6 shadow-xl shadow-slate-950/30 space-y-4">
          <div class="space-y-4">
            <div>
              <label for="lookup-identifier" class="block text-sm font-medium text-slate-100">
                State Code <span class="text-rose-400" aria-hidden="true">*</span>
              </label>
              <input
                id="lookup-identifier"
                name="stateCode"
                type="text"
                required
                autocorrect="off"
                autocapitalize="characters"
                spellcheck="false"
                placeholder="e.g. TEST001"
                class="mt-1.5 block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
              />
            </div>

            <div>
              <label for="lookup-last4" class="block text-sm font-medium text-slate-100">
                Last 4 Digits of Call-up Number <span class="text-rose-400" aria-hidden="true">*</span>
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
                class="mt-1.5 block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
              />
            </div>
          </div>

          <div class="pt-1">
            <button
              id="lookup-submit-btn"
              type="submit"
              class="w-full inline-flex items-center justify-center rounded-xl bg-teal-600 px-7 py-2.5 text-sm font-semibold text-white shadow-lg shadow-teal-950/30 hover:bg-teal-500 disabled:opacity-60 transition"
            >
              Check My Report
            </button>
          </div>
        </form>

        <div id="public-lookup-result" class="mt-6" aria-live="polite"></div>
      </div>
    </div>
  `;

    bindPublicHeaderEvents(container);
  }

  const form = container.querySelector('#public-lookup-form');
  const identifierInput = container.querySelector('#lookup-identifier');
  const last4Input = container.querySelector('#lookup-last4');
  const submitBtn = container.querySelector('#lookup-submit-btn');
  const resultBox = container.querySelector('#public-lookup-result');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const stateCode = identifierInput.value.trim();
    const lastFourDigits = last4Input.value.trim();

    if (!stateCode || !/^\d{4}$/.test(lastFourDigits)) {
      resultBox.innerHTML = renderError('Please provide a valid State Code and exactly 4 digits.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking...';
    resultBox.innerHTML = '';

    try {
      const res = await api.publicLookup({ stateCode, lastFourDigits });
      const { member, dues, totals } = res.data;
      const todayIso = new Date().toISOString().slice(0, 10);
      const effectiveStatus =
        member.membershipStatus === 'active' &&
        member.serviceEndDate &&
        todayIso > String(member.serviceEndDate).slice(0, 10)
          ? 'completed'
          : member.membershipStatus;
      const daysToPassOut = member.serviceEndDate
        ? Math.ceil(
            (Date.parse(`${String(member.serviceEndDate).slice(0, 10)}T00:00:00Z`) - Date.now()) /
              86400000
          )
        : null;
      const isPassingOutWindow =
        Boolean(member.clearedAt) ||
        effectiveStatus === 'completed' ||
        (daysToPassOut !== null && daysToPassOut <= 60);
      const clearanceState =
        member.clearedAt || Number(totals.outstandingBalance) <= 0 ? 'cleared' : 'not_cleared';

      const heldPosition =
        Array.isArray(member.positionsHeld) && member.positionsHeld.length > 0
          ? member.positionsHeld[0].position
          : null;

      resultBox.innerHTML = `
        <div class="space-y-6">
          <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 class="text-lg font-bold text-slate-900">${escapeHtml(member.fullName)}</h2>
                <p class="mt-0.5 text-sm text-slate-600">State Code: <span class="font-semibold text-slate-800">${escapeHtml(member.stateCode)}</span></p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                ${statusBadge(effectiveStatus)}
                ${isPassingOutWindow ? statusBadge(clearanceState) : ''}
                <button
                  id="download-public-report-pdf-btn"
                  type="button"
                  class="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  Download Report (PDF)
                </button>
              </div>
            </div>
            <div class="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-600">
              <span>CDS Group: <strong class="text-slate-900">${escapeHtml(member.cdsGroupName || '—')}</strong></span>
              <span>Local Government: <strong class="text-slate-900">${escapeHtml(member.lgaName || '—')}</strong></span>
              ${heldPosition ? `<span>Position Held: <strong class="text-slate-900">${escapeHtml(heldPosition)}</strong></span>` : ''}
              ${member.leftOn ? `<span>Left: <strong class="text-slate-900">${escapeHtml(formatDate(member.leftOn))}</strong></span>` : ''}
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-3">
            ${renderKpiCard({ label: 'Outstanding', value: formatNaira(totals.outstandingBalance), accent: Number(totals.outstandingBalance) > 0 ? 'text-rose-700' : 'text-emerald-700' })}
            ${renderKpiCard({ label: 'Rank', value: 'Coming soon', hint: 'Earned from attendance & commitment', muted: true })}
            ${renderKpiCard({ label: 'Achievements', value: 'Coming soon', hint: 'Badges & milestones', muted: true })}
          </div>

          <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div class="border-b border-slate-200 px-6 py-4">
              <h3 class="text-base font-semibold text-slate-900">Dues Obligations</h3>
            </div>
            <div tabindex="0" role="region" aria-label="Member dues obligations" class="table-wrapper">
              <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" class="max-md:w-[42%] px-4 py-3">Due</th>
                    <th scope="col" class="px-4 py-3">Paid</th>
                    <th scope="col" class="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  ${
                    dues.length === 0
                      ? '<tr><td colspan="3" class="px-4 py-6 text-center text-slate-500">No dues obligations found.</td></tr>'
                      : dues
                          .map(
                            (due) => `
                      <tr>
                        <td class="px-4 py-3 whitespace-nowrap">
                          <span class="font-medium text-slate-900">${escapeHtml(due.dueName)}</span><br>
                          <span class="text-xs font-normal text-slate-400">${due.billingPeriod ? escapeHtml(formatMonthLabel(due.billingPeriod)) : escapeHtml(formatDate(due.dueDate))}</span>
                        </td>
                        <td class="px-4 py-3 whitespace-nowrap">
                          <span class="text-emerald-700">${escapeHtml(formatNaira(due.amountPaid))}</span><br>
                          <span class="text-xs font-normal ${Number(due.outstandingBalance) > 0 ? 'text-rose-600' : 'text-slate-400'}">${escapeHtml(formatNaira(due.outstandingBalance))} outstanding</span>
                        </td>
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

      resultBox
        .querySelector('#download-public-report-pdf-btn')
        ?.addEventListener('click', async (pdfEvent) => {
          const pdfBtn = pdfEvent.currentTarget;
          pdfBtn.disabled = true;
          pdfBtn.textContent = 'Generating PDF...';
          try {
            await downloadMemberStatementPdf({
              groupName: member.cdsGroupName || 'CDS Group',
              lgaName: member.lgaName,
              stateName: member.stateName,
              member: {
                stateCode: member.stateCode,
                fullName: member.fullName,
                membershipStatus: effectiveStatus,
              },
              obligations: dues,
              payments: [],
            });
            showToast('CDS report PDF downloaded.');
          } catch (err) {
            showToast(err.message || 'Unable to generate PDF.', 'error');
          } finally {
            pdfBtn.disabled = false;
            pdfBtn.textContent = 'Download Report (PDF)';
          }
        });
    } catch (error) {
      resultBox.innerHTML = renderError(error.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Check My Report';
    }
  });
}
