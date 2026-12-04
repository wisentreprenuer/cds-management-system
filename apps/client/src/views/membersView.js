import { api } from '../api/client.js';
import { escapeHtml, formatDate, formatNaira, statusBadge } from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderMembersView(container, group) {
  const canEdit = ['owner', 'admin'].includes(group.role);
  const state = {
    page: 1,
    limit: 20,
    status: '',
    search: '',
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
            ? `<button id="toggle-register-btn" type="button" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">+ Register Member</button>`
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
              <label for="reg-state-code" class="block text-sm font-medium text-slate-700">State Code *</label>
              <input id="reg-state-code" name="stateCode" required autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-callup" class="block text-sm font-medium text-slate-700">Call-up Number *</label>
              <input id="reg-callup" name="callUpNumber" required autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="reg-regno" class="block text-sm font-medium text-slate-700">NYSC Registration No.</label>
              <input id="reg-regno" name="registrationNumber" autocorrect="off" autocapitalize="characters" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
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
          </div>
          <div class="flex justify-end">
            <button id="reg-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Register Member</button>
          </div>
        </form>
      `
          : ''
      }

      <search>
        <form id="member-filter-form" class="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div class="min-w-[200px] flex-1">
            <label for="member-search" class="block text-xs font-medium text-slate-600">Search State Code or Name</label>
            <input id="member-search" type="search" placeholder="Search..." class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="member-status" class="block text-xs font-medium text-slate-600">Status</label>
            <select id="member-status" class="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="relocated">Relocated</option>
              <option value="completed">Completed</option>
              <option value="inactive">Inactive</option>
              <option value="withdrawn">Withdrawn</option>
            </select>
          </div>
          <button type="submit" class="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900">Filter</button>
        </form>
      </search>

      <div id="members-table-container"></div>
      <div id="member-detail-panel"></div>
    </div>
  `;

  const tableContainer = container.querySelector('#members-table-container');
  const detailPanel = container.querySelector('#member-detail-panel');

  if (canEdit) {
    const regForm = container.querySelector('#register-member-form');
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
          stateCode: fd.get('stateCode'),
          callUpNumber: fd.get('callUpNumber'),
          registrationNumber: fd.get('registrationNumber') || undefined,
          fullName: fd.get('fullName'),
          phoneNumber: fd.get('phoneNumber'),
          joinedOn: fd.get('joinedOn'),
          serviceEndDate: fd.get('serviceEndDate'),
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

  container.querySelector('#member-filter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.search = container.querySelector('#member-search').value.trim();
    state.status = container.querySelector('#member-status').value;
    state.page = 1;
    await loadMembers();
  });

  async function openMemberDetail(membershipId, stateCode) {
    detailPanel.innerHTML = renderLoading('Loading member details...');
    try {
      const [detailRes, finRes] = await Promise.all([
        api.getMemberDetails(group.groupId, membershipId),
        api.getMemberFinancialSummary(group.groupId, stateCode),
      ]);
      const d = detailRes.data;
      const fin = finRes.data;

      detailPanel.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
          <div class="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h3 class="text-lg font-bold text-slate-900">${escapeHtml(d.members.full_name)} (${escapeHtml(d.members.state_code)})</h3>
              <p class="mt-1 text-xs text-slate-600">Call-up: ${escapeHtml(d.members.call_up_number || '—')} &middot; Phone: ${escapeHtml(d.members.phone_number || '—')}</p>
              <p class="mt-1 text-xs text-slate-600">Joined: ${escapeHtml(formatDate(d.joined_on))} &middot; Passing Out: ${escapeHtml(formatDate(d.service_end_date))} ${d.left_on ? `&middot; Left: ${escapeHtml(formatDate(d.left_on))}` : ''}</p>
            </div>
            <div class="flex items-center gap-2">
              ${statusBadge(d.status)}
              <button id="close-detail-btn" type="button" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Close</button>
            </div>
          </div>

          ${
            canEdit
              ? `
            <div class="grid gap-6 md:grid-cols-2">
              <form id="edit-member-form" class="space-y-3 rounded-lg border border-slate-200 p-4">
                <h4 class="text-sm font-semibold text-slate-900">Edit Member Details</h4>
                <div>
                  <label for="edit-fullname" class="block text-xs font-medium text-slate-600">Full Name</label>
                  <input id="edit-fullname" name="fullName" value="${escapeHtml(d.members.full_name)}" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label for="edit-phone" class="block text-xs font-medium text-slate-600">Phone Number</label>
                  <input id="edit-phone" name="phoneNumber" value="${escapeHtml(d.members.phone_number || '')}" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label for="edit-end" class="block text-xs font-medium text-slate-600">Passing-Out Date</label>
                  <input id="edit-end" name="serviceEndDate" type="date" value="${escapeHtml(formatDate(d.service_end_date) === '—' ? '' : formatDate(d.service_end_date))}" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <button type="submit" class="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900">Save Changes</button>
              </form>

              ${
                d.status === 'active'
                  ? `
                <form id="relocate-member-form" class="space-y-3 rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                  <h4 class="text-sm font-semibold text-amber-900">Mark Member as Relocated</h4>
                  <p class="text-xs text-amber-800">Marks membership as relocated, waives remaining balance for the departure month, stops future monthly dues, and revokes admin roles.</p>
                  <div>
                    <label for="relocate-date" class="block text-xs font-medium text-amber-900">Departure Date *</label>
                    <input id="relocate-date" name="relocationDate" type="date" required class="mt-1 block w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" />
                  </div>
                  <button type="submit" class="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800">Confirm Relocation</button>
                </form>
              `
                  : ''
              }
            </div>
          `
              : ''
          }

          <div>
            <h4 class="mb-2 text-sm font-semibold text-slate-900">Obligations (${fin.obligations.length})</h4>
            <div tabindex="0" role="region" aria-label="Member obligations" class="table-wrapper">
              <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" class="px-3 py-2">Due</th>
                    <th scope="col" class="px-3 py-2">Period</th>
                    <th scope="col" class="px-3 py-2">Due</th>
                    <th scope="col" class="px-3 py-2">Paid</th>
                    <th scope="col" class="px-3 py-2">Waived</th>
                    <th scope="col" class="px-3 py-2">Outstanding</th>
                    <th scope="col" class="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${fin.obligations
                    .map(
                      (o) => `
                    <tr>
                      <td class="px-3 py-2 font-medium text-slate-900">${escapeHtml(o.dueName)}</td>
                      <td class="px-3 py-2 text-slate-600">${escapeHtml(o.billingPeriod || formatDate(o.dueDate))}</td>
                      <td class="px-3 py-2">${escapeHtml(formatNaira(o.amountDue))}</td>
                      <td class="px-3 py-2 text-emerald-700">${escapeHtml(formatNaira(o.amountPaid))}</td>
                      <td class="px-3 py-2 text-sky-700">${escapeHtml(formatNaira(o.amountWaived))}</td>
                      <td class="px-3 py-2 font-semibold">${escapeHtml(formatNaira(o.outstandingBalance))}</td>
                      <td class="px-3 py-2">${statusBadge(o.status)}</td>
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

      detailPanel.querySelector('#close-detail-btn').addEventListener('click', () => {
        detailPanel.innerHTML = '';
      });

      const editForm = detailPanel.querySelector('#edit-member-form');
      if (editForm) {
        editForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(editForm);
          try {
            await api.updateMember(group.groupId, membershipId, {
              fullName: fd.get('fullName'),
              phoneNumber: fd.get('phoneNumber'),
              serviceEndDate: fd.get('serviceEndDate') || null,
            });
            showToast('Member updated.');
            await loadMembers();
            await openMemberDetail(membershipId, stateCode);
          } catch (error) {
            showToast(error.message, 'error');
          }
        });
      }

      const relForm = detailPanel.querySelector('#relocate-member-form');
      if (relForm) {
        relForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const date = new FormData(relForm).get('relocationDate');
          try {
            await api.relocateMember(group.groupId, membershipId, date);
            showToast('Member marked as relocated.');
            await loadMembers();
            await openMemberDetail(membershipId, stateCode);
          } catch (error) {
            showToast(error.message, 'error');
          }
        });
      }
    } catch (error) {
      detailPanel.innerHTML = renderError(error.message);
    }
  }

  async function loadMembers() {
    tableContainer.innerHTML = renderLoading('Loading members...');
    try {
      const res = await api.getMembers(group.groupId, state);
      const { members, pagination } = res.data;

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
                  <th scope="col" class="px-4 py-3">State Code</th>
                  <th scope="col" class="px-4 py-3">Full Name</th>
                  <th scope="col" class="px-4 py-3">Phone</th>
                  <th scope="col" class="px-4 py-3">Joined</th>
                  <th scope="col" class="px-4 py-3">Passing Out</th>
                  <th scope="col" class="px-4 py-3">Status</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${members
                  .map(
                    (m) => `
                  <tr>
                    <td class="px-4 py-3 font-semibold text-slate-900">${escapeHtml(m.members.state_code)}</td>
                    <td class="px-4 py-3 text-slate-900">${escapeHtml(m.members.full_name)}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(m.members.phone_number || '—')}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(formatDate(m.joined_on))}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(formatDate(m.service_end_date))}</td>
                    <td class="px-4 py-3">${statusBadge(m.status)}</td>
                    <td class="px-4 py-3">
                      <button type="button" data-membership-id="${escapeHtml(m.id)}" data-state-code="${escapeHtml(m.members.state_code)}" class="view-member-btn text-xs font-semibold text-teal-700 hover:text-teal-800">
                        View / Manage
                      </button>
                    </td>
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

      tableContainer.querySelectorAll('.view-member-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          openMemberDetail(btn.dataset.membershipId, btn.dataset.stateCode);
        });
      });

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

  await loadMembers();
}
