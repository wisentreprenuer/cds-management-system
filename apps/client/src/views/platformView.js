import { api } from '../api/client.js';
import { refreshAdminContext, setSelectedGroupId } from '../auth/session.js';
import {
  attachAutoCapitalize,
  escapeHtml,
  formatDate,
  normalizeCallUpNumber,
  normalizeFullName,
} from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderPlatformView(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">Super Admin</p>
        <h2 class="text-xl font-bold text-slate-900">Platform Administration & Group Onboarding</h2>
        <p class="text-sm text-slate-600">Onboard new CDS groups by State and LGA, and switch into any group to manage it.</p>
      </div>

      <form id="onboard-group-form" class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <h3 class="text-base font-semibold text-slate-900">Onboard New CDS Group</h3>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label for="plat-state" class="block text-xs font-medium text-slate-600">State *</label>
            <select id="plat-state" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="">Loading states...</option>
            </select>
          </div>
          <div>
            <label for="plat-lga" class="block text-xs font-medium text-slate-600">LGA *</label>
            <select id="plat-lga" name="lgaId" required disabled class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100">
              <option value="">Select a state first</option>
            </select>
          </div>
          <div>
            <label for="plat-amount" class="block text-xs font-medium text-slate-600">Initial Monthly Due (₦) *</label>
            <input id="plat-amount" name="monthlyDueAmount" type="number" step="0.01" min="1" value="500" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div class="sm:col-span-2 lg:col-span-1">
            <label for="plat-name" class="block text-xs font-medium text-slate-600">CDS Group Name *</label>
            <input id="plat-name" name="name" required placeholder="e.g. Editorial & Publicity CDS" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div class="sm:col-span-2">
            <label for="plat-desc" class="block text-xs font-medium text-slate-600">Description (optional)</label>
            <input id="plat-desc" name="description" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <fieldset class="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <legend class="px-1 text-xs font-semibold uppercase text-slate-600">Initial Group Leader / Owner Login (Optional)</legend>
          <p class="text-xs text-slate-500">Provide the CDS leader's email and details to create their login account and assign them as group <strong>owner</strong>.</p>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label for="own-email" class="block text-xs font-medium text-slate-600">Leader Email</label>
              <input id="own-email" name="ownerEmail" type="email" autocomplete="off" placeholder="leader@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-pass" class="block text-xs font-medium text-slate-600">Temporary Password</label>
              <input id="own-pass" name="ownerPassword" type="password" minlength="6" autocomplete="new-password" placeholder="Min 6 chars" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-name" class="block text-xs font-medium text-slate-600">Full Name</label>
              <input id="own-name" name="ownerFullName" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-phone" class="block text-xs font-medium text-slate-600">Phone Number</label>
              <input id="own-phone" name="ownerPhoneNumber" type="tel" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-code" class="block text-xs font-medium text-slate-600">NYSC State Code</label>
              <input id="own-code" name="ownerStateCode" autocorrect="off" autocapitalize="characters" placeholder="e.g. DT/26A/1234" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-callup" class="block text-xs font-medium text-slate-600">Call-up Number</label>
              <input id="own-callup" name="ownerCallUpNumber" autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-joined" class="block text-xs font-medium text-slate-600">Joined Date</label>
              <input id="own-joined" name="ownerJoinedOn" type="date" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-end" class="block text-xs font-medium text-slate-600">Passing-Out Date</label>
              <input id="own-end" name="ownerServiceEndDate" type="date" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="own-position" class="block text-xs font-medium text-slate-600">Leadership Position</label>
              <input id="own-position" name="ownerPosition" list="own-position-list" value="President" placeholder="e.g. President" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
              <datalist id="own-position-list">
                <option value="President"></option>
                <option value="Vice President"></option>
                <option value="Secretary"></option>
                <option value="Treasurer"></option>
                <option value="PRO"></option>
              </datalist>
            </div>
            <label class="inline-flex items-center gap-2 text-xs text-slate-700 pt-5 cursor-pointer">
              <input type="checkbox" name="ownerMonthlyDuesExempt" checked class="accent-teal-700" />
              <span>Exempt from monthly dues</span>
            </label>
          </div>
        </fieldset>

        <div class="flex justify-end">
          <button id="plat-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Onboard CDS Group</button>
        </div>
      </form>

      <div id="platform-groups-list">${renderLoading('Loading all CDS groups...')}</div>
    </div>
  `;

  const stateSelect = container.querySelector('#plat-state');
  const lgaSelect = container.querySelector('#plat-lga');
  const form = container.querySelector('#onboard-group-form');
  const listBox = container.querySelector('#platform-groups-list');
  const ownerEmailInput = container.querySelector('#own-email');
  const ownerRequiredInputs = [
    '#own-pass',
    '#own-name',
    '#own-phone',
    '#own-code',
    '#own-callup',
    '#own-joined',
    '#own-end',
  ].map((sel) => container.querySelector(sel));

  ownerEmailInput?.addEventListener('input', () => {
    const hasEmail = Boolean(ownerEmailInput.value.trim());
    ownerRequiredInputs.forEach((inp) => {
      if (inp) inp.required = hasEmail;
    });
  });

  async function loadStates() {
    try {
      const res = await api.getStates();
      const states = res.data || [];
      stateSelect.innerHTML =
        '<option value="">Select state</option>' +
        states
          .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`)
          .join('');
    } catch (err) {
      stateSelect.innerHTML = `<option value="">${escapeHtml(err.message)}</option>`;
    }
  }

  stateSelect.addEventListener('change', async () => {
    const stateId = stateSelect.value;
    if (!stateId) {
      lgaSelect.disabled = true;
      lgaSelect.innerHTML = '<option value="">Select a state first</option>';
      return;
    }
    lgaSelect.disabled = true;
    lgaSelect.innerHTML = '<option value="">Loading LGAs...</option>';
    try {
      const res = await api.getLgas(stateId);
      const lgas = res.data || [];
      lgaSelect.innerHTML =
        '<option value="">Select LGA</option>' +
        lgas
          .map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`)
          .join('');
      lgaSelect.disabled = false;
    } catch (err) {
      lgaSelect.innerHTML = `<option value="">${escapeHtml(err.message)}</option>`;
    }
  });

  async function loadGroups() {
    listBox.innerHTML = renderLoading('Loading CDS groups...');
    try {
      const res = await api.getPlatformGroups();
      const groups = res.data || [];
      if (!groups.length) {
        listBox.innerHTML = renderEmpty('No CDS groups onboarded yet.');
        return;
      }

      listBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div class="border-b border-slate-200 px-6 py-4">
            <h3 class="text-base font-semibold text-slate-900">All CDS Groups (${groups.length})</h3>
          </div>
          <div tabindex="0" role="region" aria-label="All CDS groups" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[42%] px-4 py-3">Group Name</th>
                  <th scope="col" class="px-4 py-3">Active Members</th>
                  <th scope="col" class="max-md:w-[18%] px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${groups
                  .map(
                    (g) => `
                  <tr>
                    <td class="px-4 py-3 whitespace-nowrap">
                      <span class="font-semibold text-slate-900">${escapeHtml(g.name)}</span><br>
                      <span class="text-xs font-normal text-slate-400">${escapeHtml(g.stateName || '—')} / ${escapeHtml(g.lgaName || '—')}</span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap">
                      ${g.activeMembers}<br>
                      <span class="text-xs font-normal text-slate-400">Created ${escapeHtml(formatDate(g.createdAt))}</span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap"><button type="button" data-view-group-id="${escapeHtml(g.id)}" aria-label="Manage ${escapeHtml(g.name)}" class="view-group-btn rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">View</button></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      listBox.querySelectorAll('.view-group-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          setSelectedGroupId(btn.dataset.viewGroupId);
          window.location.hash = '#/dashboard';
        });
      });
    } catch (error) {
      listBox.innerHTML = renderError(error.message);
    }
  }

  attachAutoCapitalize(form.querySelector('#own-name'), 'words');
  attachAutoCapitalize(form.querySelector('#own-code'), 'upper');
  attachAutoCapitalize(form.querySelector('#own-callup'), 'upper');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = container.querySelector('#plat-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Onboarding...';
    const fd = new FormData(form);
    const ownerEmail = String(fd.get('ownerEmail') || '').trim();
    const owner = ownerEmail
      ? {
          email: ownerEmail,
          password: String(fd.get('ownerPassword') || ''),
          fullName: normalizeFullName(String(fd.get('ownerFullName') || '')),
          phoneNumber: String(fd.get('ownerPhoneNumber') || '').trim(),
          stateCode: normalizeCallUpNumber(String(fd.get('ownerStateCode') || '')),
          callUpNumber: normalizeCallUpNumber(String(fd.get('ownerCallUpNumber') || '')),
          joinedOn: String(fd.get('ownerJoinedOn') || ''),
          serviceEndDate: String(fd.get('ownerServiceEndDate') || ''),
          position: String(fd.get('ownerPosition') || 'President').trim(),
          monthlyDuesExempt: fd.get('ownerMonthlyDuesExempt') === 'on',
        }
      : undefined;

    try {
      const res = await api.createPlatformGroup({
        name: fd.get('name'),
        description: fd.get('description') || undefined,
        lgaId: fd.get('lgaId'),
        monthlyDueAmount: Number(fd.get('monthlyDueAmount')),
        owner,
      });
      showToast('CDS group onboarded successfully.');
      form.reset();
      lgaSelect.disabled = true;
      await refreshAdminContext();
      setSelectedGroupId(res.data.id);
      await loadGroups();
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Onboard CDS Group';
    }
  });

  await Promise.all([loadStates(), loadGroups()]);
}
