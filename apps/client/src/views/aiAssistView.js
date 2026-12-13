import { api } from '../api/client.js';
import { escapeHtml, formatNaira } from '../utils/format.js';
import { showToast } from '../components/ui.js';

export function renderAiAssistView(container, group) {
  const canRegister = ['admin', 'president', 'vice_president', 'secretary'].includes(
    group.role
  );
  const canRecord = ['treasurer', 'payment_recorder'].includes(group.role);

  const capabilities = [];
  if (canRegister) capabilities.push('register multiple Corp Members');
  if (canRecord) capabilities.push('record single-member or multi-member payments');
  if (canRecord) capabilities.push('waive or update dues status');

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
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">AI Assist</h2>
          <p class="text-sm text-slate-600">
            Chat to register members, record payments, update dues, or ask about this group.
            Your role can ${escapeHtml(capabilities.join(', ') || 'answer group questions')}.
          </p>
        </div>
        <button
          id="ai-clear-chat-btn"
          type="button"
          class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          New Chat
        </button>
      </div>

      <section class="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs" aria-label="AI Assist chat">
        <div
          id="ai-chat-thread"
          class="max-h-[640px] min-h-[320px] flex-1 space-y-4 overflow-y-auto bg-slate-50 p-4 sm:p-5"
          style="height: calc(100dvh - 330px);"
          aria-live="polite"
          aria-label="Chat messages"
        ></div>

        <form id="ai-chat-form" class="border-t border-slate-200 bg-white p-3 sm:p-4">
          <div class="flex items-end gap-2">
            <textarea
              id="ai-chat-input"
              rows="1"
              placeholder="${
                canRegister && !canRecord
                  ? 'Ask a question, or describe members to register…'
                  : 'Ask a question, or describe payments to record…'
              }"
              class="max-h-40 flex-1 resize-none overflow-y-auto rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              aria-label="Chat message"
            ></textarea>
            <button
              id="ai-chat-send-btn"
              type="submit"
              disabled
              class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white shadow-xs transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Send message"
            >
              <svg class="h-4 w-4 translate-x-px" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M3.4 20.4 21.85 12 3.4 3.6l-.01 6.53L14 12 3.39 13.87l.01 6.53Z" />
              </svg>
            </button>
          </div>
          <p class="mt-2 text-[11px] text-slate-400">
            Press <span class="font-semibold text-slate-500">Enter</span> to send, <span class="font-semibold text-slate-500">Shift + Enter</span> for a new line.
            Executed actions appear as cards below — you can reverse them from there.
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

  function formatTime(at) {
    const date = at ? new Date(at) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function welcomeHtml() {
    const chips = [
      { key: 'question', label: 'How many members have not passed out?' },
      ...(canRegister ? [{ key: 'members', label: 'Example: register members' }] : []),
      ...(canRecord ? [{ key: 'payments', label: 'Example: record payments' }] : []),
      ...(canRecord ? [{ key: 'waive', label: 'Example: waive dues' }] : []),
    ];

    return `
      <div class="flex h-full flex-col items-center justify-center px-4 py-8 text-center">
        <div class="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700">
          <svg class="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3l1.7 4.6L18 9.2l-4.3 1.6L12 15.4l-1.7-4.6L6 9.2l4.3-1.6L12 3Z" />
            <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
            <path d="M5 16l.6 1.6L7.2 18.2l-1.6.6L5 20.4l-.6-1.6L2.8 18.2l1.6-.6L5 16Z" />
          </svg>
        </div>
        <h3 class="mt-4 text-base font-bold text-slate-900">How can I help?</h3>
        <p class="mt-1 max-w-md text-sm text-slate-600">
          Ask me anything about this group, or give me a task — for example:
          <span class="font-medium text-slate-800">“AB/26A/4223 paid Jan and Feb 2026 via bank transfer”</span>.
          I’ll confirm the results below and you can reverse any action from its card.
        </p>
        <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
          ${chips
            .map(
              (chip) => `
            <button
              type="button"
              data-example="${escapeHtml(chip.key)}"
              class="ai-example-chip rounded-full border border-teal-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-teal-800 shadow-xs transition hover:border-teal-300 hover:bg-teal-50"
            >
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
      <div class="flex items-start gap-2.5" data-typing-indicator>
        <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[10px] font-bold text-white">AI</div>
        <div class="rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <span class="flex items-center gap-1.5" aria-label="AI is typing">
            <span class="h-2 w-2 animate-bounce rounded-full bg-slate-400" style="animation-delay: 0ms"></span>
            <span class="h-2 w-2 animate-bounce rounded-full bg-slate-400" style="animation-delay: 150ms"></span>
            <span class="h-2 w-2 animate-bounce rounded-full bg-slate-400" style="animation-delay: 300ms"></span>
          </span>
        </div>
      </div>
    `;
  }

  function messageHtml(message, idx) {
    const time = formatTime(message.at);

    if (message.role === 'user') {
      return `
        <div class="flex flex-col items-end">
          <div class="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-teal-700 px-4 py-2.5 text-sm text-white shadow-xs sm:max-w-[75%]">${escapeHtml(message.content)}</div>
          ${time ? `<span class="mt-1 text-[11px] text-slate-400">${escapeHtml(time)}</span>` : ''}
        </div>
      `;
    }

    const bubbleClass = message.error
      ? 'border-rose-200 bg-rose-50 text-rose-900'
      : 'border-slate-200 bg-white text-slate-800';

    return `
      <div class="flex items-start gap-2.5">
        <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[10px] font-bold text-white">AI</div>
        <div class="min-w-0 max-w-[88%] sm:max-w-[82%]">
          <div class="rounded-2xl rounded-tl-md border ${bubbleClass} px-4 py-2.5 shadow-xs">
            <div class="whitespace-pre-wrap break-words text-sm">${escapeHtml(message.content)}</div>
            ${message.result?.items?.length ? `<div class="mt-3">${buildResultCards(message.result, idx)}</div>` : ''}
          </div>
          ${time ? `<span class="mt-1 block text-[11px] text-slate-400">${escapeHtml(time)}</span>` : ''}
        </div>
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

  // Suggestion chips (welcome screen) and Reverse buttons (result cards)
  // both live inside the thread, so handle their clicks via delegation.
  thread.addEventListener('click', async (e) => {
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
