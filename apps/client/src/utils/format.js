export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatNaira(amount) {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₦0.00';
  return `₦${num.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNetDue(amountDue, amountWaived) {
  const due = Number(amountDue ?? 0);
  const waived = Number(amountWaived ?? 0);
  const net = Number.isFinite(due) && Number.isFinite(waived) ? Math.max(0, due - waived) : 0;
  return formatNaira(net);
}

export function formatDate(value) {
  if (!value) return '—';
  const str = String(value).slice(0, 10);
  return str;
}

export function formatMonthLabel(billingPeriod, monthStyle = 'short') {
  if (!billingPeriod) return '—';
  const [year, month] = String(billingPeriod).split('-');
  if (!year || !month) return billingPeriod;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return date.toLocaleDateString('en-NG', { month: monthStyle, year: 'numeric', timeZone: 'UTC' });
}

export function statusBadge(status, { compact = false } = {}) {
  const map = {
    active: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    cleared: 'bg-teal-50 text-teal-700 ring-teal-600/20',
    not_cleared: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    partially_paid: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    unpaid: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    waived: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    relocated: 'bg-slate-100 text-slate-700 ring-slate-500/20',
    completed: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
    inactive: 'bg-slate-100 text-slate-600 ring-slate-500/20',
    withdrawn: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  };
  const cls = map[status] || 'bg-slate-100 text-slate-700 ring-slate-500/20';
  const labelMap = {
    completed: 'passed out',
  };
  const label = labelMap[status] || String(status || 'unknown').replace(/_/g, ' ');
  const sizeCls = compact ? 'px-1.5 py-0 text-[10px] leading-4' : 'px-2.5 py-0.5 text-xs';
  return `<span class="inline-flex items-center rounded-full ${sizeCls} font-medium capitalize ring-1 ring-inset ${cls}">${escapeHtml(label)}</span>`;
}

export function formatPaymentMethod(method) {
  const map = {
    bank_transfer: 'Transfer',
    cash: 'Cash',
    pos: 'POS',
  };
  return map[method] || String(method || '—').replace(/_/g, ' ');
}

export function normalizeFullName(name) {
  if (typeof name !== 'string') return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(?:^|[\s'-])\p{L}/gu, (ch) => ch.toUpperCase());
}

export function normalizeCallUpNumber(callUpNumber) {
  if (typeof callUpNumber !== 'string') return '';
  return callUpNumber.trim().toUpperCase();
}

export const MEMBER_BATCHES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// The State Code encodes the batch letter (AB/26A/0556 -> A) and sometimes
// the stream digit too (AB/26B1/0552 -> B1). The stream is otherwise
// captured manually at registration.
export function parseStateCodeBatchInfo(stateCode) {
  const match = /^[A-Z]{2}\/\d{2}([A-Z])(\d)?\//i.exec(String(stateCode || '').trim());
  if (!match) return { letter: null, stream: null };
  return { letter: match[1].toUpperCase(), stream: match[2] || null };
}

// Options for a batch <select>. The placeholder option (empty value) covers
// both "Select batch" and filter placeholders like "All batches".
export function batchOptionsHtml({ placeholder = 'Select batch', selected = '' } = {}) {
  const placeholderOption = `<option value=""${selected ? '' : ' selected'}>${escapeHtml(placeholder)}</option>`;
  const options = MEMBER_BATCHES.map(
    (batch) =>
      `<option value="${batch}"${batch === selected ? ' selected' : ''}>Batch ${batch}</option>`
  ).join('');
  return placeholderOption + options;
}

// Restricts a batch <select> to the batch letter encoded in the given State
// Code (disabling other letters' options) and pre-selects the stream when
// the code contains it. With no parseable letter, all options are enabled.
export function syncBatchSelect(select, stateCodeValue) {
  if (!select) return;
  const { letter, stream } = parseStateCodeBatchInfo(stateCodeValue);
  [...select.options].forEach((option) => {
    if (!option.value) return;
    option.disabled = Boolean(letter && !option.value.startsWith(letter));
  });
  const derived = letter && stream ? `${letter}${stream}` : null;
  if (derived && MEMBER_BATCHES.includes(derived)) {
    select.value = derived;
  } else if (select.selectedOptions[0]?.disabled) {
    select.value = '';
  }
}

export function attachAutoCapitalize(input, mode = 'words') {
  if (!input) return;
  input.setAttribute('autocapitalize', mode === 'upper' ? 'characters' : 'words');
  input.addEventListener('input', () => {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const formatted =
      mode === 'upper'
        ? input.value.toUpperCase()
        : input.value.toLowerCase().replace(/(?:^|[\s'-])\p{L}/gu, (ch) => ch.toUpperCase());
    if (formatted !== input.value) {
      input.value = formatted;
      if (start !== null && end !== null) {
        input.setSelectionRange(start, end);
      }
    }
  });
}
