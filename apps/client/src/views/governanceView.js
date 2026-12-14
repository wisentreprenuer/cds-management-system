import { api } from '../api/client.js';
import { authState, refreshAdminContext } from '../auth/session.js';
import { escapeHtml, formatDate, statusBadge } from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

const TRANSFER_CHECK_ICON =
  '<svg class="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7"/></svg>';
const TRANSFER_CROSS_ICON =
  '<svg class="mt-0.5 h-4 w-4 shrink-0 text-rose-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

export async function renderGovernanceView(container, group) {
  const isPlatformAdmin = Boolean(authState.profile?.isPlatformAdmin);
  const myMembershipId = group.membershipId || null;

  // Only Platform Admin / Admin / President may assign roles (mirrors server
  // governanceService.assertActorCanAssignRole + route allowlists).
  const canAssignRoles = isPlatformAdmin || ['admin', 'president'].includes(group.role);
  // Anyone currently holding a role can see the Position & Role table and
  // Audit Trail, and can transfer their own role/position.
  const ROLE_HOLDER_ROLES = [
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'payment_recorder',
    'pro',
    'viewer',
  ];
  const isRoleHolder = isPlatformAdmin || ROLE_HOLDER_ROLES.includes(group.role);

  // Roles this actor may assign (mirrors server governanceService
  // .assertActorCanAssignRole). Non-assignable options render disabled.
  const assignableRoles = isPlatformAdmin
    ? ['admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'pro', 'viewer']
    : group.role === 'admin'
      ? ['president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'pro', 'viewer']
      : group.role === 'president'
        ? ['vice_president', 'secretary', 'treasurer', 'payment_recorder', 'pro', 'viewer']
        : [];
  const canAssignRole = (role) => assignableRoles.includes(role);
  // Platform Admin/Admin may reassign taken singular roles (the current
  // holder's grant is revoked server-side); everyone else must transfer.
  const canReassignTaken = isPlatformAdmin || group.role === 'admin';

  const canTransferRow = (row) =>
    isPlatformAdmin || (Boolean(myMembershipId) && row.membershipId === myMembershipId);

  function canRevokeRole(targetRole) {
    if (isPlatformAdmin) return true;
    if (group.role === 'admin') return targetRole !== 'admin';
    if (group.role === 'president') return ['viewer', 'payment_recorder', 'pro'].includes(targetRole);
    return false;
  }
  const canViewAudit = isRoleHolder;

  container.innerHTML = `
    <div class="space-y-8">
      <div>
        <h2 class="text-xl font-bold text-slate-900">Leadership & Administration</h2>
        <p class="text-sm text-slate-600">Assign and transfer leadership positions with their system roles, manage dues exemptions, and review audit trails.</p>
      </div>

      ${
        isRoleHolder
          ? `
      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <h3 class="text-lg font-semibold text-slate-900">Leadership & Administrative Roles</h3>
        </div>
        ${
          canAssignRoles
            ? `
          <form id="assign-leadership-form" class="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 items-end">
              <div>
                <label for="lead-member-search" class="block text-xs font-medium text-slate-600">Active Member *</label>
                <div class="relative">
                  <input id="lead-member-search" type="text" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="lead-member-suggestions" aria-autocomplete="list" placeholder="Type a name or state code…" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                  <input id="lead-member" name="membershipId" type="hidden" />
                  <ul id="lead-member-suggestions" role="listbox" class="absolute z-20 mt-1 hidden max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"></ul>
                </div>
                <div id="lead-member-feedback" class="mt-1.5 text-xs" aria-live="polite"></div>
              </div>
              <div>
                <label for="lead-position" class="block text-xs font-medium text-slate-600">Position *</label>
                <input id="lead-position" name="position" list="leadership-positions-list" required placeholder="e.g. President" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <datalist id="leadership-positions-list"></datalist>
              </div>
              <div>
                <label for="lead-role" class="block text-xs font-medium text-slate-600">System Role *</label>
                <select id="lead-role" name="role" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  ${canAssignRole('president') ? '<option value="president">president</option>' : ''}
                  ${canAssignRole('vice_president') ? '<option value="vice_president">vice_president</option>' : ''}
                  ${canAssignRole('secretary') ? '<option value="secretary">secretary</option>' : ''}
                  ${canAssignRole('treasurer') ? '<option value="treasurer">treasurer</option>' : ''}
                  ${canAssignRole('payment_recorder') ? '<option value="payment_recorder">payment_recorder</option>' : ''}
                  ${canAssignRole('pro') ? '<option value="pro">pro</option>' : ''}
                  ${canAssignRole('admin') ? '<option value="admin">admin</option>' : ''}
                  ${canAssignRole('viewer') ? '<option value="viewer">viewer</option>' : ''}
                </select>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2 items-end">
              <div>
                <label for="lead-email" class="block text-xs font-medium text-slate-600">Invite Email (if granting role without an account) *</label>
                <input id="lead-email" name="email" type="email" required placeholder="member@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <p class="mt-1 text-[11px] text-slate-500">An invite link will be emailed so they can set their own password.</p>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-3 pb-1">
                <label class="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" name="monthlyDuesExempt" checked class="accent-teal-700" />
                  <span>Exempt from monthly dues</span>
                </label>
                <button type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Assign Position</button>
              </div>
            </div>
          </form>
        `
            : ''
        }
        <div id="leadership-list-box">${renderLoading('Loading leadership and roles...')}</div>
      </section>`
          : ''
      }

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
  const auditBox = container.querySelector('#audit-logs-box');
  let activeGroupMembers = [];
  let activeMemberPositions = new Map();
  let activeMemberRoles = new Map();

  async function populateActiveMemberSelects() {
    try {
      const res = await api.getMembers(group.groupId, { status: 'active', limit: 100 });
      activeGroupMembers = res.data.members || [];
    } catch {
      // Handled gracefully
    }
  }

  async function loadLeadershipAndRoles() {
    try {
      const [leadRes, adminRes] = await Promise.all([
        api.getLeadership(group.groupId),
        api.getAdmins(group.groupId),
      ]);
      const { positions, assignments } = leadRes.data;
      const admins = adminRes.data || [];

      const datalist = container.querySelector('#leadership-positions-list');
      if (datalist) {
        const defaults = ['President', 'Vice President', 'Secretary', 'Treasurer', 'PRO'];
        const merged = [...new Set([...defaults, ...positions])];
        datalist.innerHTML = merged
          .map((p) => `<option value="${escapeHtml(p)}"></option>`)
          .join('');
      }

      const activeAssignments = (assignments || []).filter((a) => a.isActive);
      const activeAdmins = admins.filter((a) => a.isActive);

      activeMemberPositions = new Map(activeAssignments.map((a) => [a.membershipId, a.position]));
      activeMemberRoles = new Map(activeAdmins.map((a) => [a.membershipId, a.role]));

      // Taken singular roles: disabled (transfer-only) for President/VP,
      // but Platform Admin/Admin may reassign them, so they stay enabled
      // for those actors. Viewer is exempt (multiple holders allowed).
      // Options the actor cannot assign at all stay disabled either way.
      const leadRoleSelect = container.querySelector('#lead-role');
      if (leadRoleSelect) {
        const takenRoles = new Set(
          activeAdmins.map((a) => a.role).filter((role) => role !== 'viewer')
        );
        leadRoleSelect.querySelectorAll('option[value]:not([value=""])').forEach((option) => {
          const taken = takenRoles.has(option.value);
          option.disabled = !canAssignRole(option.value) || (taken && !canReassignTaken);
          option.textContent = taken ? `${option.value} (taken)` : option.value;
        });
        if (leadRoleSelect.selectedOptions[0]?.disabled) {
          const firstEnabled = [...leadRoleSelect.options].find((o) => !o.disabled);
          if (firstEnabled) leadRoleSelect.value = firstEnabled.value;
        }
      }

      const adminsByMembership = new Map();
      for (const admin of activeAdmins) {
        if (!adminsByMembership.has(admin.membershipId)) {
          adminsByMembership.set(admin.membershipId, []);
        }
        adminsByMembership.get(admin.membershipId).push(admin);
      }

      const coveredMemberships = new Set(activeAssignments.map((a) => a.membershipId));
      const roleOnlyRows = activeAdmins
        .filter((a) => !coveredMemberships.has(a.membershipId))
        .map((a) => ({
          kind: 'role_only',
          adminId: a.id,
          membershipId: a.membershipId,
          position: '—',
          roles: [a],
          stateCode: a.stateCode,
          fullName: a.fullName,
          email: a.email || null,
          membershipStatus: a.membershipStatus || 'active',
          monthlyDuesExempt: null,
          startsOn: a.grantedAt,
        }));

      const unifiedRows = [
        ...activeAssignments.map((a) => ({
          kind: 'assignment',
          assignment: a,
          membershipId: a.membershipId,
          position: a.position,
          roles: adminsByMembership.get(a.membershipId) || [],
          stateCode: a.stateCode,
          fullName: a.fullName,
          email: a.email || (adminsByMembership.get(a.membershipId)?.[0]?.email ?? null),
          membershipStatus: a.membershipStatus || 'active',
          monthlyDuesExempt: a.monthlyDuesExempt,
          startsOn: a.startsOn,
        })),
        ...roleOnlyRows,
      ];

      if (!unifiedRows.length) {
        leadershipBox.innerHTML = renderEmpty(
          'No active leadership positions or administrative roles.'
        );
        return;
      }

      leadershipBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Leadership and administrative roles" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Position &amp; Role</th>
                  <th scope="col" class="max-md:w-[36%] px-4 py-3">Member</th>
                  <th scope="col" class="max-md:w-[22%] px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${unifiedRows
                  .map((row) => {
                    const transferableRole = row.roles.find((r) => r.role !== 'viewer');
                    const showTransfer =
                      canTransferRow(row) &&
                      (row.kind === 'assignment' || Boolean(transferableRole));
                    const showFixEmail =
                      isPlatformAdmin && (row.roles.length > 0 || Boolean(row.email));
                    return `
                  <tr>
                    <td class="px-4 py-3">
                      <span class="font-semibold text-slate-900">${escapeHtml(row.position)}</span>
                      <div class="mt-1 flex flex-wrap gap-1.5">
                        ${
                          row.roles.length
                            ? row.roles
                                .map(
                                  (r) =>
                                    `<span class="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">${escapeHtml(r.role)}${['viewer', 'pro'].includes(r.role) ? ' (read-only)' : ''}${
                                      canRevokeRole(r.role)
                                        ? `<button type="button" data-admin-id="${escapeHtml(r.id)}" aria-label="Revoke ${escapeHtml(r.role)} role" title="Revoke role" class="revoke-admin-btn ml-0.5 text-rose-700 hover:text-rose-900">&times;</button>`
                                        : ''
                                    }</span>`
                                )
                                .join('')
                            : '<span class="text-xs text-slate-500">No system role</span>'
                        }
                      </div>
                      <div class="mt-1 text-[11px] font-normal text-slate-400">Since ${escapeHtml(formatDate(row.startsOn))}</div>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap"><span class="font-semibold text-slate-900">${escapeHtml(row.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(row.fullName || '—')}</span>${isPlatformAdmin && row.email ? `<br><span class="text-xs text-teal-700">${escapeHtml(row.email)}</span>` : ''}</td>
                    <td class="px-4 py-3 whitespace-nowrap">
                      ${
                        showTransfer || showFixEmail
                          ? `
                        <div class="flex flex-wrap items-center gap-3">
                          ${
                            showTransfer
                              ? row.kind === 'assignment'
                                ? `<button type="button" data-lead-id="${escapeHtml(row.assignment.id)}" class="transfer-lead-btn text-xs font-semibold text-teal-700 hover:text-teal-800">Transfer</button>`
                                : `<button type="button" data-admin-id="${escapeHtml(transferableRole.id)}" data-role="${escapeHtml(transferableRole.role)}" class="transfer-admin-btn text-xs font-semibold text-teal-700 hover:text-teal-800">Transfer ${escapeHtml(transferableRole.role)}</button>`
                              : ''
                          }
                          ${
                            showFixEmail
                              ? `<button type="button" data-membership-id="${escapeHtml(row.membershipId)}" class="fix-email-btn text-xs font-semibold text-slate-600 hover:text-slate-900">Fix Email</button>`
                              : ''
                          }
                        </div>
                      `
                          : '<span class="text-xs text-slate-400">—</span>'
                      }
                    </td>
                  </tr>
                `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      leadershipBox.querySelectorAll('.transfer-lead-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const assignment = activeAssignments.find((a) => a.id === btn.dataset.leadId);
          if (assignment) openTransferDialog(assignment);
        });
      });

      leadershipBox.querySelectorAll('.transfer-admin-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const row = unifiedRows.find((r) => r.adminId === btn.dataset.adminId);
          if (row) openRoleTransferDialog(row, btn.dataset.adminId);
        });
      });

      leadershipBox.querySelectorAll('.revoke-admin-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api.revokeAdmin(group.groupId, btn.dataset.adminId);
            showToast('Administrative role revoked.');
            auditPage = 1;
            await Promise.all([loadLeadershipAndRoles(), loadAuditLogs()]);
          } catch (error) {
            showToast(error.message, 'error');
          }
        });
      });

      leadershipBox.querySelectorAll('.fix-email-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const row = unifiedRows.find((r) => r.membershipId === btn.dataset.membershipId);
          if (row) openFixEmailDialog(row);
        });
      });
    } catch (error) {
      leadershipBox.innerHTML = renderError(error.message);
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
                  <th scope="col" class="max-md:w-[38%] px-4 py-3">Actor</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                  <th scope="col" class="px-4 py-3">Entity</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${logs
                  .map(
                    (l) => `
                  <tr>
                    <td class="px-4 py-2.5 whitespace-nowrap">
                      <span class="font-medium text-slate-900">${escapeHtml(l.actorName)}</span><br>
                      <span class="font-normal text-slate-400">${escapeHtml(new Date(l.createdAt).toLocaleString())}</span>
                    </td>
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

  if (canAssignRoles) {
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
        if (!fd.get('membershipId')) {
          showToast('Search for a member and select them from the list first.', 'error');
          return;
        }
        if (!fd.get('role')) {
          showToast('Select a system role to assign this position.', 'error');
          return;
        }
        const res = await api.assignLeadership(group.groupId, {
          membershipId: fd.get('membershipId'),
          position: fd.get('position'),
          role: fd.get('role') || undefined,
          startsOn: new Date().toISOString().slice(0, 10),
          monthlyDuesExempt: fd.get('monthlyDuesExempt') === 'on',
          email: fd.get('email')?.trim() || undefined,
        });
        showToast(
          res.data?.grantedAdmin?.inviteSent
            ? `Position assigned and invite sent to ${res.data.grantedAdmin.email} to set their own password.`
            : 'Leadership position and role updated.'
        );
        form.reset();
        const leadFeedback = container.querySelector('#lead-member-feedback');
        if (leadFeedback) leadFeedback.innerHTML = '';
        auditPage = 1;
        await Promise.all([loadLeadershipAndRoles(), loadAuditLogs()]);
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

  function openFixEmailDialog(row) {
    document.getElementById('fix-email-dialog')?.remove();

    const dialog = document.createElement('dialog');
    dialog.id = 'fix-email-dialog';
    dialog.className =
      'm-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl';
    dialog.innerHTML = `
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h3 class="text-base font-bold text-slate-900">Fix Login Email</h3>
          <p class="text-xs text-slate-500">${escapeHtml(row.fullName)} (${escapeHtml(row.stateCode)})</p>
        </div>
        <button type="button" data-close-fix-email aria-label="Close" class="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>

      <form id="fix-email-form" class="mt-4 space-y-4">
        ${
          row.email
            ? `<p class="text-xs text-slate-600">Current email: <strong class="text-slate-900">${escapeHtml(row.email)}</strong></p>`
            : ''
        }
        <div>
          <label for="fix-email-input" class="block text-xs font-medium text-slate-600">New Login Email *</label>
          <input id="fix-email-input" name="email" type="email" required value="${escapeHtml(row.email || '')}" placeholder="correct@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <p class="mt-1 text-[11px] text-slate-500">Updates the email on this member's login and sends a fresh password setup link if they haven't signed in yet.</p>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
          <button id="unlink-login-btn" type="button" class="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
            Unlink Email
          </button>
          <div class="flex items-center gap-2">
            <button type="button" data-close-fix-email class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button id="fix-email-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Save Email</button>
          </div>
        </div>
      </form>
    `;

    document.body.appendChild(dialog);
    const closeDialog = () => {
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    dialog.querySelectorAll('[data-close-fix-email]').forEach((el) => {
      el.addEventListener('click', closeDialog);
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDialog();
    });

    const form = dialog.querySelector('#fix-email-form');
    const submitBtn = dialog.querySelector('#fix-email-submit-btn');
    const unlinkBtn = dialog.querySelector('#unlink-login-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';
      const email = new FormData(form).get('email');
      try {
        const res = await api.updateMemberLoginEmail(group.groupId, row.membershipId, email);
        showToast(res.message);
        closeDialog();
        auditPage = 1;
        await Promise.all([loadLeadershipAndRoles(), loadAuditLogs()]);
      } catch (error) {
        showToast(error.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save Email';
      }
    });

    unlinkBtn.addEventListener('click', async () => {
      unlinkBtn.disabled = true;
      unlinkBtn.textContent = 'Unlinking...';
      try {
        const res = await api.unlinkMemberLogin(group.groupId, row.membershipId);
        showToast(res.message);
        closeDialog();
        auditPage = 1;
        await Promise.all([loadLeadershipAndRoles(), loadAuditLogs()]);
      } catch (error) {
        showToast(error.message, 'error');
        unlinkBtn.disabled = false;
        unlinkBtn.textContent = 'Unlink Email';
      }
    });

    dialog.showModal();
  }

  function setupMemberSearch({
    dialog,
    inputId,
    hiddenId,
    suggestionsId,
    feedbackId,
    submitBtn,
    currentMembershipId,
    successMessage,
    noun = 'role',
  }) {
    const searchInput = dialog.querySelector(`#${inputId}`);
    const hiddenInput = dialog.querySelector(`#${hiddenId}`);
    const suggestionsEl = dialog.querySelector(`#${suggestionsId}`);
    const feedbackEl = dialog.querySelector(`#${feedbackId}`);
    if (!searchInput || !hiddenInput || !suggestionsEl) return;

    let matches = [];
    let highlighted = -1;

    const normalize = (value) =>
      String(value || '')
        .toLowerCase()
        .trim();
    const labelFor = (member) => `${member.members.state_code} — ${member.members.full_name}`;

    function closeSuggestions() {
      suggestionsEl.classList.add('hidden');
      suggestionsEl.innerHTML = '';
      highlighted = -1;
      searchInput.setAttribute('aria-expanded', 'false');
    }

    function updateFeedback() {
      renderTargetEligibility(feedbackEl, submitBtn, {
        membershipId: hiddenInput.value,
        currentMembershipId,
        successMessage,
        noun,
      });
    }

    function chooseMember(member) {
      hiddenInput.value = member.id;
      searchInput.value = labelFor(member);
      closeSuggestions();
      updateFeedback();
    }

    function paintSuggestions() {
      suggestionsEl.innerHTML = '';

      if (!matches.length) {
        const empty = document.createElement('li');
        empty.className = 'px-3 py-2 text-xs text-slate-500';
        empty.textContent = 'No matching member found';
        suggestionsEl.appendChild(empty);
      } else {
        matches.forEach((member, index) => {
          const option = document.createElement('li');
          option.setAttribute('role', 'option');
          option.setAttribute('aria-selected', index === highlighted ? 'true' : 'false');
          option.dataset.index = String(index);
          option.className = `cursor-pointer px-3 py-2 text-sm ${
            index === highlighted ? 'bg-slate-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`;
          option.textContent = labelFor(member);
          option.addEventListener('mousedown', (event) => {
            event.preventDefault();
            chooseMember(member);
          });
          suggestionsEl.appendChild(option);
        });
      }

      suggestionsEl.classList.remove('hidden');
      searchInput.setAttribute('aria-expanded', 'true');
    }

    function runSearch() {
      const query = normalize(searchInput.value);
      if (!query) {
        matches = [];
        closeSuggestions();
        return;
      }

      matches = activeGroupMembers
        .filter(
          (member) =>
            normalize(member.members.state_code).includes(query) ||
            normalize(member.members.full_name).includes(query)
        )
        .slice(0, 20);

      highlighted = matches.length ? 0 : -1;
      paintSuggestions();
    }

    searchInput.addEventListener('input', () => {
      if (hiddenInput.value) {
        hiddenInput.value = '';
        updateFeedback();
      }
      runSearch();
    });

    searchInput.addEventListener('focus', () => {
      if (!hiddenInput.value && searchInput.value.trim()) {
        runSearch();
      }
    });

    searchInput.addEventListener('blur', () => {
      window.setTimeout(closeSuggestions, 120);
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeSuggestions();
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (suggestionsEl.classList.contains('hidden') || !matches.length) return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        highlighted = (highlighted + step + matches.length) % matches.length;
        paintSuggestions();
        return;
      }

      if (
        event.key === 'Enter' &&
        !suggestionsEl.classList.contains('hidden') &&
        highlighted >= 0 &&
        matches[highlighted]
      ) {
        event.preventDefault();
        chooseMember(matches[highlighted]);
      }
    });
  }

  function renderTargetEligibility(
    feedbackEl,
    submitBtn,
    { membershipId, currentMembershipId, successMessage, noun = 'role' }
  ) {
    if (!feedbackEl) return;

    const setState = (className, icon, message) => {
      feedbackEl.className = className;
      feedbackEl.innerHTML = `${icon}<span>${escapeHtml(message)}</span>`;
    };

    if (!membershipId) {
      feedbackEl.className = 'mt-1.5 text-xs';
      feedbackEl.innerHTML = '';
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (membershipId === currentMembershipId) {
      setState(
        'mt-1.5 flex items-start gap-1.5 text-xs font-medium text-rose-700',
        TRANSFER_CROSS_ICON,
        `You cannot transfer this ${noun} to yourself`
      );
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    const existingRole = activeMemberRoles.get(membershipId);
    const existingPosition = activeMemberPositions.get(membershipId);

    if (existingRole) {
      setState(
        'mt-1.5 flex items-start gap-1.5 text-xs font-medium text-rose-700',
        TRANSFER_CROSS_ICON,
        `This member already holds the "${existingRole}" role and cannot receive this ${noun}.`
      );
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    if (existingPosition) {
      setState(
        'mt-1.5 flex items-start gap-1.5 text-xs font-medium text-rose-700',
        TRANSFER_CROSS_ICON,
        `This member already holds the "${existingPosition}" position and cannot receive this ${noun}.`
      );
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    setState(
      'mt-1.5 flex items-start gap-1.5 text-xs font-medium text-emerald-700',
      TRANSFER_CHECK_ICON,
      successMessage
    );
    if (submitBtn) submitBtn.disabled = false;
  }

  async function handlePostTransfer({ transferredFromMembershipId }) {
    if (isPlatformAdmin || !myMembershipId || transferredFromMembershipId !== myMembershipId) {
      auditPage = 1;
      await Promise.all([loadLeadershipAndRoles(), loadAuditLogs()]);
      return;
    }

    // The current user handed over their own role or position. Their access is
    // downgraded to read-only (viewer), so reload the shell to drop admin controls.
    await refreshAdminContext({ force: true });
    const updatedGroup = authState.groups.find((g) => g.groupId === group.groupId);
    if (!updatedGroup) {
      window.location.hash = '#/dashboard';
      window.location.reload();
      return;
    }
    if (updatedGroup.role !== group.role) {
      window.location.reload();
    }
  }

  async function openRoleTransferDialog(row, adminId) {
    if (!activeGroupMembers.length) {
      await populateActiveMemberSelects();
    }

    // Read-only access is never transferable; prefer the exact role behind the
    // clicked button, then the member's first non-viewer role.
    const role =
      row.roles.find((r) => r.id === adminId) ||
      row.roles.find((r) => r.role !== 'viewer');
    if (!role) return;

    document.getElementById('transfer-role-dialog')?.remove();

    const dialog = document.createElement('dialog');
    dialog.id = 'transfer-role-dialog';
    dialog.className =
      'm-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl';
    dialog.innerHTML = `
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h3 class="text-base font-bold text-slate-900">Transfer Role: ${escapeHtml(role.role)}</h3>
          <p class="text-xs text-slate-500">Current holder: ${escapeHtml(row.fullName)} (${escapeHtml(row.stateCode)})</p>
        </div>
        <button type="button" data-close-role-transfer aria-label="Close" class="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>

      <form id="transfer-role-form" class="mt-4 space-y-4">
        <p class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Transferring hands the "${escapeHtml(role.role)}" role over to the selected member. The current holder loses this role immediately but keeps read-only access until an admin revokes it.
        </p>

        <div>
          <label for="transfer-role-search" class="block text-xs font-medium text-slate-600">Transfer To (Active Member) *</label>
          <div class="relative">
            <input id="transfer-role-search" type="text" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="transfer-role-suggestions" aria-autocomplete="list" placeholder="Type a state code, e.g. AB/26A/4223" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            <input id="transfer-role-target" name="targetMembershipId" type="hidden" />
            <ul id="transfer-role-suggestions" role="listbox" class="absolute z-20 mt-1 hidden max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"></ul>
          </div>
          <div id="transfer-role-feedback" class="mt-1.5 text-xs" aria-live="polite"></div>
        </div>

        <div>
          <label for="transfer-role-email" class="block text-xs font-medium text-slate-600">Invite Email (if no account yet)</label>
          <input id="transfer-role-email" name="email" type="email" placeholder="member@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <p class="mt-1 text-[11px] text-slate-500">Only needed if the incoming member has no account yet — they will receive an invite link to set their own password.</p>
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" data-close-role-transfer class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button id="transfer-role-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Confirm Transfer</button>
        </div>
      </form>
    `;

    document.body.appendChild(dialog);
    const closeDialog = () => {
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    dialog.querySelectorAll('[data-close-role-transfer]').forEach((el) => {
      el.addEventListener('click', closeDialog);
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDialog();
    });

    const form = dialog.querySelector('#transfer-role-form');
    const submitBtn = dialog.querySelector('#transfer-role-submit-btn');
    setupMemberSearch({
      dialog,
      inputId: 'transfer-role-search',
      hiddenId: 'transfer-role-target',
      suggestionsId: 'transfer-role-suggestions',
      feedbackId: 'transfer-role-feedback',
      submitBtn,
      currentMembershipId: isPlatformAdmin ? null : row.membershipId,
      successMessage: 'This member can receive this role',
      noun: 'role',
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      if (!fd.get('targetMembershipId')) {
        showToast('Search for a member and select them from the list first.', 'error');
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Transferring...';
      try {
        const res = await api.transferAdmin(group.groupId, role.id, {
          targetMembershipId: fd.get('targetMembershipId'),
          email: fd.get('email')?.trim() || undefined,
        });
        showToast(res.message);
        closeDialog();
        await handlePostTransfer({ transferredFromMembershipId: row.membershipId });
      } catch (error) {
        showToast(error.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Confirm Transfer';
      }
    });

    dialog.showModal();
  }

  async function openTransferDialog(assignment) {
    if (!activeGroupMembers.length) {
      await populateActiveMemberSelects();
    }
    document.getElementById('transfer-leadership-dialog')?.remove();

    const dialog = document.createElement('dialog');
    dialog.id = 'transfer-leadership-dialog';
    dialog.className =
      'm-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl';
    dialog.innerHTML = `
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h3 class="text-base font-bold text-slate-900">Transfer Position: ${escapeHtml(assignment.position)}</h3>
          <p class="text-xs text-slate-500">Current holder: ${escapeHtml(assignment.fullName)} (${escapeHtml(assignment.stateCode)})</p>
        </div>
        <button type="button" data-close-transfer aria-label="Close" class="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>

      <form id="transfer-leadership-form" class="mt-4 space-y-4">
        <p class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Transferring takes effect today. It ends the current holder's tenure, transfers any active administrative role(s) they hold to the new holder, and keeps all dues already waived up to today waived. The outgoing holder keeps read-only access until an admin revokes it.
        </p>

        <div>
          <label for="transfer-target-search" class="block text-xs font-medium text-slate-600">Transfer To (Active Member) *</label>
          <div class="relative">
            <input id="transfer-target-search" type="text" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="transfer-target-suggestions" aria-autocomplete="list" placeholder="Type a state code, e.g. AB/26A/4223" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            <input id="transfer-target-member" name="targetMembershipId" type="hidden" />
            <ul id="transfer-target-suggestions" role="listbox" class="absolute z-20 mt-1 hidden max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"></ul>
          </div>
          <div id="transfer-target-feedback" class="mt-1.5 text-xs" aria-live="polite"></div>
        </div>

        <div>
          <label for="transfer-email" class="block text-xs font-medium text-slate-600">Invite Email (if no account yet)</label>
          <input id="transfer-email" name="email" type="email" placeholder="member@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <p class="mt-1 text-[11px] text-slate-500">Only needed if the incoming member has no account yet — they will receive an invite link to set their own password.</p>
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" data-close-transfer class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button id="transfer-submit-btn" type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Confirm Transfer</button>
        </div>
      </form>
    `;

    document.body.appendChild(dialog);
    const closeDialog = () => {
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    dialog.querySelectorAll('[data-close-transfer]').forEach((el) => {
      el.addEventListener('click', closeDialog);
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDialog();
    });

    const form = dialog.querySelector('#transfer-leadership-form');
    const submitBtn = dialog.querySelector('#transfer-submit-btn');
    setupMemberSearch({
      dialog,
      inputId: 'transfer-target-search',
      hiddenId: 'transfer-target-member',
      suggestionsId: 'transfer-target-suggestions',
      feedbackId: 'transfer-target-feedback',
      submitBtn,
      currentMembershipId: isPlatformAdmin ? null : assignment.membershipId,
      successMessage: 'This member can receive this position',
      noun: 'position',
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      if (!fd.get('targetMembershipId')) {
        showToast('Search for a member and select them from the list first.', 'error');
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Transferring...';
      try {
        const res = await api.transferLeadership(group.groupId, assignment.id, {
          targetMembershipId: fd.get('targetMembershipId'),
          email: fd.get('email')?.trim() || undefined,
        });
        showToast(res.message);
        closeDialog();
        await handlePostTransfer({ transferredFromMembershipId: assignment.membershipId });
      } catch (error) {
        showToast(error.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Confirm Transfer';
      }
    });

    dialog.showModal();
  }

  const initialLoads = [];
  if (isRoleHolder) initialLoads.push(populateActiveMemberSelects(), loadLeadershipAndRoles());
  if (canViewAudit) initialLoads.push(loadAuditLogs());
  await Promise.all(initialLoads);

  // Assign form: search-by-name/state-code member picker (same combobox the
  // transfer dialogs use), with eligibility feedback against the freshly
  // loaded position/role maps.
  if (canAssignRoles) {
    setupMemberSearch({
      dialog: container,
      inputId: 'lead-member-search',
      hiddenId: 'lead-member',
      suggestionsId: 'lead-member-suggestions',
      feedbackId: 'lead-member-feedback',
      submitBtn: container.querySelector('#assign-leadership-form button[type="submit"]'),
      currentMembershipId: null,
      successMessage: 'This member can be assigned a position',
      noun: 'position',
    });
  }
}
