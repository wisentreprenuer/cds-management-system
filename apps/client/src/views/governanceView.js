import { api } from '../api/client.js';
import { escapeHtml, formatDate, statusBadge } from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderGovernanceView(container, group) {
  const canManage = ['owner', 'admin', 'president', 'vice_president'].includes(group.role);
  const canViewAudit = [
    'owner',
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'viewer',
  ].includes(group.role);

  container.innerHTML = `
    <div class="space-y-8">
      <div>
        <h2 class="text-xl font-bold text-slate-900">Leadership & Administration</h2>
        <p class="text-sm text-slate-600">Manage data-driven executive positions, administrative succession, and audit trails.</p>
      </div>

      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <h3 class="text-lg font-semibold text-slate-900">Leadership Assignments</h3>
        </div>
        ${
          canManage
            ? `
          <form id="assign-leadership-form" class="rounded-xl border border-slate-200 bg-white p-5 shadow-xs grid gap-4 sm:grid-cols-2 lg:grid-cols-5 items-end">
            <div>
              <label for="lead-member" class="block text-xs font-medium text-slate-600">Active Member *</label>
              <select id="lead-member" name="membershipId" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="">Loading members...</option>
              </select>
            </div>
            <div>
              <label for="lead-position" class="block text-xs font-medium text-slate-600">Position *</label>
              <input id="lead-position" name="position" list="leadership-positions-list" required placeholder="e.g. President" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <datalist id="leadership-positions-list"></datalist>
            </div>
            <div>
              <label for="lead-start" class="block text-xs font-medium text-slate-600">Start Date *</label>
              <input id="lead-start" name="startsOn" type="date" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <label class="inline-flex items-center gap-2 text-xs text-slate-700 pb-2.5 cursor-pointer">
              <input type="checkbox" name="monthlyDuesExempt" checked class="accent-teal-700" />
              <span>Exempt from monthly dues</span>
            </label>
            <button type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Assign Position</button>
          </form>
        `
            : ''
        }
        <div id="leadership-list-box">${renderLoading('Loading leadership assignments...')}</div>
      </section>

      <section class="space-y-4">
        <h3 class="text-lg font-semibold text-slate-900">Administrative Roles & Succession</h3>
        ${
          canManage
            ? `
          <form id="grant-admin-form" class="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-end">
              <div>
                <label for="admin-member" class="block text-xs font-medium text-slate-600">Active Member *</label>
                <select id="admin-member" name="membershipId" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="">Loading members...</option>
                </select>
              </div>
              <div>
                <label for="admin-role" class="block text-xs font-medium text-slate-600">Role *</label>
                <select id="admin-role" name="role" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="president">president</option>
                  <option value="vice_president">vice_president</option>
                  <option value="secretary">secretary</option>
                  <option value="treasurer">treasurer</option>
                  <option value="payment_recorder">payment_recorder</option>
                  <option value="admin">admin</option>
                  <option value="viewer">viewer</option>
                  ${group.role === 'owner' ? '<option value="owner">owner</option>' : ''}
                </select>
              </div>
              <div>
                <label for="admin-email" class="block text-xs font-medium text-slate-600">Login Email (if no account yet)</label>
                <input id="admin-email" name="email" type="email" placeholder="member@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label for="admin-password" class="block text-xs font-medium text-slate-600">Temporary Password (min 8 chars)</label>
                <input id="admin-password" name="password" type="password" minlength="8" placeholder="••••••••" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-xs text-slate-500">If this member does not have a login account yet, enter their email and a temporary password so they can sign in immediately with their new role. Leave blank if they already have an account.</p>
              <button type="submit" class="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900">Grant Role</button>
            </div>
          </form>
        `
            : ''
        }
        <div id="admins-list-box">${renderLoading('Loading group administrators...')}</div>
      </section>

      ${
        canViewAudit
          ? `
        <section class="space-y-4">
          <h3 class="text-lg font-semibold text-slate-900">Audit Trail</h3>
          <div id="audit-logs-box">${renderLoading('Loading audit logs...')}</div>
        </section>
      `
          : ''
      }
    </div>
  `;

  const leadershipBox = container.querySelector('#leadership-list-box');
  const adminsBox = container.querySelector('#admins-list-box');
  const auditBox = container.querySelector('#audit-logs-box');

  async function populateActiveMemberSelects() {
    if (!canManage) return;
    try {
      const res = await api.getMembers(group.groupId, { status: 'active', limit: 100 });
      const options = (res.data.members || [])
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}">${escapeHtml(m.members.state_code)} — ${escapeHtml(m.members.full_name)}</option>`
        )
        .join('');
      const html = `<option value="">Select active member</option>${options}`;
      const leadSel = container.querySelector('#lead-member');
      const adminSel = container.querySelector('#admin-member');
      if (leadSel) leadSel.innerHTML = html;
      if (adminSel) adminSel.innerHTML = html;
    } catch {
      // Handled gracefully
    }
  }

  async function loadLeadership() {
    try {
      const res = await api.getLeadership(group.groupId);
      const { positions, assignments } = res.data;

      const datalist = container.querySelector('#leadership-positions-list');
      if (datalist) {
        const defaults = ['President', 'Vice President', 'Secretary', 'Treasurer', 'PRO'];
        const merged = [...new Set([...defaults, ...positions])];
        datalist.innerHTML = merged
          .map((p) => `<option value="${escapeHtml(p)}"></option>`)
          .join('');
      }

      if (!assignments.length) {
        leadershipBox.innerHTML = renderEmpty('No leadership assignments recorded yet.');
        return;
      }

      leadershipBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Leadership assignments" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Position</th>
                  <th scope="col" class="px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Dues Exempt</th>
                  <th scope="col" class="px-4 py-3">Start</th>
                  <th scope="col" class="px-4 py-3">End</th>
                  <th scope="col" class="px-4 py-3">Status</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${assignments
                  .map(
                    (a) => `
                  <tr>
                    <td class="px-4 py-3 font-semibold text-slate-900">${escapeHtml(a.position)}</td>
                    <td class="px-4 py-3 whitespace-nowrap"><span class="font-semibold text-slate-900">${escapeHtml(a.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(a.fullName || '—')}</span></td>
                    <td class="px-4 py-3">${a.monthlyDuesExempt ? 'Yes' : 'No'}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(formatDate(a.startsOn))}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(formatDate(a.endsOn))}</td>
                    <td class="px-4 py-3">${statusBadge(a.isActive ? 'active' : 'completed')}</td>
                    <td class="px-4 py-3">
                      ${
                        canManage && a.isActive
                          ? `<button type="button" data-lead-id="${escapeHtml(a.id)}" class="end-lead-btn text-xs font-semibold text-amber-700 hover:text-amber-800">End Tenure</button>`
                          : '<span class="text-xs text-slate-400">—</span>'
                      }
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

      leadershipBox.querySelectorAll('.end-lead-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const today = new Date().toISOString().slice(0, 10);
          try {
            await api.endLeadership(group.groupId, btn.dataset.leadId, today);
            showToast('Leadership tenure ended.');
            await loadLeadership();
            await loadAuditLogs();
          } catch (error) {
            showToast(error.message, 'error');
          }
        });
      });
    } catch (error) {
      leadershipBox.innerHTML = renderError(error.message);
    }
  }

  async function loadAdmins() {
    try {
      const res = await api.getAdmins(group.groupId);
      const admins = res.data || [];
      if (!admins.length) {
        adminsBox.innerHTML = renderEmpty('No administrators found.');
        return;
      }

      adminsBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Administrative roles" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Role</th>
                  <th scope="col" class="px-4 py-3">Granted</th>
                  <th scope="col" class="px-4 py-3">Revoked</th>
                  <th scope="col" class="px-4 py-3">Status</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${admins
                  .map(
                    (a) => `
                  <tr>
                    <td class="px-4 py-3 whitespace-nowrap"><span class="font-semibold text-slate-900">${escapeHtml(a.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(a.fullName || '—')}</span></td>
                    <td class="px-4 py-3 font-semibold text-slate-800">${escapeHtml(a.role)}</td>
                    <td class="px-4 py-3 text-xs text-slate-600">${escapeHtml(formatDate(a.grantedAt))} ${a.grantedByName ? `by ${escapeHtml(a.grantedByName)}` : ''}</td>
                    <td class="px-4 py-3 text-xs text-slate-600">${a.revokedAt ? `${escapeHtml(formatDate(a.revokedAt))} ${a.revokedByName ? `by ${escapeHtml(a.revokedByName)}` : ''}` : '—'}</td>
                    <td class="px-4 py-3">${statusBadge(a.isActive ? 'active' : 'inactive')}</td>
                    <td class="px-4 py-3">
                      ${
                        canManage && a.isActive
                          ? `<button type="button" data-admin-id="${escapeHtml(a.id)}" class="revoke-admin-btn text-xs font-semibold text-rose-700 hover:text-rose-800">Revoke</button>`
                          : '<span class="text-xs text-slate-400">—</span>'
                      }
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

      adminsBox.querySelectorAll('.revoke-admin-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api.revokeAdmin(group.groupId, btn.dataset.adminId);
            showToast('Administrative role revoked.');
            await loadAdmins();
            await loadAuditLogs();
          } catch (error) {
            showToast(error.message, 'error');
          }
        });
      });
    } catch (error) {
      adminsBox.innerHTML = renderError(error.message);
    }
  }

  let auditPage = 1;
  const auditLimit = 20;

  async function loadAuditLogs() {
    if (!auditBox) return;
    try {
      const res = await api.getAuditLogs(group.groupId, { page: auditPage, limit: auditLimit });
      const logs = res.data.logs || [];
      const pagination = res.data.pagination || {
        currentPage: auditPage,
        totalPages: 1,
        totalLogs: logs.length,
        hasPreviousPage: auditPage > 1,
        hasNextPage: false,
      };
      if (!logs.length) {
        auditBox.innerHTML = renderEmpty('No audit log entries recorded yet.');
        return;
      }

      auditBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Audit trail" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead class="bg-slate-50 font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Timestamp</th>
                  <th scope="col" class="px-4 py-3">Actor</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                  <th scope="col" class="px-4 py-3">Entity</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${logs
                  .map(
                    (l) => `
                  <tr>
                    <td class="px-4 py-2.5 text-slate-500">${escapeHtml(new Date(l.createdAt).toLocaleString())}</td>
                    <td class="px-4 py-2.5 font-medium text-slate-900">${escapeHtml(l.actorName)}</td>
                    <td class="px-4 py-2.5 font-mono text-slate-800">${escapeHtml(l.action)}</td>
                    <td class="px-4 py-2.5 text-slate-600">${escapeHtml(l.entityType)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <div class="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>Page ${pagination.currentPage} of ${pagination.totalPages || 1} (${pagination.totalLogs} total)</span>
            <div class="flex gap-2">
              <button id="audit-prev-btn" type="button" ${!pagination.hasPreviousPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</button>
              <button id="audit-next-btn" type="button" ${!pagination.hasNextPage ? 'disabled' : ''} class="rounded border border-slate-300 px-3 py-1 disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>
      `;

      const prevBtn = auditBox.querySelector('#audit-prev-btn');
      const nextBtn = auditBox.querySelector('#audit-next-btn');
      if (prevBtn && pagination.hasPreviousPage) {
        prevBtn.addEventListener('click', () => {
          auditPage--;
          loadAuditLogs();
        });
      }
      if (nextBtn && pagination.hasNextPage) {
        nextBtn.addEventListener('click', () => {
          auditPage++;
          loadAuditLogs();
        });
      }
    } catch (error) {
      auditBox.innerHTML = renderError(error.message);
    }
  }

  if (canManage) {
    container.querySelector('#assign-leadership-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const submitBtn = form.querySelector('button[type="submit"]');
      const originalText = submitBtn?.textContent || 'Assign Position';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Assigning...';
        submitBtn.classList.add('opacity-60', 'cursor-not-allowed');
      }
      const fd = new FormData(form);
      try {
        await api.assignLeadership(group.groupId, {
          membershipId: fd.get('membershipId'),
          position: fd.get('position'),
          startsOn: fd.get('startsOn'),
          monthlyDuesExempt: fd.get('monthlyDuesExempt') === 'on',
        });
        showToast('Leadership position assigned.');
        form.reset();
        auditPage = 1;
        await Promise.all([loadLeadership(), loadAuditLogs()]);
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
          submitBtn.classList.remove('opacity-60', 'cursor-not-allowed');
        }
      }
    });

    container.querySelector('#grant-admin-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const submitBtn = form.querySelector('button[type="submit"]');
      const originalText = submitBtn?.textContent || 'Grant Role';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Granting...';
        submitBtn.classList.add('opacity-60', 'cursor-not-allowed');
      }
      const fd = new FormData(form);
      try {
        const res = await api.grantAdmin(group.groupId, {
          membershipId: fd.get('membershipId'),
          role: fd.get('role'),
          email: fd.get('email')?.trim() || undefined,
          password: fd.get('password') || undefined,
        });
        showToast(
          res.data?.loginCreated
            ? `Role granted and login created for ${res.data.email}.`
            : 'Administrative role granted.'
        );
        form.reset();
        auditPage = 1;
        await Promise.all([loadAdmins(), loadAuditLogs()]);
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
          submitBtn.classList.remove('opacity-60', 'cursor-not-allowed');
        }
      }
    });
  }

  await Promise.all([
    populateActiveMemberSelects(),
    loadLeadership(),
    loadAdmins(),
    loadAuditLogs(),
  ]);
}
