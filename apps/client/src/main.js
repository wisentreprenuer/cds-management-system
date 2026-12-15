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
import { renderSetPasswordView } from './views/setPasswordView.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderMembersView } from './views/membersView.js';
import { renderMemberDetailView } from './views/memberDetailView.js';
import { renderMonthlyDuesView } from './views/monthlyDuesView.js';
import { renderCustomDuesView } from './views/customDuesView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { renderPaymentDetailView } from './views/paymentDetailView.js';
import { renderReportsView } from './views/reportsView.js';
import { renderGovernanceView } from './views/governanceView.js';
import { renderAiAssistView } from './views/aiAssistView.js';
import { renderPlatformView } from './views/platformView.js';
import { renderAnalyticsView } from './views/analyticsView.js';

const app = document.getElementById('app');

function isDarkMode() {
  return document.documentElement.classList.contains('dark');
}

function initTheme() {
  const saved = localStorage.getItem('cds_theme');
  const shouldBeDark = saved === 'dark';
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
let pendingInstallReminder = false;

const PWA_INSTALLED_KEY = 'cds_pwa_installed';
const PWA_REMINDER_KEY = 'cds_pwa_reminder';
const PWA_SESSION_KEY = 'cds_pwa_session_counted';
const REMINDER_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
const REMINDER_LOGIN_INTERVAL = 5;

function isPwaInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true ||
    localStorage.getItem(PWA_INSTALLED_KEY) === '1'
  );
}

function isIosSafari() {
  const ua = window.navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) && /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
}

function getPwaReminderState() {
  try {
    const raw = localStorage.getItem(PWA_REMINDER_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore malformed storage
  }
  return { loginCount: 0, lastShownAt: 0 };
}

function savePwaReminderState(next) {
  try {
    localStorage.setItem(PWA_REMINDER_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function showPwaInstallModal() {
  if (isPwaInstalled()) return;
  if (!deferredInstallPrompt && !isIosSafari()) return;
  if (document.getElementById('pwa-install-dialog')) return;

  const state = getPwaReminderState();
  savePwaReminderState({ ...state, lastShownAt: Date.now() });
  pendingInstallReminder = false;

  const canPromptNatively = Boolean(deferredInstallPrompt);
  const dialog = document.createElement('dialog');
  dialog.id = 'pwa-install-dialog';
  dialog.className =
    'm-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl';
  dialog.innerHTML = `
    <div class="flex items-start justify-between gap-3">
      <div class="flex items-center gap-3">
        <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
          <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
        </div>
        <div>
          <h3 class="text-base font-bold text-slate-900">Install CDS Report App</h3>
          <p class="text-xs text-slate-500">Quick access right from your home screen</p>
        </div>
      </div>
      <button type="button" data-pwa-dismiss aria-label="Close" class="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700">
        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
      </button>
    </div>

    <p class="mt-4 text-sm text-slate-600 leading-relaxed">
      ${
        canPromptNatively
          ? 'Install CDS Report on your device for faster launch, a full-screen app experience, and offline access to cached pages.'
          : 'Tap your browser’s <strong>Share</strong> button and choose <strong>Add to Home Screen</strong> to install CDS Report as an app.'
      }
    </p>

    <div class="mt-5 flex flex-wrap items-center justify-end gap-2.5">
      <button type="button" data-pwa-dismiss class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
        Not now
      </button>
      ${
        canPromptNatively
          ? `<button type="button" id="pwa-modal-install-btn" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Install App</button>`
          : `<button type="button" data-pwa-dismiss class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Got it</button>`
      }
    </div>
  `;

  document.body.appendChild(dialog);

  const closeDialog = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };

  dialog.querySelectorAll('[data-pwa-dismiss]').forEach((btn) => {
    btn.addEventListener('click', closeDialog);
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog();
  });

  dialog.querySelector('#pwa-modal-install-btn')?.addEventListener('click', async () => {
    closeDialog();
    await triggerInstall();
  });

  dialog.showModal();
}

function maybeTriggerPwaReminderOnLogin() {
  if (!authState.user || isPwaInstalled()) return;
  if (sessionStorage.getItem(PWA_SESSION_KEY)) return;

  sessionStorage.setItem(PWA_SESSION_KEY, '1');
  const state = getPwaReminderState();
  const nextCount = (state.loginCount || 0) + 1;
  savePwaReminderState({ ...state, loginCount: nextCount });

  const isFirstLogin = nextCount === 1 && !state.lastShownAt;
  const isPeriodicDue =
    nextCount > 1 &&
    nextCount % REMINDER_LOGIN_INTERVAL === 0 &&
    Date.now() - (state.lastShownAt || 0) >= REMINDER_COOLDOWN_MS;

  if (!isFirstLogin && !isPeriodicDue) return;

  pendingInstallReminder = true;
  if (deferredInstallPrompt || isIosSafari()) {
    setTimeout(showPwaInstallModal, 600);
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (pendingInstallReminder && authState.user && !isPwaInstalled()) {
    setTimeout(showPwaInstallModal, 400);
  }
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  pendingInstallReminder = false;
  localStorage.setItem(PWA_INSTALLED_KEY, '1');
  document.getElementById('pwa-install-dialog')?.remove();
  showToast('CDS Report app installed.');
});

async function triggerInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
}

const NAV_ICONS = {
  dashboard:
    '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  members:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  monthlyDues:
    '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  customDues:
    '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  payments:
    '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
  reports:
    '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  governance:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  platform:
    '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
  analytics: '<path d="M4 20V10M12 20V4M20 20v-6"/><path d="M3 20h18"/>',
  lookup:
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><circle cx="11.5" cy="14.5" r="2.5"/><path d="M13.3 16.3 15 18"/>',
};

function renderNavIcon(iconKey) {
  const paths = NAV_ICONS[iconKey] || '';
  return `<svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const AI_ASSIST_ROLES = [
  'admin',
  'president',
  'vice_president',
  'secretary',
  'treasurer',
  'payment_recorder',
];

const NAV_ITEMS = [
  { route: '#/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { route: '#/members', label: 'Members', icon: 'members' },
  { route: '#/monthly-dues', label: 'Monthly Dues', icon: 'monthlyDues' },
  { route: '#/custom-dues', label: 'Custom Dues', icon: 'customDues' },
  { route: '#/payments', label: 'Payments', icon: 'payments' },
  { route: '#/reports', label: 'Reports', icon: 'reports' },
  { route: '#/governance', label: 'Leadership & Admin', icon: 'governance' },
  { route: '#/platform', label: 'Platform Admin', icon: 'platform', platformAdminOnly: true },
  { route: '#/platform-analytics', label: 'Analytics', icon: 'analytics', platformAdminOnly: true },
  { route: '#/lookup', label: 'Check Report', icon: 'lookup' },
];

function getRoute() {
  const hash = window.location.hash;
  const search = window.location.search;
  if (
    search.includes('view=set-password') ||
    hash.includes('type=invite') ||
    hash.includes('type=recovery') ||
    hash.startsWith('#/set-password')
  ) {
    return '#/set-password';
  }
  if (
    !hash ||
    hash === '#' ||
    hash === '#/' ||
    hash.startsWith('#access_token=') ||
    hash.startsWith('#error=')
  ) {
    return authState.user ? '#/dashboard' : '#/';
  }
  return hash.split('?')[0];
}

const SIDEBAR_COLLAPSED_KEY = 'cds_sidebar_collapsed';

function isSidebarCollapsed() {
  return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
}

function renderShell(route, group) {
  const collapsed = isSidebarCollapsed();
  const allowedNav = NAV_ITEMS.filter((item) => {
    if (item.platformAdminOnly) return Boolean(authState.profile?.isPlatformAdmin);
    if (item.roles) return Boolean(group && item.roles.includes(group.role));
    return true;
  });

  const userName = authState.profile?.fullName || authState.user?.email || 'Administrator';
  const userEmail = authState.user?.email || '';
  const isReadOnly = ['viewer', 'pro'].includes(group?.role);
  const userRole = group?.role
    ? isReadOnly
      ? `${group.role} (read-only)`
      : group.role.replace(/_/g, ' ')
    : authState.profile?.isPlatformAdmin
      ? 'Platform Admin'
      : 'Member';
  const userGroup = group?.groupName || 'No active group';
  const initials =
    userName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || 'U';

  app.innerHTML = `
    <div class="min-h-screen bg-slate-50 lg:flex">
      <aside id="sidebar" class="hidden ${collapsed ? 'w-16' : 'w-64'} shrink-0 border-r border-slate-200 bg-white transition-all duration-200 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto">
        <div id="sidebar-header" class="flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4'} border-b border-slate-200 py-4">
          <div id="sidebar-brand" class="${collapsed ? 'hidden' : 'min-w-0'}">
            <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">CDS Manager</p>
            <p class="mt-0.5 text-sm font-bold text-slate-900 truncate">${escapeHtml(authState.profile?.fullName || authState.user?.email || 'Administrator')}</p>
          </div>
          <button
            id="sidebar-collapse-btn"
            type="button"
            aria-label="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}"
            aria-expanded="${String(!collapsed)}"
            title="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}"
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
          >
            <svg id="sidebar-icon-collapse" class="${collapsed ? 'hidden' : ''} h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect width="18" height="18" x="3" y="3" rx="2"/>
              <path d="M9 3v18"/>
              <path d="m16 15-3-3 3-3"/>
            </svg>
            <svg id="sidebar-icon-expand" class="${collapsed ? '' : 'hidden'} h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect width="18" height="18" x="3" y="3" rx="2"/>
              <path d="M9 3v18"/>
              <path d="m14 9 3 3-3 3"/>
            </svg>
          </button>
        </div>

        ${
          authState.groups.length > 0
            ? `
          <div id="sidebar-group-wrap" class="${collapsed ? 'hidden' : ''} border-b border-slate-200 px-4 py-3">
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
                <a href="${item.route}" title="${escapeHtml(item.label)}" aria-label="${escapeHtml(item.label)}" class="sidebar-nav-link flex items-center ${collapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'} rounded-lg text-sm font-bold ${active ? 'bg-teal-50 text-teal-800' : 'text-slate-700 hover:bg-slate-100'}">
                  ${renderNavIcon(item.icon)}
                  <span class="sidebar-nav-label ${collapsed ? 'hidden' : ''}">${escapeHtml(item.label)}</span>
                </a>
              `;
            })
            .join('')}
        </nav>
      </aside>

      <div class="flex-1 min-w-0">
        <header class="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 lg:px-8">
          <div class="min-w-0">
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

            <button
              id="profile-btn"
              type="button"
              aria-label="Account profile"
              aria-expanded="false"
              aria-controls="profile-popover"
              class="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white ring-2 ring-teal-100 hover:bg-teal-800 transition"
            >
              ${escapeHtml(initials)}
            </button>

            <button
              id="mobile-menu-btn"
              type="button"
              aria-label="Open navigation menu"
              aria-expanded="false"
              aria-controls="mobile-nav"
              class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition lg:hidden"
            >
              <svg id="mobile-menu-icon-open" class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="4" x2="20" y1="6" y2="6" />
                <line x1="4" x2="20" y1="12" y2="12" />
                <line x1="4" x2="20" y1="18" y2="18" />
              </svg>
              <svg id="mobile-menu-icon-close" class="hidden h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>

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
              <button id="popover-logout-btn" type="button" class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                Sign Out
              </button>
            </div>
          </div>

          <nav id="mobile-nav" aria-label="Mobile navigation" class="hidden absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-slate-200 bg-white p-3 shadow-lg space-y-1 lg:hidden">
            ${allowedNav
              .map(
                (item) =>
                  `<a href="${item.route}" class="block rounded-lg px-3 py-2 text-sm font-medium ${route === item.route ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-700 hover:bg-slate-100'}">${escapeHtml(item.label)}</a>`
              )
              .join('')}
          </nav>
        </header>

        ${
          isReadOnly
            ? `
        <div role="status" class="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 lg:px-8">
          <span class="font-semibold">Read-only access.</span>
          You can view this group's members, dues, and payments, but you cannot make changes. An admin can revoke this access from Leadership &amp; Admin.
        </div>
        `
            : ''
        }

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
              ${
                isReadOnly
                  ? ''
                  : `
              <button
                id="mobile-fab-btn"
                type="button"
                aria-label="Quick actions"
                class="-mt-5 flex h-13 w-13 items-center justify-center rounded-full bg-teal-700 text-white shadow-lg ring-4 ring-white hover:bg-teal-800 active:scale-95 transition-transform"
              >
                <svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 5v14M5 12h14" />
                </svg>
              </button>`
              }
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

      ${
        group && AI_ASSIST_ROLES.includes(group.role) && route !== '#/ai-assist'
          ? `
        <a
          id="floating-ai-chat"
          href="#/ai-assist"
          aria-label="Open AI Assist chat"
          title="Open AI Assist chat"
          class="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 inline-flex h-9 w-9 items-center justify-center rounded-full bg-teal-700 text-white shadow-xl ring-4 ring-white/80 transition-transform hover:bg-teal-800 active:scale-95 lg:bottom-6 lg:right-6"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 6V2H8"/>
            <path d="m8 18-4 4V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2Z"/>
            <path d="M2 12h2"/>
            <path d="M9 11v2"/>
            <path d="M15 11v2"/>
            <path d="M20 12h2"/>
          </svg>
        </a>
      `
          : ''
      }
    </div>
  `;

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

  const handleLogout = async (event) => {
    const logoutBtn = event?.currentTarget;
    if (logoutBtn?.disabled) return;

    // Show the signing-out state immediately, before the async sign-out runs.
    if (logoutBtn) {
      logoutBtn.disabled = true;
      logoutBtn.setAttribute('aria-busy', 'true');
      logoutBtn.classList.add('cursor-wait', 'opacity-70');
      logoutBtn.innerHTML = `
        <span class="inline-flex items-center justify-center gap-2">
          <svg class="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" opacity="0.25" />
            <path d="M22 12a10 10 0 0 0-10-10v3a7 7 0 0 1 7 7h3Z" fill="currentColor" />
          </svg>
          Signing out...
        </span>
      `;
    }

    sessionStorage.removeItem(PWA_SESSION_KEY);
    try {
      await signOut();
      window.location.hash = '#/login';
    } catch {
      // Sign-out failed; restore the button so the user can retry.
      if (logoutBtn) {
        logoutBtn.disabled = false;
        logoutBtn.removeAttribute('aria-busy');
        logoutBtn.classList.remove('cursor-wait', 'opacity-70');
        logoutBtn.textContent = 'Sign Out';
      }
      showToast('Could not sign out. Please try again.', 'error');
    }
  };
  app.querySelector('#popover-logout-btn')?.addEventListener('click', handleLogout);

  const profilePopover = app.querySelector('#profile-popover');
  const profileBtn = app.querySelector('#profile-btn');
  const mobileBtn = app.querySelector('#mobile-menu-btn');
  const mobileNav = app.querySelector('#mobile-nav');
  const mobileIconOpen = app.querySelector('#mobile-menu-icon-open');
  const mobileIconClose = app.querySelector('#mobile-menu-icon-close');

  const closeMobileNav = () => {
    if (!mobileNav || mobileNav.classList.contains('hidden')) return;
    mobileNav.classList.add('hidden');
    mobileBtn?.setAttribute('aria-expanded', 'false');
    mobileBtn?.setAttribute('aria-label', 'Open navigation menu');
    mobileIconOpen?.classList.remove('hidden');
    mobileIconClose?.classList.add('hidden');
  };

  const closeProfilePopover = () => {
    if (!profilePopover || profilePopover.classList.contains('hidden')) return;
    profilePopover.classList.add('hidden');
    profileBtn?.setAttribute('aria-expanded', 'false');
  };

  const toggleProfilePopover = (e) => {
    e.stopPropagation();
    if (!profilePopover) return;
    closeMobileNav();
    const isHidden = profilePopover.classList.toggle('hidden');
    profileBtn?.setAttribute('aria-expanded', String(!isHidden));
  };
  profileBtn?.addEventListener('click', toggleProfilePopover);
  profilePopover?.addEventListener('click', (e) => e.stopPropagation());

  if (mobileBtn && mobileNav) {
    mobileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeProfilePopover();
      const hidden = mobileNav.classList.toggle('hidden');
      mobileBtn.setAttribute('aria-expanded', String(!hidden));
      mobileBtn.setAttribute(
        'aria-label',
        hidden ? 'Open navigation menu' : 'Close navigation menu'
      );
      mobileIconOpen?.classList.toggle('hidden', !hidden);
      mobileIconClose?.classList.toggle('hidden', hidden);
    });
    mobileNav.addEventListener('click', (e) => e.stopPropagation());
    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeMobileNav);
    });
  }

  document.addEventListener(
    'click',
    () => {
      closeProfilePopover();
      closeMobileNav();
    },
    { once: false }
  );

  const sidebarEl = app.querySelector('#sidebar');
  const sidebarHeader = app.querySelector('#sidebar-header');
  const sidebarBrand = app.querySelector('#sidebar-brand');
  const sidebarGroupWrap = app.querySelector('#sidebar-group-wrap');
  const sidebarCollapseBtn = app.querySelector('#sidebar-collapse-btn');
  const sidebarIconCollapse = app.querySelector('#sidebar-icon-collapse');
  const sidebarIconExpand = app.querySelector('#sidebar-icon-expand');

  sidebarCollapseBtn?.addEventListener('click', () => {
    const nextCollapsed = !isSidebarCollapsed();
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, nextCollapsed ? '1' : '0');

    sidebarEl?.classList.toggle('w-16', nextCollapsed);
    sidebarEl?.classList.toggle('w-64', !nextCollapsed);

    sidebarHeader?.classList.toggle('justify-center', nextCollapsed);
    sidebarHeader?.classList.toggle('px-2', nextCollapsed);
    sidebarHeader?.classList.toggle('justify-between', !nextCollapsed);
    sidebarHeader?.classList.toggle('gap-2', !nextCollapsed);
    sidebarHeader?.classList.toggle('px-4', !nextCollapsed);

    sidebarBrand?.classList.toggle('hidden', nextCollapsed);
    sidebarBrand?.classList.toggle('min-w-0', !nextCollapsed);
    sidebarGroupWrap?.classList.toggle('hidden', nextCollapsed);

    sidebarCollapseBtn.setAttribute('aria-expanded', String(!nextCollapsed));
    sidebarCollapseBtn.setAttribute(
      'aria-label',
      nextCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
    );
    sidebarCollapseBtn.setAttribute('title', nextCollapsed ? 'Expand sidebar' : 'Collapse sidebar');
    sidebarIconCollapse?.classList.toggle('hidden', nextCollapsed);
    sidebarIconExpand?.classList.toggle('hidden', !nextCollapsed);

    app.querySelectorAll('.sidebar-nav-link').forEach((link) => {
      link.classList.toggle('justify-center', nextCollapsed);
      link.classList.toggle('px-2', nextCollapsed);
      link.classList.toggle('py-2.5', nextCollapsed);
      link.classList.toggle('gap-2.5', !nextCollapsed);
      link.classList.toggle('px-3', !nextCollapsed);
      link.classList.toggle('py-2', !nextCollapsed);
    });
    app.querySelectorAll('.sidebar-nav-label').forEach((label) => {
      label.classList.toggle('hidden', nextCollapsed);
    });
  });

  const fabBtn = app.querySelector('#mobile-fab-btn');
  if (fabBtn && group) {
    fabBtn.addEventListener('click', () => {
      openQuickActionsSheet(group, renderApp);
    });
  }

  return app.querySelector('#view-content');
}

let lastRenderedKey = null;

async function renderApp() {
  if (!authState.initialized) {
    app.innerHTML = renderLoading('Initializing session...');
    return;
  }

  const route = getRoute();
  const selectedGroup = getSelectedGroup();
  const nextKey = [
    route,
    window.location.search,
    authState.user?.id || '',
    selectedGroup?.groupId || '',
    selectedGroup?.role || '',
    authState.groups.length,
    authState.contextLoading ? '1' : '0',
    authState.needsPasswordSetup ? '1' : '0',
    authState.error || '',
  ].join('|');

  if (nextKey === lastRenderedKey) {
    return;
  }
  lastRenderedKey = nextKey;

  if (route === '#/') {
    renderLandingView(app);
    return;
  }

  if (['#/about', '#/contact', '#/report-problem', '#/privacy', '#/terms'].includes(route)) {
    renderPublicInfoView(app, route);
    return;
  }

  if (route === '#/lookup' && !authState.user) {
    renderPublicLookupView(app);
    return;
  }

  if (route === '#/set-password' || authState.needsPasswordSetup) {
    renderSetPasswordView(app);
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
  maybeTriggerPwaReminderOnLogin();

  if (route === '#/lookup') {
    renderPublicLookupView(content, { embedded: true });
    return;
  }

  if (route === '#/platform') {
    if (!authState.profile?.isPlatformAdmin) {
      window.location.hash = '#/dashboard';
      return;
    }
    await renderPlatformView(content);
    return;
  }

  if (route === '#/platform-analytics') {
    if (!authState.profile?.isPlatformAdmin) {
      window.location.hash = '#/dashboard';
      return;
    }
    await renderAnalyticsView(content);
    return;
  }

  if (!group) {
    if (authState.contextLoading) {
      content.innerHTML = renderLoading('Loading your CDS workspace...', 'dashboard');
      return;
    }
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
      window.location.hash = '#/ai-assist';
      break;
    case '#/ai-assist':
      if (!AI_ASSIST_ROLES.includes(group.role)) {
        window.location.hash = '#/dashboard';
        return;
      }
      renderAiAssistView(content, group);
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
