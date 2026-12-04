import './style.css';
import {
  authState,
  getSelectedGroup,
  initAuth,
  setSelectedGroupId,
  signOut,
  subscribeAuth,
} from './auth/session.js';
import { escapeHtml } from './utils/format.js';
import { renderEmpty, renderLoading } from './components/ui.js';
import { renderPublicLookupView } from './views/publicLookupView.js';
import { renderLoginView } from './views/loginView.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderMembersView } from './views/membersView.js';
import { renderMonthlyDuesView } from './views/monthlyDuesView.js';
import { renderCustomDuesView } from './views/customDuesView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { renderReportsView } from './views/reportsView.js';
import { renderGovernanceView } from './views/governanceView.js';
import { renderAiBulkPaymentView } from './views/aiBulkPaymentView.js';

const app = document.getElementById('app');

const NAV_ITEMS = [
  { route: '#/dashboard', label: 'Dashboard' },
  { route: '#/members', label: 'Members' },
  { route: '#/monthly-dues', label: 'Monthly Dues' },
  { route: '#/custom-dues', label: 'Custom Dues' },
  { route: '#/payments', label: 'Payments' },
  {
    route: '#/ai-bulk',
    label: 'AI Bulk Payments',
    roles: ['owner', 'admin', 'treasurer', 'payment_recorder'],
  },
  { route: '#/reports', label: 'Reports' },
  { route: '#/governance', label: 'Leadership & Admin' },
  { route: '#/lookup', label: 'Public Lookup' },
];

function getRoute() {
  const hash = window.location.hash || '#/lookup';
  return hash.split('?')[0];
}

function renderShell(route, group) {
  const allowedNav = NAV_ITEMS.filter(
    (item) => !item.roles || (group && item.roles.includes(group.role))
  );

  app.innerHTML = `
    <div class="min-h-screen bg-slate-50 lg:flex">
      <aside id="sidebar" class="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
        <div class="border-b border-slate-200 px-5 py-4">
          <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">CDS Manager</p>
          <p class="mt-0.5 text-sm font-bold text-slate-900 truncate">${escapeHtml(authState.profile?.fullName || authState.user?.email || 'Administrator')}</p>
        </div>

        ${
          authState.groups.length > 0
            ? `
          <div class="border-b border-slate-200 px-4 py-3">
            <label for="group-select" class="block text-xs font-medium text-slate-500">Active CDS Group</label>
            <select id="group-select" class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800">
              ${authState.groups
                .map(
                  (g) =>
                    `<option value="${escapeHtml(g.groupId)}" ${g.groupId === group?.groupId ? 'selected' : ''}>${escapeHtml(g.groupName)} (${escapeHtml(g.role)})</option>`
                )
                .join('')}
            </select>
          </div>
        `
            : ''
        }

        <nav aria-label="Main navigation" class="flex-1 space-y-1 p-3">
          ${allowedNav
            .map((item) => {
              const active = route === item.route;
              return `
                <a href="${item.route}" class="block rounded-lg px-3 py-2 text-sm font-medium ${active ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-700 hover:bg-slate-100'}">
                  ${escapeHtml(item.label)}
                </a>
              `;
            })
            .join('')}
        </nav>

        <div class="border-t border-slate-200 p-4">
          <button id="logout-btn" type="button" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Sign Out
          </button>
        </div>
      </aside>

      <div class="flex-1 min-w-0">
        <header class="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <span class="text-sm font-bold text-teal-700">CDS Manager</span>
          <div class="flex items-center gap-2">
            <button id="mobile-menu-btn" type="button" aria-expanded="false" aria-controls="mobile-nav" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
              Menu
            </button>
          </div>
        </header>

        <nav id="mobile-nav" class="hidden border-b border-slate-200 bg-white p-3 space-y-1 lg:hidden">
          ${allowedNav
            .map(
              (item) =>
                `<a href="${item.route}" class="block rounded-lg px-3 py-2 text-sm font-medium ${route === item.route ? 'bg-teal-50 text-teal-800' : 'text-slate-700'}">${escapeHtml(item.label)}</a>`
            )
            .join('')}
          <button id="mobile-logout-btn" type="button" class="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">
            Sign Out
          </button>
        </nav>

        <main id="view-content" class="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8"></main>
      </div>
    </div>
  `;

  const groupSelect = app.querySelector('#group-select');
  if (groupSelect) {
    groupSelect.addEventListener('change', (e) => {
      setSelectedGroupId(e.target.value);
    });
  }

  const handleLogout = async () => {
    await signOut();
    window.location.hash = '#/login';
  };
  app.querySelector('#logout-btn')?.addEventListener('click', handleLogout);
  app.querySelector('#mobile-logout-btn')?.addEventListener('click', handleLogout);

  const mobileBtn = app.querySelector('#mobile-menu-btn');
  const mobileNav = app.querySelector('#mobile-nav');
  if (mobileBtn && mobileNav) {
    mobileBtn.addEventListener('click', () => {
      const hidden = mobileNav.classList.toggle('hidden');
      mobileBtn.setAttribute('aria-expanded', String(!hidden));
    });
  }

  return app.querySelector('#view-content');
}

async function renderApp() {
  if (!authState.initialized) {
    app.innerHTML = renderLoading('Initializing session...');
    return;
  }

  const route = getRoute();

  if (route === '#/lookup') {
    renderPublicLookupView(app);
    return;
  }

  if (route === '#/login') {
    if (authState.user) {
      window.location.hash = '#/dashboard';
      return;
    }
    renderLoginView(app);
    return;
  }

  if (!authState.user) {
    window.location.hash = '#/login';
    return;
  }

  const group = getSelectedGroup();
  const content = renderShell(route, group);

  if (!group) {
    content.innerHTML = renderEmpty(
      'No authorized CDS groups found for this account.',
      'Ask your CDS group owner or platform administrator to grant you an administrative role.'
    );
    return;
  }

  switch (route) {
    case '#/dashboard':
      await renderDashboardView(content, group);
      break;
    case '#/members':
      await renderMembersView(content, group);
      break;
    case '#/monthly-dues':
      await renderMonthlyDuesView(content, group);
      break;
    case '#/custom-dues':
      await renderCustomDuesView(content, group);
      break;
    case '#/payments':
      await renderPaymentsView(content, group);
      break;
    case '#/reports':
      await renderReportsView(content, group);
      break;
    case '#/governance':
      await renderGovernanceView(content, group);
      break;
    case '#/ai-bulk':
      if (!['owner', 'admin', 'treasurer', 'payment_recorder'].includes(group.role)) {
        window.location.hash = '#/dashboard';
        return;
      }
      renderAiBulkPaymentView(content, group);
      break;
    default:
      window.location.hash = '#/dashboard';
  }
}

window.addEventListener('hashchange', renderApp);
subscribeAuth(renderApp);
initAuth();
