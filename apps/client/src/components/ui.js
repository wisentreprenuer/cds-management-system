import { escapeHtml } from '../utils/format.js';

export function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    container.className = 'fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm';
    document.body.appendChild(container);
  }

  const palette =
    type === 'error'
      ? 'bg-rose-700 text-white'
      : type === 'warning'
        ? 'bg-amber-600 text-white'
        : 'bg-teal-700 text-white';

  const toast = document.createElement('div');
  toast.className = `rounded-lg px-4 py-3 text-sm font-medium shadow-lg transition-opacity ${palette}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('opacity-0');
    setTimeout(() => toast.remove(), 250);
  }, 4000);
}

export function renderLoading(label = 'Loading...') {
  return `
    <div class="flex items-center justify-center py-12 text-slate-500" role="status">
      <svg class="mr-2.5 h-5 w-5 animate-spin text-teal-700" viewBox="0 0 24 24" fill="none">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
      </svg>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

export function renderError(message) {
  return `
    <div class="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
      <p class="font-semibold">Error</p>
      <p class="mt-1">${escapeHtml(message)}</p>
    </div>
  `;
}

export function renderEmpty(title, subtitle = '') {
  return `
    <div class="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
      <p class="text-sm font-medium text-slate-700">${escapeHtml(title)}</p>
      ${subtitle ? `<p class="mt-1 text-xs text-slate-500">${escapeHtml(subtitle)}</p>` : ''}
    </div>
  `;
}

export function renderKpiCard({ label, value, hint = '', accent = 'text-slate-900' }) {
  return `
    <div class="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <p class="text-xs font-medium uppercase tracking-wide text-slate-500">${escapeHtml(label)}</p>
      <p class="mt-2 text-2xl font-bold ${accent}">${escapeHtml(value)}</p>
      ${hint ? `<p class="mt-1 text-xs text-slate-500">${escapeHtml(hint)}</p>` : ''}
    </div>
  `;
}
