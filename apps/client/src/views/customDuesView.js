import { api } from '../api/client.js';
import { escapeHtml, formatDate, formatNaira, formatNetDue, statusBadge } from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderCustomDuesView(container, group) {
  const canCreate = ['admin', 'president', 'vice_president'].includes(group.role);

  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Custom Dues</h2>
          <p class="text-sm text-slate-600">Create special project or excursion dues and track collection progress.</p>
        </div>
        ${
          canCreate
            ? `<button id="toggle-custom-due-btn" type="button" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">+ Create Custom Due</button>`
            : ''
        }
      </div>

      ${
        canCreate
          ? `
        <form id="create-custom-due-form" class="hidden rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-base font-semibold text-slate-900">Create Custom Due</h3>
            <button id="cancel-custom-due-btn" type="button" class="text-sm text-slate-500 hover:text-slate-700">Close</button>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label for="cd-name" class="block text-sm font-medium text-slate-700">Due Name *</label>
              <input id="cd-name" name="name" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="cd-amount" class="block text-sm font-medium text-slate-700">Amount per Member (₦) *</label>
              <input id="cd-amount" name="amount" type="number" step="0.01" min="1" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="cd-due-date" class="block text-sm font-medium text-slate-700">Due Date (optional)</label>
              <input id="cd-due-date" name="dueDate" type="date" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="cd-desc" class="block text-sm font-medium text-slate-700">Description</label>
              <input id="cd-desc" name="description" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>

          <fieldset class="rounded-lg border border-slate-200 p-4">
            <legend class="px-1 text-xs font-semibold uppercase text-slate-600">Member Assignment</legend>
            <div class="flex flex-wrap gap-4 text-sm">
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input type="radio" name="assignMode" value="all" checked class="accent-teal-700" />
                <span>All active members</span>
              </label>
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input type="radio" name="assignMode" value="selected" class="accent-teal-700" />
                <span>Select specific active members</span>
              </label>
            </div>
            <div id="cd-members-list" class="mt-3 hidden max-h-48 overflow-y-auto grid gap-2 sm:grid-cols-2 lg:grid-cols-3 border-t border-slate-100 pt-3"></div>
          </fieldset>

          <div class="flex justify-end">
            <button id="cd-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Create Custom Due</button>
          </div>
        </form>
      `
          : ''
      }

      <div id="custom-dues-list"></div>
      <div id="custom-due-details"></div>
    </div>
  `;

  const listContainer = container.querySelector('#custom-dues-list');
  const detailsContainer = container.querySelector('#custom-due-details');

  if (canCreate) {
    const form = container.querySelector('#create-custom-due-form');
    const membersBox = container.querySelector('#cd-members-list');
    let activeMembersLoaded = false;

    container.querySelector('#toggle-custom-due-btn').addEventListener('click', () => {
      form.classList.toggle('hidden');
    });
    container.querySelector('#cancel-custom-due-btn').addEventListener('click', () => {
      form.classList.add('hidden');
    });

    form.querySelectorAll('input[name="assignMode"]').forEach((radio) => {
      radio.addEventListener('change', async (e) => {
        if (e.target.value === 'selected') {
          membersBox.classList.remove('hidden');
          if (!activeMembersLoaded) {
            membersBox.innerHTML =
              '<span class="text-xs text-slate-500">Loading active members...</span>';
            try {
              const res = await api.getMembers(group.groupId, { status: 'active', limit: 100 });
              const list = res.data.members || [];
              membersBox.innerHTML = list.length
                ? list
                    .map(
                      (m) => `
                  <label class="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input type="checkbox" name="membershipIds" value="${escapeHtml(m.id)}" class="accent-teal-700" />
                    <span>${escapeHtml(m.members.state_code)} — ${escapeHtml(m.members.full_name)}</span>
                  </label>
                `
                    )
                    .join('')
                : '<span class="text-xs text-slate-500">No active members found.</span>';
              activeMembersLoaded = true;
            } catch (err) {
              membersBox.innerHTML = `<span class="text-xs text-rose-700">${escapeHtml(err.message)}</span>`;
            }
          }
        } else {
          membersBox.classList.add('hidden');
        }
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const assignMode = fd.get('assignMode');
      const membershipIds =
        assignMode === 'selected'
          ? [...form.querySelectorAll('input[name="membershipIds"]:checked')].map((el) => el.value)
          : undefined;

      if (assignMode === 'selected' && (!membershipIds || membershipIds.length === 0)) {
        showToast('Select at least one active member.', 'error');
        return;
      }

      const btn = container.querySelector('#cd-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Creating...';
      try {
        await api.createCustomDue(group.groupId, {
          name: fd.get('name'),
          amount: Number(fd.get('amount')),
          dueDate: fd.get('dueDate') || undefined,
          description: fd.get('description') || undefined,
          membershipIds,
        });
        showToast('Custom due created successfully.');
        form.reset();
        membersBox.classList.add('hidden');
        form.classList.add('hidden');
        await loadDues();
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Create Custom Due';
      }
    });
  }

  async function loadDueDetails(dueId) {
    detailsContainer.innerHTML = renderLoading('Loading custom due obligations...');
    try {
      const res = await api.getCustomDueDetails(group.groupId, dueId);
      const { due, totals, obligations } = res.data;

      detailsContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h3 class="text-lg font-bold text-slate-900">${escapeHtml(due.name)}</h3>
              ${due.description ? `<p class="mt-1 text-sm text-slate-600">${escapeHtml(due.description)}</p>` : ''}
              <p class="mt-1 text-xs text-slate-500">Assigned: ${totals.assignedMembers} &middot; Due: ${escapeHtml(formatNaira(totals.totalAmountDue))} &middot; Paid: ${escapeHtml(formatNaira(totals.totalAmountPaid))} &middot; Outstanding: ${escapeHtml(formatNaira(totals.totalOutstanding))}</p>
            </div>
            <button id="close-cd-detail-btn" type="button" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Close</button>
          </div>
          <div tabindex="0" role="region" aria-label="Custom due member obligations" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[42%] px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Amount Due</th>
                  <th scope="col" class="px-4 py-3">Outstanding</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${obligations
                  .map(
                    (o) => `
                  <tr>
                    <td class="px-4 py-3 whitespace-nowrap">
                      <span class="font-semibold text-slate-900">${escapeHtml(o.stateCode)}</span><br>
                      <span class="text-xs text-slate-500">${escapeHtml(o.fullName || '—')}</span><br>
                      <span class="mt-1 inline-block">${statusBadge(o.status)}</span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap">
                      ${escapeHtml(formatNetDue(o.amountDue, o.amountWaived))}<br>
                      <span class="text-xs font-normal text-emerald-600">${escapeHtml(formatNaira(o.amountPaid))} paid</span>
                    </td>
                    <td class="px-4 py-3 font-semibold whitespace-nowrap ${Number(o.outstandingBalance) > 0 ? 'text-rose-700' : 'text-slate-900'}">${escapeHtml(formatNaira(o.outstandingBalance))}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      detailsContainer.querySelector('#close-cd-detail-btn').addEventListener('click', () => {
        detailsContainer.innerHTML = '';
      });
      detailsContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      detailsContainer.innerHTML = renderError(error.message);
    }
  }

  async function loadDues() {
    listContainer.innerHTML = renderLoading('Loading custom dues...');
    try {
      const res = await api.getCustomDues(group.groupId);
      const dues = res.data || [];

      if (!dues.length) {
        listContainer.innerHTML = renderEmpty('No custom dues created yet.');
        return;
      }

      listContainer.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Custom dues summary" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="max-md:w-[42%] px-4 py-3">Due</th>
                  <th scope="col" class="px-4 py-3">Collected</th>
                  <th scope="col" class="max-md:w-[18%] px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${dues
                  .map(
                    (d) => `
                  <tr>
                    <td class="px-4 py-3 whitespace-nowrap">
                      <span class="font-semibold text-slate-900">${escapeHtml(d.dueName)}</span><br>
                      <span class="text-xs font-normal text-slate-400">${escapeHtml(formatNaira(d.configuredAmount))} · ${d.assignedMembers} member(s) · Due ${escapeHtml(formatDate(d.dueDate))}</span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap">
                      <span class="font-semibold text-emerald-700">${escapeHtml(formatNaira(d.totalAmountPaid))}</span><br>
                      <span class="text-xs font-normal text-slate-400">of ${escapeHtml(formatNaira(d.totalAmountDue))} · </span><span class="text-xs font-medium ${Number(d.totalOutstanding) > 0 ? 'text-rose-600' : 'text-slate-400'}">${escapeHtml(formatNaira(d.totalOutstanding))} outstanding</span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap"><button type="button" data-view-due-id="${escapeHtml(d.dueId)}" aria-label="View members for ${escapeHtml(d.dueName)}" class="view-due-btn rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">View</button></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      listContainer.querySelectorAll('.view-due-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          loadDueDetails(btn.dataset.viewDueId);
        });
      });
    } catch (error) {
      listContainer.innerHTML = renderError(error.message);
    }
  }

  await loadDues();
}
