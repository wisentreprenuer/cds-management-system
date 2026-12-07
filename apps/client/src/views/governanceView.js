import { api } from '../api/client.js';
import { authState } from '../auth/session.js';
import { escapeHtml, formatDate, statusBadge } from '../utils/format.js';
import { renderEmpty, renderError, renderLoading, showToast } from '../components/ui.js';

export async function renderGovernanceView(container, group) {
  const canManage = ['admin', 'president', 'vice_president'].includes(group.role);
  const isPlatformAdmin = Boolean(authState.profile?.isPlatformAdmin);
  const isVicePresidentOnly = group.role === 'vice_president' && !isPlatformAdmin;
  const canAssignPresident = isPlatformAdmin || group.role === 'admin';

  function canRevokeRole(targetRole) {
    if (isPlatformAdmin) return true;
    if (group.role === 'admin') return targetRole !== 'admin';
    if (group.role === 'president') return ['viewer', 'payment_recorder'].includes(targetRole);
    if (group.role === 'vice_president') return targetRole === 'viewer';
    return false;
  }
  const canViewAudit = [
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
        <p class="text-sm text-slate-600">Assign and transfer leadership positions with their system roles, manage dues exemptions, and review audit trails.</p>
      </div>

      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <h3 class="text-lg font-semibold text-slate-900">Leadership & Administrative Roles</h3>
        </div>
        ${
          canManage
            ? `
          <form id="assign-leadership-form" class="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-end">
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
                <label for="lead-role" class="block text-xs font-medium text-slate-600">System Role</label>
                <select id="lead-role" name="role" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="">None (position only)</option>
                  ${canAssignPresident ? '<option value="president">president</option>' : ''}
                  ${
                    !isVicePresidentOnly
                      ? `
                    <option value="vice_president">vice_president</option>
                    <option value="secretary">secretary</option>
                    <option value="treasurer">treasurer</option>
                    <option value="payment_recorder">payment_recorder</option>
                  `
                      : ''
                  }
                  ${isPlatformAdmin ? '<option value="admin">admin</option>' : ''}
                  <option value="viewer">viewer</option>
                </select>
              </div>
              <div>
                <label for="lead-start" class="block text-xs font-medium text-slate-600">Start Date *</label>
                <input id="lead-start" name="startsOn" type="date" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2 items-end">
              <div>
                <label for="lead-email" class="block text-xs font-medium text-slate-600">Invite Email (if granting role without an account)</label>
                <input id="lead-email" name="email" type="email" placeholder="member@example.com" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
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
  const auditBox = container.querySelector('#audit-logs-box');
  let activeGroupMembers = [];

  async function populateActiveMemberSelects() {
    if (!canManage) return;
    try {
      const res = await api.getMembers(group.groupId, { status: 'active', limit: 100 });
      activeGroupMembers = res.data.members || [];
      const options = activeGroupMembers
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}">${escapeHtml(m.members.state_code)} — ${escapeHtml(m.members.full_name)}</option>`
        )
        .join('');
      const leadSel = container.querySelector('#lead-member');
      if (leadSel) leadSel.innerHTML = `<option value="">Select active member</option>${options}`;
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
        leadershipBox.innerHTML = renderEmpty('No active leadership positions or administrative roles.');
        return;
      }

      leadershipBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div tabindex="0" role="region" aria-label="Leadership and administrative roles" class="table-wrapper">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3">Position &amp; Role</th>
                  <th scope="col" class="px-4 py-3">Member</th>
                  <th scope="col" class="px-4 py-3">Since</th>
                  <th scope="col" class="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                ${unifiedRows
                  .map(
                    (row) => `
                  <tr>
                    <td class="px-4 py-3">
                      <span class="font-semibold text-slate-900">${escapeHtml(row.position)}</span>
                      <div class="mt-1 flex flex-wrap gap-1.5">
                        ${
                          row.roles.length
                            ? row.roles
                                .map(
                                  (r) =>
                                    `<span class="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">${escapeHtml(r.role)}${
                                      canManage && canRevokeRole(r.role)
                                        ? `<button type="button" data-admin-id="${escapeHtml(r.id)}" aria-label="Revoke ${escapeHtml(r.role)} role" title="Revoke role" class="revoke-admin-btn ml-0.5 text-rose-700 hover:text-rose-900">&times;</button>`
                                        : ''
                                    }</span>`
                                )
                                .join('')
                            : '<span class="text-xs text-slate-500">No system role</span>'
                        }
                      </div>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap"><span class="font-semibold text-slate-900">${escapeHtml(row.stateCode)}</span><br><span class="text-xs text-slate-500">${escapeHtml(row.fullName || '—')}</span>${isPlatformAdmin && row.email ? `<br><span class="text-xs text-teal-700">${escapeHtml(row.email)}</span>` : ''}</td>
                    <td class="px-4 py-3 text-slate-600">${escapeHtml(formatDate(row.startsOn))}</td>
                    <td class="px-4 py-3 whitespace-nowrap">
                      ${
                        (canManage && row.kind === 'assignment') ||
                        (isPlatformAdmin && (row.roles.length || row.email))
                          ? `
                        <div class="flex flex-wrap items-center gap-3">
                          ${
                            canManage && row.kind === 'assignment'
                              ? `<button type="button" data-lead-id="${escapeHtml(row.assignment.id)}" class="transfer-lead-btn text-xs font-semibold text-teal-700 hover:text-teal-800">Transfer</button>`
                              : ''
                          }
                          ${
                            isPlatformAdmin && (row.roles.length || row.email)
                              ? `<button type="button" data-membership-id="${escapeHtml(row.membershipId)}" class="fix-email-btn text-xs font-semibold text-slate-600 hover:text-slate-900">Fix Email</button>`
                              : ''
                          }
                        </div>
                      `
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

      leadershipBox.querySelectorAll('.transfer-lead-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const assignment = activeAssignments.find((a) => a.id === btn.dataset.leadId);
          if (assignment) openTransferDialog(assignment);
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
        const res = await api.assignLeadership(group.groupId, {
          membershipId: fd.get('membershipId'),
          position: fd.get('position'),
          role: fd.get('role') || undefined,
          startsOn: fd.get('startsOn'),
          monthlyDuesExempt: fd.get('monthlyDuesExempt') === 'on',
          email: fd.get('email')?.trim() || undefined,
        });
        showToast(
          res.data?.grantedAdmin?.inviteSent
            ? `Position assigned and invite sent to ${res.data.grantedAdmin.email} to set their own password.`
            : 'Leadership position and role updated.'
        );
        form.reset();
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

  function openTransferDialog(assignment) {
    document.getElementById('transfer-leadership-dialog')?.remove();
    const candidates = activeGroupMembers;
    const today = new Date().toISOString().slice(0, 10);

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
          Transferring ends the current holder's tenure, transfers any active administrative role(s) they hold to the new holder, and keeps all dues already waived up to the transfer date waived.
        </p>

        <div>
          <label for="transfer-target-member" class="block text-xs font-medium text-slate-600">Transfer To (Active Member) *</label>
          <select id="transfer-target-member" name="targetMembershipId" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">Select active member</option>
            ${candidates
              .map(
                (m) =>
                  `<option value="${escapeHtml(m.id)}">${escapeHtml(m.members.state_code)} — ${escapeHtml(m.members.full_name)}${m.id === assignment.membershipId ? ' (Current holder — resend invite)' : ''}</option>`
              )
              .join('')}
          </select>
        </div>

        <div>
          <label for="transfer-date" class="block text-xs font-medium text-slate-600">Transfer Date *</label>
          <input id="transfer-date" name="transferDate" type="date" value="${escapeHtml(today)}" required class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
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
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      submitBtn.textContent = 'Transferring...';
      const fd = new FormData(form);
      try {
        const res = await api.transferLeadership(group.groupId, assignment.id, {
          targetMembershipId: fd.get('targetMembershipId'),
          transferDate: fd.get('transferDate'),
          email: fd.get('email')?.trim() || undefined,
        });
        showToast(res.message);
        closeDialog();
        auditPage = 1;
        await Promise.all([loadLeadershipAndRoles(), loadAuditLogs()]);
      } catch (error) {
        showToast(error.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Confirm Transfer';
      }
    });

    dialog.showModal();
  }

  await Promise.all([
    populateActiveMemberSelects(),
    loadLeadershipAndRoles(),
    loadAuditLogs(),
  ]);
}
