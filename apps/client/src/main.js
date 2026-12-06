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
import { renderEmpty, renderLoading, showToast } from './components/ui.js';
import { openQuickActionsSheet } from './components/quickActionsModal.js';
import { renderLandingView } from './views/landingView.js';
import { renderPublicInfoView } from './views/publicInfoView.js';
import { renderPublicLookupView } from './views/publicLookupView.js';
import { renderLoginView } from './views/loginView.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderMembersView } from './views/membersView.js';
import { renderMemberDetailView } from './views/memberDetailView.js';
import { renderMonthlyDuesView } from './views/monthlyDuesView.js';
import { renderCustomDuesView } from './views/customDuesView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { renderPaymentDetailView } from './views/paymentDetailView.js';
import { renderReportsView } from './views/reportsView.js';
import { renderGovernanceView } from './views/governanceView.js';
import { renderAiBulkPaymentView } from './views/aiBulkPaymentView.js';
import { renderPlatformView } from './views/platformView.js';

const app = document.getElementById('app');

function isDarkMode() {
  return document.documentElement.classList.contains('dark');
}

function initTheme() {
  const saved = localStorage.getItem('cds_theme');
  const shouldBeDark = saved !== 'light';
  document.documentElement.classList.toggle('dark', shouldBeDark);
}

function toggleTheme() {
  const nextDark = !isDarkMode();
  document.documentElement.classList.toggle('dark', nextDark);
  localStorage.setItem('cds_theme', nextDark ? 'dark' : 'light');
  updateThemeButtons();
}

function updateThemeButtons() {
  const dark = isDarkMode();
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(dark));
    btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    btn.querySelector('[data-theme-sun]')?.classList.toggle('hidden', !dark);
    btn.querySelector('[data-theme-moon]')?.classList.toggle('hidden', dark);
  });
}

initTheme();

let deferredInstallPrompt = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updateInstallButtons();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  updateInstallButtons();
  showToast('CDS Dues app installed.');
});

function updateInstallButtons() {
  document.querySelectorAll('[data-install-app]').forEach((btn) => {
    btn.classList.toggle('hidden', !deferredInstallPrompt);
  });
}

async function triggerInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  updateInstallButtons();
}

const NAV_ITEMS = [
  { route: '#/dashboard', label: 'Dashboard' },
  { route: '#/members', label: 'Members' },
  { route: '#/monthly-dues', label: 'Monthly Dues' },
  { route: '#/custom-dues', label: 'Custom Dues' },
  { route: '#/payments', label: 'Payments' },
  {
    route: '#/ai-bulk',
    label: 'AI Bulk Payments',
    roles: ['treasurer', 'payment_recorder'],
  },
  { route: '#/reports', label: 'Reports' },
  { route: '#/governance', label: 'Leadership & Admin' },
  { route: '#/platform', label: 'Platform Admin', platformAdminOnly: true },
  { route: '#/lookup', label: 'Check my report' },
];

function getRoute() {
  const hash = window.location.hash;
  if (!hash || hash === '#' || hash === '#/' || hash.startsWith('#access_token=') || hash.startsWith('#error=')) {
    return authState.user ? '#/dashboard' : '#/';
  }
  return hash.split('?')[0];
}

function renderShell(route, group) {
  const allowedNav = NAV_ITEMS.filter((item) => {
    if (item.platformAdminOnly) return Boolean(authState.profile?.isPlatformAdmin);
    if (item.roles) return Boolean(group && item.roles.includes(group.role));
    return true;
  });

  const userName = authState.profile?.fullName || authState.user?.email || 'Administrator';
  const userEmail = authState.user?.email || '';
  const userRole = group?.role
    ? group.role.replace(/_/g, ' ')
    : authState.profile?.isPlatformAdmin
      ? 'Platform Admin'
      : 'Member';
  const userGroup = group?.groupName || 'No active group';
  const initials = userName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'U';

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
              const active =
                route === item.route ||
                (item.route === '#/members' && route.startsWith('#/members/')) ||
                (item.route === '#/payments' && route.startsWith('#/payments/'));
              return `
                <a href="${item.route}" class="block rounded-lg px-3 py-2 text-sm font-medium ${active ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-700 hover:bg-slate-100'}">
                  ${escapeHtml(item.label)}
                </a>
              `;
            })
            .join('')}
        </nav>

        <div class="border-t border-slate-200 p-4 space-y-2">
          <button type="button" data-install-app class="${deferredInstallPrompt ? '' : 'hidden'} w-full rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800">
            Install App
          </button>
          <button id="logout-btn" type="button" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Sign Out
          </button>
        </div>
      </aside>

      <div class="flex-1 min-w-0">
        <header class="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 lg:px-8">
          <div class="min-w-0 lg:hidden">
            <span class="text-sm font-bold text-teal-700">CDS Dues</span>
            ${group ? `<p class="truncate text-[11px] text-slate-500">${escapeHtml(group.groupName)}</p>` : ''}
          </div>
          <div class="hidden lg:block min-w-0">
            ${group ? `<p class="text-xs font-medium text-slate-500 truncate">${escapeHtml(group.groupName)}</p>` : ''}
          </div>

          <div class="relative flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              data-theme-toggle
              aria-label="Toggle dark mode"
              class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
            >
              <svg data-theme-moon class="${isDarkMode() ? 'hidden' : ''} h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
              </svg>
              <svg data-theme-sun class="${isDarkMode() ? '' : 'hidden'} h-4 w-4 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4"/>
                <path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>
              </svg>
            </button>
            <button type="button" data-install-app class="${deferredInstallPrompt ? '' : 'hidden'} rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white lg:hidden">
              Install
            </button>

            <!-- Desktop: Profile icon + details + Sign Out beside it -->
            <div class="hidden lg:flex items-center gap-2.5">
              <button
                id="desktop-profile-btn"
                type="button"
                aria-expanded="false"
                aria-controls="desktop-profile-popover"
                class="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-left hover:bg-slate-100 transition"
              >
                <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white">${escapeHtml(initials)}</span>
                <span class="max-w-[160px] leading-tight">
                  <span class="block truncate text-xs font-semibold text-slate-900">${escapeHtml(userName)}</span>
                  <span class="block truncate text-[10px] capitalize text-slate-500">${escapeHtml(userRole)}</span>
                </span>
              </button>
              <button id="header-logout-btn" type="button" class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Sign Out
              </button>
            </div>

            <!-- Mobile: Profile icon (toggles user details + Sign Out) & Menu -->
            <div class="flex items-center gap-2 lg:hidden">
              <button
                id="mobile-profile-btn"
                type="button"
                aria-label="Account profile"
                aria-expanded="false"
                aria-controls="mobile-profile-popover"
                class="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white ring-2 ring-teal-100"
              >
                ${escapeHtml(initials)}
              </button>
              <button id="mobile-menu-btn" type="button" aria-expanded="false" aria-controls="mobile-nav" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
                Menu
              </button>
            </div>

            <!-- Profile Popover (Desktop & Mobile) -->
            <div
              id="profile-popover"
              class="hidden absolute right-0 top-full mt-2 w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-lg z-50 space-y-3"
            >
              <div class="flex items-center gap-3 border-b border-slate-100 pb-3">
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white">${escapeHtml(initials)}</span>
                <div class="min-w-0">
                  <p class="truncate text-sm font-bold text-slate-900">${escapeHtml(userName)}</p>
                  ${userEmail ? `<p class="truncate text-xs text-slate-500">${escapeHtml(userEmail)}</p>` : ''}
                </div>
              </div>
              <dl class="space-y-1.5 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <dt class="text-slate-500">Role</dt>
                  <dd class="font-semibold capitalize text-teal-800">${escapeHtml(userRole)}</dd>
                </div>
                <div class="flex items-center justify-between gap-2">
                  <dt class="text-slate-500">CDS Group</dt>
                  <dd class="truncate font-medium text-slate-800">${escapeHtml(userGroup)}</dd>
                </div>
              </dl>
              <button id="popover-logout-btn" type="button" class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 lg:hidden">
                Sign Out
              </button>
            </div>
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

        <main id="view-content" class="mx-auto max-w-7xl p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8"></main>
      </div>

      ${
        group
          ? `
        <nav aria-label="Mobile bottom navigation" class="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)] lg:hidden">
          <div class="mx-auto grid max-w-md grid-cols-5 items-center px-2 py-1.5">
            <a href="#/dashboard" class="flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${route === '#/dashboard' ? 'text-teal-700 font-semibold' : 'text-slate-500'}">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" /></svg>
              <span>Home</span>
            </a>

            <a href="#/members" class="flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${route === '#/members' || route.startsWith('#/members/') ? 'text-teal-700 font-semibold' : 'text-slate-500'}">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
              <span>Members</span>
            </a>

            <div class="flex justify-center">
              <button
                id="mobile-fab-btn"
                type="button"
                aria-label="Quick actions"
                class="-mt-5 flex h-13 w-13 items-center justify-center rounded-full bg-teal-700 text-white shadow-lg ring-4 ring-white hover:bg-teal-800 active:scale-95 transition-transform"
              >
                <svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 5v14M5 12h14" />
                </svg>
              </button>
            </div>

            <a href="#/monthly-dues" class="flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${route === '#/monthly-dues' || route === '#/custom-dues' ? 'text-teal-700 font-semibold' : 'text-slate-500'}">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
              <span>Dues</span>
            </a>

            <a href="#/payments" class="flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${route === '#/payments' || route.startsWith('#/payments/') ? 'text-teal-700 font-semibold' : 'text-slate-500'}">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              <span>Payments</span>
            </a>
          </div>
        </nav>
      `
          : ''
      }
    </div>
  `;

  app.querySelectorAll('[data-install-app]').forEach((btn) => {
    btn.addEventListener('click', triggerInstall);
  });
  app.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', toggleTheme);
  });
  updateThemeButtons();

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
  app.querySelector('#header-logout-btn')?.addEventListener('click', handleLogout);
  app.querySelector('#popover-logout-btn')?.addEventListener('click', handleLogout);
  app.querySelector('#mobile-logout-btn')?.addEventListener('click', handleLogout);

  const profilePopover = app.querySelector('#profile-popover');
  const desktopProfileBtn = app.querySelector('#desktop-profile-btn');
  const mobileProfileBtn = app.querySelector('#mobile-profile-btn');
  const toggleProfilePopover = (e) => {
    e.stopPropagation();
    if (!profilePopover) return;
    const isHidden = profilePopover.classList.toggle('hidden');
    desktopProfileBtn?.setAttribute('aria-expanded', String(!isHidden));
    mobileProfileBtn?.setAttribute('aria-expanded', String(!isHidden));
  };
  desktopProfileBtn?.addEventListener('click', toggleProfilePopover);
  mobileProfileBtn?.addEventListener('click', toggleProfilePopover);
  profilePopover?.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener(
    'click',
    () => {
      if (profilePopover && !profilePopover.classList.contains('hidden')) {
        profilePopover.classList.add('hidden');
        desktopProfileBtn?.setAttribute('aria-expanded', 'false');
        mobileProfileBtn?.setAttribute('aria-expanded', 'false');
      }
    },
    { once: false }
  );

  const mobileBtn = app.querySelector('#mobile-menu-btn');
  const mobileNav = app.querySelector('#mobile-nav');
  if (mobileBtn && mobileNav) {
    mobileBtn.addEventListener('click', () => {
      const hidden = mobileNav.classList.toggle('hidden');
      mobileBtn.setAttribute('aria-expanded', String(!hidden));
    });
  }

  const fabBtn = app.querySelector('#mobile-fab-btn');
  if (fabBtn && group) {
    fabBtn.addEventListener('click', () => {
      openQuickActionsSheet(group, renderApp);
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

  if (route === '#/') {
    renderLandingView(app);
    return;
  }

  if (['#/about', '#/contact', '#/report-problem', '#/privacy', '#/terms'].includes(route)) {
    renderPublicInfoView(app, route);
    return;
  }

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

  if (route === '#/platform') {
    if (!authState.profile?.isPlatformAdmin) {
      window.location.hash = '#/dashboard';
      return;
    }
    await renderPlatformView(content);
    return;
  }

  if (!group) {
    if (authState.profile?.isPlatformAdmin) {
      window.location.hash = '#/platform';
      return;
    }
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
      if (!['treasurer', 'payment_recorder'].includes(group.role)) {
        window.location.hash = '#/dashboard';
        return;
      }
      renderAiBulkPaymentView(content, group);
      break;
    default:
      if (route.startsWith('#/members/')) {
        const membershipId = route.slice('#/members/'.length);
        await renderMemberDetailView(content, group, membershipId);
        break;
      }
      if (route.startsWith('#/payments/')) {
        const paymentId = route.slice('#/payments/'.length);
        await renderPaymentDetailView(content, group, paymentId);
        break;
      }
      window.location.hash = '#/dashboard';
  }
}

window.addEventListener('hashchange', renderApp);
subscribeAuth(renderApp);
initAuth();
