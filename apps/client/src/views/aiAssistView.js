import { api } from '../api/client.js';
import { escapeHtml, formatNaira } from '../utils/format.js';
import { showToast } from '../components/ui.js';

export function renderAiAssistView(container, group) {
  const canRegister = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);

  // Role-accurate capability description: only promise what this member's
  // role can actually execute here, plus the data questions every AI role
  // can ask. (Roles are singular, so register/record never co-occur.)
  const capabilityPhrases = [];
  if (canRegister) capabilityPhrases.push('register new members');
  if (canRecord) capabilityPhrases.push('record payments');
  if (canRecord) capabilityPhrases.push('waive dues or mark them unpaid');
  capabilityPhrases.push('answer questions about this group using live data');
  const capabilityText =
    capabilityPhrases.length > 1
      ? `I can ${capabilityPhrases.slice(0, -1).join(', ')}, and ${capabilityPhrases[capabilityPhrases.length - 1]}.`
      : `I can ${capabilityPhrases[0]}.`;

  const EXAMPLES = {
    question: 'How many members have not passed out in this group?',
    members:
      'Register these members (all joined 2026-04-01, passing out 2027-03-31):\n' +
      '1. Adaobi Okafor | State Code: AB/26A/1101 | Call-up: NYSC/ABJ/2026/110011 | Phone: 08011112222\n' +
      '2. Tunde Balogun | State Code: AB/26A/1102 | Call-up: NYSC/ABJ/2026/110022 | Phone: 08033334444',
    payments:
      'AB/26A/4223 paid January and February 2026 via bank transfer.\n' +
      'AB/26A/0556 paid January 2026 via cash.',
    waive: 'Waive April 2026 dues for AB/26A/4223',
  };

  const STORAGE_KEY = `cds_ai_chat_${group.groupId}`;
  const MAX_STORED_MESSAGES = 100;

  function loadMessages() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim()
      );
    } catch {
      return [];
    }
  }

  function persistMessages() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
    } catch {
      // Storage unavailable/full — chat still works in-memory for this page.
    }
  }

  let messages = loadMessages();
  let isSending = false;

  container.innerHTML = `
    <div class="mx-auto w-full max-w-3xl">
      <div class="flex items-start justify-end gap-3 px-1">
        <button
          id="ai-clear-chat-btn"
          type="button"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New chat
        </button>
      </div>

      <section class="flex flex-col" aria-label="AI Assist chat">
        <div
          id="ai-chat-thread"
          class="max-h-[680px] min-h-[320px] flex-1 space-y-6 overflow-y-auto px-1 py-6"
          style="height: calc(100dvh - 320px);"
          aria-live="polite"
          aria-label="Chat messages"
        ></div>

        <form id="ai-chat-form" class="px-1 pb-1 pt-2">
          <div class="rounded-[28px] border border-slate-300 bg-white px-3 pb-2 pt-3 shadow-[0_2px_16px_rgba(0,0,0,0.08)] transition focus-within:border-slate-400">
            <div class="flex items-end gap-2">
              <textarea
                id="ai-chat-input"
                rows="1"
                placeholder="${
                  canRegister && !canRecord
                    ? 'Ask a question, or describe members to register…'
                    : 'Ask a question, or describe a payment to record…'
                }"
                class="max-h-40 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-slate-900 outline-none [scrollbar-width:none] placeholder:text-slate-400 [&::-webkit-scrollbar]:hidden"
                aria-label="Chat message"
              ></textarea>
              <button
                id="ai-chat-send-btn"
                type="submit"
                disabled
                class="mb-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                aria-label="Send message"
              >
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 19V5M5 12l7-7 7 7" />
                </svg>
              </button>
            </div>
            ${
              canRecord
                ? `<div class="mt-1 flex items-center gap-1.5 px-1">
                    <button id="ai-example-payments-btn" type="button" title="Insert a payment recording example" class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100">
                      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 12h.01M18 12h.01" /></svg>
                      <span class="hidden sm:inline">Payment example</span>
                    </button>
                  </div>`
                : ''
            }
          </div>
          <p class="mt-2.5 px-2 text-center text-[11px] leading-relaxed text-slate-400">
            AI Assist can make mistakes. Executed actions appear as cards in the chat — review them, and reverse any from there.
          </p>
        </form>
      </section>
    </div>
  `;

  const thread = container.querySelector('#ai-chat-thread');
  const form = container.querySelector('#ai-chat-form');
  const input = container.querySelector('#ai-chat-input');
  const sendBtn = container.querySelector('#ai-chat-send-btn');
  const clearBtn = container.querySelector('#ai-clear-chat-btn');

  const CHIP_ICONS = {
    question:
      '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" /></svg>',
    members:
      '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></svg>',
    payments:
      '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 12h.01M18 12h.01" /></svg>',
    waive:
      '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1Z" /><path d="M4 22v-7" /></svg>',
  };

  function welcomeHtml() {
    const chips = [
      { key: 'question', label: 'How many members have not passed out?' },
      ...(canRegister ? [{ key: 'members', label: 'Example: register members' }] : []),
      ...(canRecord ? [{ key: 'payments', label: 'Example: record payments' }] : []),
      ...(canRecord ? [{ key: 'waive', label: 'Example: waive dues' }] : []),
    ];

    return `
      <div class="flex h-full flex-col items-center justify-center px-4 py-8 text-center">
        <div class="text-slate-900">
          <svg class="h-9 w-9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3l1.7 4.6L18 9.2l-4.3 1.6L12 15.4l-1.7-4.6L6 9.2l4.3-1.6L12 3Z" />
            <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
            <path d="M5 16l.6 1.6L7.2 18.2l-1.6.6L5 20.4l-.6-1.6L2.8 18.2l1.6-.6L5 16Z" />
          </svg>
        </div>
        <h3 class="mt-4 text-2xl font-semibold tracking-tight text-slate-900">What can I help with?</h3>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-slate-500">
          ${escapeHtml(capabilityText)}
          ${canRecord ? 'For example: <span class="font-medium text-slate-700">“AB/26A/4223 paid Jan and Feb 2026 via bank transfer”</span>.' : ''}
        </p>
        <div class="mt-6 flex flex-wrap items-center justify-center gap-2">
          ${chips
            .map(
              (chip) => `
            <button
              type="button"
              data-example="${escapeHtml(chip.key)}"
              class="ai-example-chip inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 transition hover:bg-slate-100"
            >
              <span class="text-teal-700">${CHIP_ICONS[chip.key] || ''}</span>
              ${escapeHtml(chip.label)}
            </button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function typingHtml() {
    return `
      <div class="flex items-center gap-1.5 px-1 py-2" data-typing-indicator aria-label="AI is typing">
        <span class="h-2 w-2 animate-bounce rounded-full bg-slate-400" style="animation-delay: 0ms"></span>
        <span class="h-2 w-2 animate-bounce rounded-full bg-slate-400" style="animation-delay: 150ms"></span>
        <span class="h-2 w-2 animate-bounce rounded-full bg-slate-400" style="animation-delay: 300ms"></span>
      </div>
    `;
  }

  const COPY_ICON =
    '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>';
  const CHECK_ICON =
    '<svg class="h-4 w-4 text-emerald-600" style="animation: copy-pop 0.18s ease-out" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>';

  function copyButtonHtml(idx) {
    return `
      <button
        type="button"
        class="ai-copy-btn rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        data-copy-idx="${idx}"
        aria-label="Copy message"
        title="Copy"
      >
        ${COPY_ICON}
      </button>`;
  }

  function messageHtml(message, idx) {
    if (message.role === 'user') {
      return `
        <div class="flex flex-col items-end">
          <div class="max-w-[80%] whitespace-pre-wrap break-words rounded-3xl bg-slate-100 px-4 py-2.5 text-[15px] leading-relaxed text-slate-900 sm:max-w-[70%]">${escapeHtml(message.content)}</div>
          <div class="mt-0.5 flex items-center gap-1">${copyButtonHtml(idx)}</div>
        </div>
      `;
    }

    return `
      <div class="min-w-0">
        <div class="whitespace-pre-wrap break-words text-[15px] leading-relaxed ${message.error ? 'text-rose-700' : 'text-slate-900'}">${escapeHtml(message.content)}</div>
        ${message.result?.items?.length ? `<div class="mt-3 w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">${buildResultCards(message.result, idx)}</div>` : ''}
        ${message.error ? '' : `<div class="mt-1 flex items-center gap-1">${copyButtonHtml(idx)}</div>`}
      </div>
    `;
  }

  function renderThread() {
    thread.innerHTML = messages.length
      ? messages.map((m, idx) => messageHtml(m, idx)).join('') + (isSending ? typingHtml() : '')
      : welcomeHtml();
    thread.scrollTop = thread.scrollHeight;
    clearBtn.disabled = !messages.length || isSending;
  }

  function updateComposerState() {
    sendBtn.disabled = isSending || !input.value.trim();
  }

  function autoGrowInput() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }

  function fillComposer(text) {
    input.value = text;
    autoGrowInput();
    updateComposerState();
    input.focus();
  }

  async function sendMessage(text) {
    const content = String(text || '').trim();
    if (!content || isSending) return;

    messages.push({ role: 'user', content, at: Date.now() });
    persistMessages();
    isSending = true;
    renderThread();
    updateComposerState();

    try {
      const history = messages
        .filter((m) => !m.error)
        .slice(-20)
        .map((m) => ({ role: m.role, content: m.content }));
      const res = await api.aiAssistChat(group.groupId, {
        messages: history,
        paymentMethod: 'bank_transfer',
      });
      messages.push({
        role: 'assistant',
        content: res.data?.reply || res.message || 'Done.',
        at: Date.now(),
        result: res.data?.summary ? res.data : null,
      });
    } catch (error) {
      messages.push({
        role: 'assistant',
        content: `Sorry, I couldn't complete that request. ${error.message}`,
        at: Date.now(),
        error: true,
      });
    } finally {
      isSending = false;
      messages = messages.slice(-MAX_STORED_MESSAGES);
      persistMessages();
      renderThread();
      updateComposerState();
      input.focus();
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value;
    input.value = '';
    autoGrowInput();
    await sendMessage(text);
  });

  input.addEventListener('input', () => {
    autoGrowInput();
    updateComposerState();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  clearBtn.addEventListener('click', () => {
    if (isSending) return;
    messages = [];
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors — in-memory state is already cleared.
    }
    renderThread();
    input.focus();
  });

  // The example button inside the composer inserts a sample prompt for review.
  container.querySelector('#ai-example-payments-btn')?.addEventListener('click', () => {
    fillComposer(EXAMPLES.payments);
  });

  // Suggestion chips (welcome screen), Copy buttons, and Reverse buttons
  // (result cards) all live inside the thread — handle clicks via delegation.
  thread.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('.ai-copy-btn');
    if (copyBtn) {
      if (copyBtn.dataset.copied === 'true') return;
      const message = messages[Number(copyBtn.dataset.copyIdx)];
      if (message) {
        try {
          await navigator.clipboard.writeText(message.content);
        } catch {
          showToast('Could not copy message.', 'error');
          return;
        }
        // No toast on success: morph the copy icon into a check mark for
        // exactly 1 second, then morph back.
        copyBtn.dataset.copied = 'true';
        copyBtn.innerHTML = CHECK_ICON;
        setTimeout(() => {
          copyBtn.innerHTML = COPY_ICON;
          delete copyBtn.dataset.copied;
        }, 1000);
      }
      return;
    }

    const chip = e.target.closest('[data-example]');
    if (chip) {
      const example = EXAMPLES[chip.dataset.example];
      if (example) fillComposer(example);
      return;
    }

    const reverseBtn = e.target.closest('.ai-reverse-btn');
    if (!reverseBtn || reverseBtn.disabled) return;

    const card = reverseBtn.closest('[data-action-card]');
    const statusSlot = card?.querySelector('[data-status-slot]');
    reverseBtn.disabled = true;
    reverseBtn.textContent = 'Reversing...';
    try {
      await api.aiAssistReverse(group.groupId, {
        intent: reverseBtn.dataset.intent,
        paymentId: reverseBtn.dataset.paymentId || undefined,
        stateCode: reverseBtn.dataset.stateCode || undefined,
      });
      if (statusSlot) {
        statusSlot.innerHTML =
          '<span class="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">Reversed</span>';
      }
      reverseBtn.textContent = 'Reversed';
      showToast('Action reversed.');
    } catch (error) {
      showToast(error.message, 'error');
      reverseBtn.disabled = false;
      reverseBtn.textContent = 'Reverse';
    }
  });

  function statusPill(status) {
    if (status === 'executed') {
      return '<span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Executed</span>';
    }
    if (status === 'skipped') {
      return '<span class="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Skipped</span>';
    }
    return '<span class="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">Failed</span>';
  }

  function renderSummaryHeader(title, { executedCount, skippedCount, failedCount }) {
    return `
      <div class="space-y-2.5 border-b border-slate-100 pb-3">
        <h4 class="text-sm font-bold text-slate-900">${escapeHtml(title)}</h4>
        <div class="grid grid-cols-3 gap-2">
          <div class="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-emerald-700">Successful</p>
            <p class="text-lg font-extrabold text-emerald-700">${executedCount}</p>
          </div>
          <div class="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-amber-800">Duplicates / Skipped</p>
            <p class="text-lg font-extrabold text-amber-800">${skippedCount}</p>
          </div>
          <div class="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-rose-700">Failed</p>
            <p class="text-lg font-extrabold text-rose-700">${failedCount}</p>
          </div>
        </div>
      </div>
    `;
  }

  function targetStatusBadge(targetStatus) {
    const styleMap = {
      paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
      unpaid: 'bg-rose-50 text-rose-700 ring-rose-600/20',
      waived: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    };
    const cls = styleMap[targetStatus] || 'bg-slate-100 text-slate-700 ring-slate-500/20';
    return `<span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ring-1 ring-inset ${cls}">Target: ${escapeHtml(targetStatus || '—')}</span>`;
  }

  function buildResultCards(data, msgIdx) {
    const items = data.items || [];
    const summary = data.summary || { executedCount: 0, skippedCount: 0, failedCount: 0 };

    if (data.intent === 'register_members') {
      return `
        <div class="space-y-3">
          ${renderSummaryHeader('Bulk Member Registration', summary)}
          <div class="space-y-3">
            ${items
              .map(
                (item, idx) => `
              <div data-action-card="${idx}" class="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                      <span data-status-slot>${statusPill(item.executionStatus)}</span>
                    </div>
                    <p class="mt-0.5 text-xs font-medium text-slate-700">${escapeHtml(item.fullName || '—')}</p>
                  </div>
                  ${
                    item.executionStatus === 'executed'
                      ? `<button
                          type="button"
                          data-reverse-idx="${idx}"
                          data-msg-idx="${msgIdx}"
                          data-intent="register_members"
                          data-state-code="${escapeHtml(item.stateCode || '')}"
                          class="ai-reverse-btn rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          Reverse
                        </button>`
                      : ''
                  }
                </div>
                <div class="grid gap-1 text-xs text-slate-600 sm:grid-cols-2">
                  <div>Call-up: <span class="font-medium text-slate-800">${escapeHtml(item.callUpNumber || '—')}</span></div>
                  <div>Phone: <span class="font-medium text-slate-800">${escapeHtml(item.phoneNumber || '—')}</span></div>
                  <div class="sm:col-span-2">Service Dates: <span class="font-medium text-slate-800">${escapeHtml(item.joinedOn || '—')} &rarr; ${escapeHtml(item.serviceEndDate || '—')}</span></div>
                </div>
                ${
                  (item.errors || []).length || item.executionMessage
                    ? `<div class="space-y-0.5 text-xs">
                        ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                        ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                      </div>`
                    : ''
                }
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    }

    if (data.intent === 'update_dues_status') {
      return `
        <div class="space-y-3">
          ${renderSummaryHeader('Dues Status Update', summary)}
          <div class="space-y-3">
            ${items
              .map(
                (item) => `
              <div class="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                      <span>${statusPill(item.executionStatus)}</span>
                      ${targetStatusBadge(item.targetStatus)}
                    </div>
                    ${item.fullName ? `<p class="mt-0.5 text-xs font-medium text-slate-700">${escapeHtml(item.fullName)}</p>` : ''}
                  </div>
                </div>
                ${
                  item.updatedObligations?.length
                    ? `<div class="space-y-1 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs text-slate-600">
                        ${item.updatedObligations
                          .map(
                            (o) =>
                              `<div class="flex items-center justify-between gap-2"><span>${escapeHtml(o.dueName)}${o.billingPeriod ? ` (${escapeHtml(o.billingPeriod.slice(0, 7))})` : ''}</span><strong class="capitalize text-slate-900">${escapeHtml(o.targetStatus)}</strong></div>`
                          )
                          .join('')}
                      </div>`
                    : ''
                }
                ${
                  (item.errors || []).length || (item.warnings || []).length || item.executionMessage
                    ? `<div class="space-y-0.5 text-xs">
                        ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                        ${(item.warnings || []).map((w) => `<div class="text-amber-700">${escapeHtml(w)}</div>`).join('')}
                        ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                      </div>`
                    : ''
                }
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    }

    return `
      <div class="space-y-3">
        ${renderSummaryHeader('Bulk Payment Recording', summary)}
        <div class="space-y-3">
          ${items
            .map(
              (item, idx) => `
            <div data-action-card="${idx}" class="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                    <span data-status-slot>${statusPill(item.executionStatus)}</span>
                  </div>
                  ${item.fullName ? `<p class="mt-0.5 text-xs font-medium text-slate-700">${escapeHtml(item.fullName)}</p>` : ''}
                </div>
                <div class="flex items-center gap-2">
                  <div class="text-right">
                    <p class="text-sm font-bold text-slate-900">${escapeHtml(formatNaira(item.suggestedAmountReceived))}</p>
                    ${item.paymentMethod ? `<p class="text-[11px] capitalize text-slate-500">${escapeHtml(item.paymentMethod.replace(/_/g, ' '))}</p>` : ''}
                  </div>
                  ${
                    item.executionStatus === 'executed' && item.paymentId
                      ? `<button
                          type="button"
                          data-reverse-idx="${idx}"
                          data-msg-idx="${msgIdx}"
                          data-intent="record_payments"
                          data-payment-id="${escapeHtml(item.paymentId)}"
                          class="ai-reverse-btn rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          Reverse
                        </button>`
                      : ''
                  }
                </div>
              </div>
              ${
                item.allocations?.length
                  ? `<div class="space-y-1 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs text-slate-600">
                      ${item.allocations
                        .map(
                          (a) =>
                            `<div class="flex items-center justify-between gap-2"><span>${escapeHtml(a.dueName)}${a.billingPeriod ? ` (${escapeHtml(a.billingPeriod.slice(0, 7))})` : ''}</span><strong class="text-slate-900">${escapeHtml(formatNaira(a.amount))}</strong></div>`
                        )
                        .join('')}
                    </div>`
                  : ''
                }
              ${
                (item.errors || []).length || (item.warnings || []).length || item.executionMessage
                  ? `<div class="space-y-0.5 text-xs">
                      ${(item.errors || []).map((err) => `<div class="text-rose-700">${escapeHtml(err)}</div>`).join('')}
                      ${(item.warnings || []).map((w) => `<div class="text-amber-700">${escapeHtml(w)}</div>`).join('')}
                      ${item.executionMessage ? `<div class="text-rose-700">${escapeHtml(item.executionMessage)}</div>` : ''}
                    </div>`
                  : ''
              }
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  renderThread();
  updateComposerState();
  input.focus();
}
