import { api } from '../api/client.js';
import {
  attachAutoCapitalize,
  batchOptionsHtml,
  escapeHtml,
  formatDate,
  formatNaira,
  normalizeCallUpNumber,
  normalizeFullName,
  statusBadge,
  syncBatchSelect,
} from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderMembersView(container, group) {
  const canEdit = ['admin', 'president', 'vice_president', 'secretary'].includes(group.role);
  const state = {
    tab: 'all',
    page: 1,
    limit: 20,
    status: '',
    search: '',
    batch: '',
    clearanceFilter: 'all',
  };

  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Member Management</h2>
          <p class="text-sm text-slate-600">Register, search, update, and manage Corp Member memberships.</p>
        </div>
        ${
          canEdit
            ? `<div class="flex flex-wrap items-center gap-2">
                <button id="toggle-register-btn" type="button" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">+ Register Member</button>
              </div>`
            : ''
        }
      </div>

      ${
        canEdit
          ? `
        <form id="register-member-form" class="hidden rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-base font-semibold text-slate-900">Register New Corp Member</h3>
            <button id="cancel-register-btn" type="button" class="text-sm text-slate-500 hover:text-slate-700">Close</button>
          </div>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label for="reg-state-code" class="block text-sm font-medium text-slate-700">NYSC State Code *</label>
              <input id="reg-state-code" name="stateCode" required autocorrect="off" autocapitalize="characters" placeholder="e.g. DT/26A/1234" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-callup" class="block text-sm font-medium text-slate-700">Call-up Number *</label>
              <input id="reg-callup" name="callUpNumber" required autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-fullname" class="block text-sm font-medium text-slate-700">Full Name *</label>
              <input id="reg-fullname" name="fullName" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-phone" class="block text-sm font-medium text-slate-700">Phone Number *</label>
              <input id="reg-phone" name="phoneNumber" type="tel" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-joined" class="block text-sm font-medium text-slate-700">Joined Date *</label>
              <input id="reg-joined" name="joinedOn" type="date" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-end" class="block text-sm font-medium text-slate-700">Passing-Out Date *</label>
              <input id="reg-end" name="serviceEndDate" type="date" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-batch" class="block text-sm font-medium text-slate-700">Batch *</label>
              <select id="reg-batch" name="batch" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                ${batchOptionsHtml()}
              </select>
              <p class="mt-1 text-[11px] text-slate-500">Must match the batch letter in the State Code — the stream number is not in the code.</p>
            </div>
          </div>
          <div class="flex justify-end">
            <button id="reg-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Register Member</button>
          </div>
        </form>
      `
          : ''
      }

      <div role="tablist" aria-label="Member views" class="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button type="button" role="tab" aria-selected="true" aria-controls="all-members-panel" data-member-tab="all" class="member-tab-btn rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 transition-colors">All</button>
        <button type="button" role="tab" aria-selected="false" aria-controls="clearance-panel" data-member-tab="clearance" class="member-tab-btn rounded-lg bg-white border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors">Passing-Out</button>
        <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Quick member filters">
          <button type="button" data-quick-filter="cleared" aria-pressed="false" class="quick-filter-btn rounded-lg bg-white border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors">Cleared</button>
          <button type="button" data-quick-filter="not_cleared" aria-pressed="false" class="quick-filter-btn rounded-lg bg-white border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors">Not Cleared</button>
        </div>
      </div>

      <div id="all-members-panel" role="tabpanel" class="space-y-4">
        <search>
          <form id="member-filter-form" class="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div class="min-w-[200px] flex-1">
              <label for="member-search" class="block text-xs font-medium text-slate-600">Search State Code or Name</label>
              <input id="member-search" type="search" placeholder="Search..." class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="member-status" class="block text-xs font-medium text-slate-600">Status</label>
              <select id="member-status" class="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="">All</option>
                <option value="active">Active</option>
                <option value="completed">Passed Out</option>
                <option value="cleared">Cleared</option>
                <option value="not_cleared">Not Cleared</option>
                <option value="inactive">Inactive</option>
                <option value="relocated">Relocated</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </div>
            <div>
              <label for="member-batch" class="block text-xs font-medium text-slate-600">Batch</label>
              <select id="member-batch" class="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                ${batchOptionsHtml({ placeholder: 'All batches' })}
                <option value="unassigned">Unassigned</option>
              </select>
            </div>
            <button id="member-search-btn" type="submit" class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 shadow-xs transition-colors">
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path stroke-linecap="round" stroke-linejoin="round" d="m21 21-4.3-4.3" />
              </svg>
              Search
            </button>
          </form>
        </search>

        <div id="member-statement-result"></div>

        <div id="members-table-container"></div>
      </div>

      <div id="clearance-panel" role="tabpanel" class="hidden space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div>
            <h3 class="text-sm font-semibold text-slate-900">Passing-Out &amp; Treasurer Clearance</h3>
            <p class="text-xs text-slate-500">Members passing out within 60 days or already passed out. Open a member's profile to clear them (Treasurer only, once outstanding dues are settled).</p>
          </div>
          <select id="clearance-filter-select" class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="all">All Passing-Out &amp; Cleared</option>
            <option value="upcoming">About to Pass Out (60 days)</option>
            <option value="passed_out">Passed Out</option>
            <option value="not_cleared">Not Cleared</option>
            <option value="cleared">Cleared</option>
          </select>
        </div>
        <div id="clearance-table-container"></div>
      </div>
    </div>
  `;

  const allPanel = container.querySelector('#all-members-panel');
  const clearancePanel = container.querySelector('#clearance-panel');
  const tableContainer = container.querySelector('#members-table-container');
  const clearanceContainer = container.querySelector('#clearance-table-container');
  const stmtResult = container.querySelector('#member-statement-result');
  const memberSearchInput = container.querySelector('#member-search');

  const isMobileDevice = () =>
    window.matchMedia('(max-width: 767px)').matches ||
    window.matchMedia('(pointer: coarse)').matches;

  async function checkMemberOwing(code, membershipId = null, clearedAt = null) {
    const trimmed = String(code || '').trim();
    if (!trimmed) {
      stmtResult.innerHTML = '';
      return;
    }
    stmtResult.innerHTML = renderLoading('Checking member balance...');
    try {
      const res = await api.getMemberFinancialSummary(group.groupId, trimmed);
      const { member, obligations } = res.data;
      const unpaid = (obligations || []).filter((o) => Number(o.outstandingBalance) > 0);
      const totalOutstanding = unpaid.reduce(
        (sum, o) => sum + Number(o.outstandingBalance || 0),
        0
      );

      const isOwing = totalOutstanding > 0;
      stmtResult.innerHTML = `
        <div class="relative overflow-hidden rounded-2xl border ${isOwing ? 'border-rose-200 bg-rose-50/60' : 'border-emerald-200 bg-emerald-50/60'} bg-white shadow-xs">
          <div class="p-4 sm:p-5">
            <div class="flex items-start justify-between gap-3">
              <p class="text-[11px] font-bold uppercase tracking-[0.14em] ${isOwing ? 'text-rose-600' : 'text-emerald-600'}">Search Result</p>
              <button id="close-statement-result-btn" type="button" aria-label="Close search result" class="-mt-1 -mr-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/80 hover:text-slate-700">
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            </div>

            <div class="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div class="min-w-0">
                <h3 class="truncate text-lg font-bold leading-snug text-slate-900">${escapeHtml(member.fullName || member.stateCode)}</h3>
                <div class="mt-1.5 flex flex-wrap items-center gap-2">
                  <span class="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">${escapeHtml(member.stateCode)}</span>
                  ${statusBadge(member.membershipStatus)}
                  ${
                    member.clearedAt || clearedAt
                      ? `<span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">Cleared (${escapeHtml(formatDate(member.clearedAt || clearedAt))})</span>`
                      : ''
                  }
                </div>
              </div>
              <div class="text-left sm:text-right">
                <p class="text-[11px] font-bold uppercase tracking-[0.14em] ${isOwing ? 'text-rose-600' : 'text-emerald-600'}">
                  ${isOwing ? 'Total Outstanding' : 'Not Owing'}
                </p>
                <p class="mt-0.5 text-2xl font-extrabold tabular-nums leading-none ${isOwing ? 'text-rose-700' : 'text-emerald-700'} sm:text-3xl">
                  ${escapeHtml(formatNaira(totalOutstanding))}
                </p>
              </div>
            </div>

            <div class="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-dashed ${isOwing ? 'border-rose-200' : 'border-emerald-200'} pt-3">
              <p class="flex items-center gap-1.5 text-xs font-medium ${isOwing ? 'text-rose-800' : 'text-emerald-800'}">
                <span class="h-1.5 w-1.5 rounded-full ${isOwing ? 'bg-rose-500' : 'bg-emerald-500'}" aria-hidden="true"></span>
                ${
                  isOwing
                    ? `Owing ${unpaid.length} unpaid due${unpaid.length === 1 ? '' : 's'}.`
                    : 'All dues are settled — no outstanding balance.'
                }
              </p>
              ${
                membershipId
                  ? `<a href="#/members/${escapeHtml(membershipId)}" class="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 transition hover:text-teal-900">View profile <span aria-hidden="true">→</span></a>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
      stmtResult.querySelector('#close-statement-result-btn')?.addEventListener('click', () => {
        stmtResult.innerHTML = '';
      });
    } catch (error) {
      stmtResult.innerHTML = renderError(error.message);
    }
  }

  if (canEdit) {
    const regForm = container.querySelector('#register-member-form');
    attachAutoCapitalize(regForm.querySelector('#reg-state-code'), 'upper');
    regForm.querySelector('#reg-state-code').addEventListener('input', (e) => {
      syncBatchSelect(regForm.querySelector('#reg-batch'), e.target.value);
    });
    attachAutoCapitalize(regForm.querySelector('#reg-callup'), 'upper');
    attachAutoCapitalize(regForm.querySelector('#reg-fullname'), 'words');
    container.querySelector('#toggle-register-btn').addEventListener('click', () => {
      regForm.classList.toggle('hidden');
    });
    container.querySelector('#cancel-register-btn').addEventListener('click', () => {
      regForm.classList.add('hidden');
    });
    regForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = container.querySelector('#reg-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Registering...';
      const fd = new FormData(regForm);
      try {
        await api.registerMember(group.groupId, {
          stateCode: normalizeCallUpNumber(String(fd.get('stateCode') || '')),
          callUpNumber: normalizeCallUpNumber(String(fd.get('callUpNumber') || '')),
          fullName: normalizeFullName(String(fd.get('fullName') || '')),
          phoneNumber: fd.get('phoneNumber'),
          joinedOn: fd.get('joinedOn'),
          serviceEndDate: fd.get('serviceEndDate'),
          batch: fd.get('batch'),
        });
        showToast('Member registered successfully.');
        regForm.reset();
        regForm.classList.add('hidden');
        await loadMembers();
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Register Member';
      }
    });
  }

  const statusSelect = container.querySelector('#member-status');

  // The Cleared / Not Cleared quick-filter chips and the Status dropdown
  // share the same server-side filters (memberships.cleared_at IS / IS NOT
  // NULL), so keep them in sync whichever one the user touches.
  function syncQuickFilters() {
    container.querySelectorAll('.quick-filter-btn').forEach((btn) => {
      const active = state.status === btn.dataset.quickFilter;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('bg-teal-700', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('shadow-xs', active);
      btn.classList.toggle('hover:bg-teal-800', active);
      btn.classList.toggle('bg-white', !active);
      btn.classList.toggle('border', !active);
      btn.classList.toggle('border-slate-300', !active);
      btn.classList.toggle('text-slate-700', !active);
      btn.classList.toggle('hover:bg-slate-50', !active);
    });
  }

  container.querySelectorAll('.quick-filter-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      // Clicking the active chip again toggles back to All.
      const target = btn.dataset.quickFilter;
      state.status = state.status !== target ? target : '';
      state.page = 1;
      statusSelect.value = state.status;
      // Single-select: these filters live on the All panel, so switch to it.
      if (state.status) {
        state.tab = 'all';
      }
      syncQuickFilters();
      syncMemberTabs();
      await loadMembers();
    });
  });
  syncQuickFilters();

  const applyMemberFilters = async () => {
    state.search = container.querySelector('#member-search').value.trim();
    state.batch = container.querySelector('#member-batch')?.value || '';
    state.status = statusSelect.value;
    state.page = 1;
    syncQuickFilters();
    syncMemberTabs();
    await loadMembers();
  };

  container.querySelector('#member-filter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearTimeout(memberSearchTimer);
    await applyMemberFilters();
  });

  container.querySelector('#member-status').addEventListener('change', applyMemberFilters);
  container.querySelector('#member-batch')?.addEventListener('change', applyMemberFilters);

  let memberSearchTimer = null;
  memberSearchInput.addEventListener('input', () => {
    clearTimeout(memberSearchTimer);
    if (isMobileDevice()) return;
    memberSearchTimer = setTimeout(applyMemberFilters, 300);
  });

  async function loadMembers() {
    tableContainer.innerHTML = renderLoading('Loading members...');
    try {
      const res = await api.getMembers(group.groupId, state);
      const { members, pagination } = res.data;

      const searchTerm = state.search.trim();
      const matchedMember = searchTerm
        ? members.find((m) => m.members.state_code.toUpperCase() === searchTerm.toUpperCase()) ||
          (members.length === 1 ? members[0] : null)
        : null;

      if (matchedMember) {
        checkMemberOwing(matchedMember.members.state_code, matchedMember.id, matchedMember.cleared_at);
      } else {
        stmtResult.innerHTML = '';
      }

      if (!members.length) {
        tableContainer.innerHTML = renderEmpty('No members found matching your filter.');
        return;
      }

      tableContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="CDS group members" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[44%] px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Status</th>
                  <th scope="col" class="max-md:w-[18%] px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${members
                  .map(
                    (m) => `
                  <tr>
                    <td class="px-4 py-3 whitespace-nowrap">
                      <span class="font-semibold text-slate-900">${escapeHtml(m.members.state_code)}</span><br>
                      <span class="text-xs text-slate-500">${escapeHtml(m.members.full_name || '—')}</span>${
                        m.members.batch
                          ? `<br><span class="text-xs font-normal text-slate-400">Batch ${escapeHtml(m.members.batch)}</span>`
                          : ''
                      }${
                        m.cleared_at
                          ? '<br><span class="mt-1 inline-block"><span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Cleared</span></span>'
                          : ''
                      }
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap">${statusBadge(m.status)}</td>
                    <td class="px-4 py-3 whitespace-nowrap"><a href="#/members/${escapeHtml(m.id)}" aria-label="View ${escapeHtml(m.members.state_code)} details" class="inline-block rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">View</a></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <div class="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>Page ${pagination.currentPage} of ${pagination.totalPages || 1} (${pagination.totalMembers} total)</span>
            <div class="flex gap-2">
              <button id="members-prev-btn" type="button" ${!pagination.hasPreviousPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</button>
              <button id="members-next-btn" type="button" ${!pagination.hasNextPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>
      `;

      const prevBtn = tableContainer.querySelector('#members-prev-btn');
      const nextBtn = tableContainer.querySelector('#members-next-btn');
      if (prevBtn && pagination.hasPreviousPage) {
        prevBtn.addEventListener('click', () => {
          state.page--;
          loadMembers();
        });
      }
      if (nextBtn && pagination.hasNextPage) {
        nextBtn.addEventListener('click', () => {
          state.page++;
          loadMembers();
        });
      }
    } catch (error) {
      tableContainer.innerHTML = renderError(error.message);
    }
  }

  async function loadClearance() {
    clearanceContainer.innerHTML = renderLoading('Loading passing-out & clearance list...');
    try {
      const res = await api.getClearanceMembers(group.groupId, state.clearanceFilter);
      const { members, summary } = res.data;

      const summaryHtml = `
        <div class="grid gap-3 sm:grid-cols-4 text-xs">
          <div class="rounded-lg border border-slate-200 bg-white p-3"><span class="text-slate-500">About to Pass Out:</span> <strong class="text-slate-900">${summary.upcoming}</strong></div>
          <div class="rounded-lg border border-slate-200 bg-white p-3"><span class="text-slate-500">Passed Out:</span> <strong class="text-slate-900">${summary.passedOut}</strong></div>
          <div class="rounded-lg border border-emerald-200 bg-emerald-50 p-3"><span class="text-emerald-700">Cleared:</span> <strong class="text-emerald-800">${summary.cleared}</strong></div>
          <div class="rounded-lg border border-amber-200 bg-amber-50 p-3"><span class="text-amber-700">Not Cleared:</span> <strong class="text-amber-800">${summary.notCleared}</strong></div>
        </div>
      `;

      if (!members.length) {
        clearanceContainer.innerHTML = `
          <div class="space-y-4">
            ${summaryHtml}
            ${renderEmpty('No members match this passing-out or clearance filter.')}
          </div>
        `;
        return;
      }

      clearanceContainer.innerHTML = `
        <div class="space-y-4">
          ${summaryHtml}
          <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div tabindex="0" role="region" aria-label="Passing-out and clearance list" class="table-wrapper">
              <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" class="max-md:w-[42%] px-4 py-3">Member</th>
                    <th scope="col" class="px-4 py-3">Passing-Out Date</th>
                    <th scope="col" class="max-md:w-[18%] px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  ${members
                    .map(
                      (m) => `
                    <tr>
                      <td class="px-4 py-3 whitespace-nowrap">
                        <span class="font-semibold text-slate-900">${escapeHtml(m.stateCode)}</span><br>
                        <span class="text-xs text-slate-500">${escapeHtml(m.fullName || '—')}</span><br>
                        <span class="mt-1 inline-block">${
                          m.isCleared
                            ? `<span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Cleared (${escapeHtml(formatDate(m.clearedAt))})</span>`
                            : '<span class="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">Not Cleared</span>'
                        }</span>
                      </td>
                      <td class="px-4 py-3 whitespace-nowrap">
                        <span class="text-slate-600">${escapeHtml(formatDate(m.serviceEndDate))}</span><br>
                        <span class="mt-1 inline-block">${
                          m.passingOutStage === 'passed_out'
                            ? '<span class="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">Passed Out</span>'
                            : '<span class="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">Upcoming</span>'
                        }</span>
                      </td>
                      <td class="px-4 py-3 whitespace-nowrap"><a href="#/members/${escapeHtml(m.id)}" aria-label="View ${escapeHtml(m.stateCode)} details" class="inline-block rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">View</a></td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

    } catch (error) {
      clearanceContainer.innerHTML = renderError(error.message);
    }
  }

  function syncMemberTabs() {
    container.querySelectorAll('.member-tab-btn').forEach((b) => {
      const panelActive = b.dataset.memberTab === state.tab;
      // Single-select row: when the Cleared filter is active it takes the
      // highlight, so All/Passing-Out/Cleared never look active together.
      // aria-selected still reflects which panel is actually shown.
      const active =
        panelActive &&
        !(b.dataset.memberTab === 'all' && ['cleared', 'not_cleared'].includes(state.status));
      b.setAttribute('aria-selected', panelActive ? 'true' : 'false');
      b.classList.toggle('bg-teal-700', active);
      b.classList.toggle('text-white', active);
      b.classList.toggle('shadow-xs', active);
      b.classList.toggle('hover:bg-teal-800', active);
      b.classList.toggle('bg-white', !active);
      b.classList.toggle('border', !active);
      b.classList.toggle('border-slate-300', !active);
      b.classList.toggle('text-slate-700', !active);
      b.classList.toggle('hover:bg-slate-50', !active);
    });
    allPanel.classList.toggle('hidden', state.tab !== 'all');
    clearancePanel.classList.toggle('hidden', state.tab !== 'clearance');
  }

  container.querySelectorAll('.member-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.memberTab;
      // Single-select: picking All or Passing-Out turns the Cleared/Not Cleared filter off.
      if (['cleared', 'not_cleared'].includes(state.status)) {
        state.status = '';
        state.page = 1;
        statusSelect.value = '';
        syncQuickFilters();
        loadMembers();
      }
      syncMemberTabs();
      if (state.tab === 'clearance') {
        loadClearance();
      }
    });
  });

  syncMemberTabs();

  container.querySelector('#clearance-filter-select').addEventListener('change', (e) => {
    state.clearanceFilter = e.target.value;
    loadClearance();
  });

  await loadMembers();
}
