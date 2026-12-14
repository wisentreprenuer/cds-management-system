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

function renderSkeletonKpiGrid(count = 4, gridCols = 'sm:grid-cols-2 xl:grid-cols-4') {
  return `
    <div class="grid gap-4 ${gridCols}">
      ${Array.from({ length: count })
        .map(
          () => `
        <div class="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <div class="h-3 w-28 rounded bg-slate-200"></div>
          <div class="h-7 w-36 rounded bg-slate-200"></div>
          <div class="h-3 w-24 rounded bg-slate-100"></div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function renderSkeletonTable(rows = 5) {
  return `
    <div class="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      <div class="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
        <div class="h-4 w-44 rounded bg-slate-200"></div>
        <div class="h-3 w-20 rounded bg-slate-100"></div>
      </div>
      <div class="divide-y divide-slate-100 px-6 py-2">
        ${Array.from({ length: rows })
          .map(
            () => `
          <div class="py-3.5 grid grid-cols-4 gap-4 items-center">
            <div class="h-3.5 w-24 rounded bg-slate-200"></div>
            <div class="h-3.5 w-32 rounded bg-slate-100"></div>
            <div class="h-3.5 w-20 rounded bg-slate-100"></div>
            <div class="h-5 w-16 rounded-full bg-slate-200 justify-self-end"></div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderLoading(label = 'Loading...', variant = 'default') {
  let body = '';

  if (variant === 'dashboard') {
    body = `
      <div class="space-y-6">
        <div class="flex items-center justify-between">
          <div class="space-y-2">
            <div class="h-6 w-48 rounded bg-slate-200"></div>
            <div class="h-3.5 w-72 rounded bg-slate-100"></div>
          </div>
          <div class="h-9 w-32 rounded-lg bg-slate-200"></div>
        </div>
        ${renderSkeletonKpiGrid(4)}
        ${renderSkeletonTable(5)}
      </div>
    `;
  } else if (variant === 'detail') {
    body = `
      <div class="space-y-6">
        <div class="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
          <div class="h-6 w-56 rounded bg-slate-200"></div>
          <div class="h-3.5 w-80 rounded bg-slate-100"></div>
        </div>
        ${renderSkeletonKpiGrid(3, 'sm:grid-cols-3')}
        ${renderSkeletonTable(4)}
      </div>
    `;
  } else {
    body = renderSkeletonTable(5);
  }

  return `
    <div class="animate-pulse" role="status" aria-busy="true">
      <span class="sr-only">${escapeHtml(label)}</span>
      ${body}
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

export function renderKpiCard({
  label,
  value,
  hint = '',
  accent = 'text-slate-900',
  tier = 'default',
}) {
  const tierClasses =
    tier === 'primary'
      ? 'border-2 shadow-sm'
      : tier === 'muted'
        ? 'border-slate-200/80 bg-slate-100/80 shadow-none'
        : 'border-slate-200 bg-white shadow-xs';

  const cardBg =
    tier === 'primary'
      ? accent.includes('emerald')
        ? 'border-emerald-200 bg-emerald-50/40'
        : accent.includes('rose')
          ? 'border-rose-200 bg-rose-50/40'
          : 'border-teal-200 bg-teal-50/30'
      : tierClasses;

  const labelClass =
    tier === 'muted' ? 'text-slate-400' : tier === 'primary' ? 'text-slate-600' : 'text-slate-500';
  const valueClass =
    tier === 'primary'
      ? `mt-2 text-3xl font-bold tracking-tight ${accent}`
      : tier === 'muted'
        ? 'mt-2 text-xl font-medium text-slate-500'
        : `mt-2 text-2xl font-semibold ${accent}`;
  const hintClass = tier === 'muted' ? 'text-slate-400' : 'text-slate-500';

  return `
    <div class="h-full rounded-xl border p-5 ${cardBg}">
      <p class="text-xs font-medium uppercase tracking-wide ${labelClass}">${escapeHtml(label)}</p>
      <p class="${valueClass}">${escapeHtml(value)}</p>
      ${hint ? `<p class="mt-1 text-xs ${hintClass}">${escapeHtml(hint)}</p>` : ''}
    </div>
  `;
}
