import { api } from '../api/client.js';
import { downloadMemberStatementPdf, downloadMonthlyGroupReport } from '../utils/pdfReports.js';
import {
  buildDefaultersWhatsAppMessage,
  downloadDefaultersCsv,
} from '../utils/defaulterExport.js';
import {
  escapeHtml,
  formatNaira,
  parseStateCodeBatchInfo,
} from '../utils/format.js';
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

  function welcomeHtml() {

    return `
      <div class="flex h-full flex-col items-center justify-center px-4 py-8 text-center">
        <div class="text-slate-900">
          <svg class="h-9 w-9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3l1.7 4.6L18 9.2l-4.3 1.6L12 15.4l-1.7-4.6L6 9.2l4.3-1.6L12 3Z" />
            <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
            <path d="M5 16l.6 1.6L7.2 18.2l-1.6.6L5 20.4l-.6-1.6L2.8 18.2l1.6-.6L5 16Z" />
          </svg>
        </div>
        <h3 class="mt-4 text-[17px] font-semibold tracking-tight text-slate-900">What can I help with?</h3>
        <p class="mt-2 max-w-md text-[10px] leading-relaxed text-slate-500">
          ${escapeHtml(capabilityText)}
        </p>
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
        ${message.result?.tasks?.length ? buildTasksHtml(message.result, idx) : message.result?.items?.length ? `<div class="mt-3 w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">${buildResultCards(message.result, idx)}</div>` : ''}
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

  // Latest incomplete draft (tasks held for missing details), if any. A
  // cancelled task or a newer completed-task result supersedes older drafts.
  function collectPendingDraft() {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message.role !== 'assistant' || !message.result) continue;
      const tasks = message.result.tasks || [];
      if (tasks.some((t) => t.cancelled)) return null;
      const incomplete = tasks
        .filter((t) => t.incomplete)
        .map((t) => ({ intent: t.intent, entries: t.entries || [] }));
      if (incomplete.length) return { tasks: incomplete };
      if (tasks.length) return null;
    }
    return null;
  }

  // Executed AI actions from this conversation, for resolving "undo the last…".
  function collectRecentActions() {
    const actions = [];
    for (const message of messages) {
      if (message.role !== 'assistant' || !message.result) continue;
      const result = message.result;
      const tasks = result.tasks?.length
        ? result.tasks
        : result.items?.length
          ? [{ intent: result.intent, items: result.items }]
          : [];
      for (const task of tasks) {
        if (!task.summary) continue;
        for (const item of task.items || []) {
          if (item.executionStatus && item.executionStatus !== 'executed') continue;
          actions.push({
            intent: task.intent,
            stateCode: item.stateCode || null,
            paymentId: item.paymentId || null,
            updatedObligations: item.updatedObligations || null,
          });
        }
      }
    }
    return actions.slice(-10);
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
        pendingDraft: collectPendingDraft(),
        recentActions: collectRecentActions(),
      });
      messages.push({
        role: 'assistant',
        content: res.data?.reply || res.message || 'Done.',
        at: Date.now(),
        result: res.data?.summary || res.data?.tasks?.length ? res.data : null,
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

  // Copy buttons and Reverse buttons (result cards) live inside the
  // thread — handle their clicks via delegation.
  thread.addEventListener('click', async (e) => {
    const confirmBtn = e.target.closest('.ai-preview-confirm-btn');
    if (confirmBtn) {
      const msgIdx = Number(confirmBtn.dataset.msgIdx);
      const taskIdx = Number(confirmBtn.dataset.taskIdx);
      const task = messages[msgIdx]?.result?.tasks?.[taskIdx];
      if (!task) return;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Running…';
      try {
        const res = await api.aiAssistChat(group.groupId, {
          messages: [{ role: 'user', content: 'Confirmed — please run it.' }],
          paymentMethod: 'bank_transfer',
          pendingDraft: { tasks: [{ intent: task.intent, entries: task.entries || [] }] },
          confirmed: true,
          recentActions: collectRecentActions(),
        });
        messages.push({
          role: 'assistant',
          content: res.data?.reply || res.message || 'Done.',
          at: Date.now(),
          result: res.data?.summary || res.data?.tasks?.length ? res.data : null,
        });
      } catch (error) {
        showToast(error.message, 'error');
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Confirm & run';
        return;
      }
      persistMessages();
      renderThread();
      return;
    }

    const cancelPreviewBtn = e.target.closest('.ai-preview-cancel-btn');
    if (cancelPreviewBtn) {
      const task = messages[Number(cancelPreviewBtn.dataset.msgIdx)]?.result?.tasks?.[
        Number(cancelPreviewBtn.dataset.taskIdx)
      ];
      if (task) task.cancelled = true;
      persistMessages();
      renderThread();
      return;
    }

    const actionBtn = e.target.closest('.ai-action-btn');
    if (actionBtn) {
      const originalText = actionBtn.textContent;
      actionBtn.disabled = true;
      actionBtn.textContent = 'Preparing…';
      try {
        const actionType = actionBtn.dataset.actionType;
        if (actionType === 'monthly_pdf') {
          await downloadMonthlyGroupReport({
            fetchPage: (m, page) =>
              api.getMonthlyAnalytics(group.groupId, { month: m, page, limit: 100 }),
            groupName: group.groupName,
            lgaName: group.lgaName,
            stateName: group.stateName,
            month: actionBtn.dataset.month,
          });
          showToast('Monthly CDS PDF report downloaded.');
        } else if (actionType === 'member_statement') {
          const stateCode = actionBtn.dataset.stateCode;
          const finRes = await api.getMemberFinancialSummary(group.groupId, stateCode);
          const fin = finRes.data || {};
          await downloadMemberStatementPdf({
            groupName: group.groupName,
            lgaName: group.lgaName,
            stateName: group.stateName,
            member: {
              stateCode: fin.member?.stateCode || stateCode,
              fullName: fin.member?.fullName || '',
              membershipStatus: fin.member?.membershipStatus || '',
            },
            obligations: fin.obligations || [],
            payments: fin.payments || [],
          });
          showToast('Member statement PDF downloaded.');
        } else if (actionType === 'export_csv' || actionType === 'copy_whatsapp') {
          const task =
            messages[Number(actionBtn.dataset.msgIdx)]?.result?.tasks?.[
              Number(actionBtn.dataset.taskIdx)
            ];
          const members = task?.items || [];
          const month = task?.action?.month;
          if (actionType === 'export_csv') {
            downloadDefaultersCsv(members, month);
            showToast(`Exported ${members.length} defaulter(s) for ${month}.`);
          } else {
            await navigator.clipboard.writeText(buildDefaultersWhatsAppMessage(members, month));
            showToast(`Copied ${members.length} defaulter(s) — ready to paste into WhatsApp.`);
          }
        }
      } catch (error) {
        showToast(error.message || 'Could not complete that action.', 'error');
      } finally {
        actionBtn.disabled = false;
        actionBtn.textContent = originalText;
      }
      return;
    }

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

  function renderSummaryHeader(
    title,
    { executedCount, duplicateCount = 0, skippedCount, failedCount }
  ) {
    return `
      <div class="space-y-2.5 border-b border-slate-100 pb-3">
        <h4 class="text-sm font-bold text-slate-900">${escapeHtml(title)}</h4>
        <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div class="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-emerald-700">Successful</p>
            <p class="text-lg font-extrabold text-emerald-700">${executedCount}</p>
          </div>
          <div class="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-amber-800">Duplicates</p>
            <p class="text-lg font-extrabold text-amber-800">${duplicateCount}</p>
          </div>
          <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p class="text-[11px] font-medium text-slate-600">Skipped</p>
            <p class="text-lg font-extrabold text-slate-700">${skippedCount}</p>
          </div>
          <div class="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2">
            <p class="text-[11px] font-medium text-rose-700">Failed</p>
            <p class="text-lg font-extrabold text-rose-700">${failedCount}</p>
          </div>
        </div>
      </div>
    `;
  }

  // Older persisted chats have no duplicateCount/skipKind (server combined
  // duplicates into skippedCount) — derive duplicates from item text there.
  function isDuplicateSkippedItem(item) {
    if (item?.executionStatus !== 'skipped') return false;
    if (item.skipKind) return item.skipKind === 'duplicate';
    if (item.duplicate) return true;
    const errors = Array.isArray(item.errors) ? item.errors : [];
    const warnings = Array.isArray(item.warnings) ? item.warnings : [];
    if (errors.some((e) => /duplicate|already registered/i.test(String(e)))) return true;
    return (
      errors.length === 0 &&
      warnings.some((w) =>
        /already settled or waived|all obligations .*already settled|is already (waived|paid|unpaid)/i.test(
          String(w)
        )
      )
    );
  }

  // Single combined Batch field, e.g. A1/A2/B1/B2/C1/C2 (letter = batch, digit = stream).
  function batchHtml(item) {
    const rawBatch = typeof item.batch === 'string' ? item.batch.trim().toUpperCase() : '';
    const validBatch = /^[A-C][12]$/.test(rawBatch) ? rawBatch : '';
    const parsed = parseStateCodeBatchInfo(item.stateCode || '');
    const display =
      validBatch ||
      (parsed.letter && parsed.stream ? `${parsed.letter}${parsed.stream}` : parsed.letter || '—');
    return `<div>Batch: <span class="font-medium text-slate-800">${escapeHtml(display)}</span></div>`;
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

  const AI_TASK_LABELS = {
    register_members: 'Member registration',
    record_payments: 'Payment recording',
    update_dues_status: 'Dues update',
    update_member_details: 'Member update',
    mark_relocated: 'Relocation',
    clear_member: 'Member clearance',
    generate_advance_obligation: 'Advance obligation',
    reverse_action: 'Reversal',
    download_monthly_pdf: 'Monthly report PDF',
    download_member_statement: 'Member statement PDF',
    export_defaulters: 'Defaulter export',
  };

  function summarizeTaskEntry(entry) {
    if (!entry || typeof entry !== 'object') return '';
    const parts = [];
    if (entry.stateCode || entry.fullName) {
      parts.push([entry.fullName, entry.stateCode].filter(Boolean).join(' (') + (entry.stateCode && entry.fullName ? ')' : ''));
    }
    if (entry.month) parts.push(entry.month);
    if (Array.isArray(entry.months) && entry.months.length) parts.push(entry.months.join(', '));
    if (Array.isArray(entry.customDueNames) && entry.customDueNames.length) parts.push(entry.customDueNames.join(', '));
    if (entry.payAllOutstanding) parts.push('all outstanding');
    if (entry.targetStatus) parts.push(`→ ${entry.targetStatus}`);
    if (entry.amount !== null && entry.amount !== undefined) parts.push(`amount ${entry.amount}`);
    if (entry.relocationDate) parts.push(`relocated ${entry.relocationDate}`);
    if (entry.actionIntent) parts.push(`undo: ${entry.actionIntent}`);
    if (entry.paymentId) parts.push(`payment ${String(entry.paymentId).slice(0, 8)}…`);
    if (Array.isArray(entry.obligationIds) && entry.obligationIds.length) parts.push(`${entry.obligationIds.length} specific obligation(s)`);
    return parts.filter(Boolean).join(' · ');
  }

  // Multi-task results: one section per executed/preview/incomplete/action
  // task, plus a notice per denied/failed task. Chat/clarify tasks have no
  // section (their text is already in the reply). Returns '' when empty.
  function buildTasksHtml(result, msgIdx) {
    const sections = (result.tasks || [])
      .map((task, taskIdx) => {
        const label = escapeHtml(AI_TASK_LABELS[task.intent] || task.intent);

        if (task.cancelled) {
          return `
            <div class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p class="text-sm font-semibold text-slate-600">${label} cancelled</p>
            </div>`;
        }

        if (task.denied || task.failed) {
          return `
            <div class="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
              <p class="text-sm font-semibold text-amber-800">${label} not run</p>
              <p class="mt-1 text-xs text-amber-700">${escapeHtml(task.reply || 'This task could not be run.')}</p>
            </div>`;
        }

        if (task.incomplete) {
          const lines = (task.entries || []).map((entry, i) => {
            const missing = (task.missingFields || []).find((m) => m.index === i);
            const summary = summarizeTaskEntry(entry);
            return `<li>${escapeHtml(summary || `Entry ${i + 1}`)}${missing ? ` — missing: ${escapeHtml(missing.fields.join(', '))}` : ''}</li>`;
          });
          return `
            <div class="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
              <p class="text-sm font-semibold text-amber-800">${label} — waiting for details</p>
              <ul class="mt-1 list-disc pl-5 text-xs text-amber-700">${lines.join('')}</ul>
              <p class="mt-1 text-xs text-amber-700">Reply in the chat with the missing details and I’ll continue.</p>
            </div>`;
        }

        if (task.preview) {
          const lines = (task.entries || []).map(
            (entry, i) => `<li>${escapeHtml(summarizeTaskEntry(entry) || `Entry ${i + 1}`)}</li>`
          );
          return `
            <div class="rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3">
              <p class="text-sm font-semibold text-teal-800">Preview — ${label}</p>
              <ul class="mt-1 list-disc pl-5 text-xs text-teal-700">${lines.join('')}</ul>
              <div class="mt-3 flex gap-2">
                <button type="button" class="ai-preview-confirm-btn rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50" data-msg-idx="${msgIdx}" data-task-idx="${taskIdx}">Confirm &amp; run</button>
                <button type="button" class="ai-preview-cancel-btn rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100" data-msg-idx="${msgIdx}" data-task-idx="${taskIdx}">Cancel</button>
              </div>
            </div>`;
        }

        if (task.action?.type === 'monthly_pdf') {
          return `
            <div class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p class="text-sm font-semibold text-slate-800">Monthly report — ${escapeHtml(task.action.month)}</p>
              <button type="button" class="ai-action-btn mt-2 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50" data-action-type="monthly_pdf" data-month="${escapeHtml(task.action.month)}">Download ${escapeHtml(task.action.month)} Report PDF</button>
            </div>`;
        }

        if (task.action?.type === 'member_statement') {
          return `
            <div class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p class="text-sm font-semibold text-slate-800">Member statement — ${escapeHtml(task.action.stateCode)}</p>
              <button type="button" class="ai-action-btn mt-2 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50" data-action-type="member_statement" data-state-code="${escapeHtml(task.action.stateCode)}">Download statement PDF</button>
            </div>`;
        }

        if (task.action?.type === 'export_defaulters') {
          return `
            <div class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p class="text-sm font-semibold text-slate-800">Defaulters — ${escapeHtml(task.action.month)} (${task.action.totalDefaulters ?? (task.items || []).length} member(s), total ${escapeHtml(task.action.totalOutstanding ?? '')})</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <button type="button" class="ai-action-btn rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50" data-action-type="export_csv" data-msg-idx="${msgIdx}" data-task-idx="${taskIdx}">Download CSV</button>
                <button type="button" class="ai-action-btn rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50" data-action-type="copy_whatsapp" data-msg-idx="${msgIdx}" data-task-idx="${taskIdx}">Copy for WhatsApp</button>
              </div>
            </div>`;
        }

        if (task.summary && task.items?.length) {
          return buildResultCards(
            { intent: task.intent, items: task.items, summary: task.summary },
            msgIdx
          );
        }
        return '';
      })
      .filter(Boolean)
      .join('');

    if (!sections) return '';
    return `<div class="mt-3 w-full space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">${sections}</div>`;
  }

  function buildResultCards(data, msgIdx) {
    const items = data.items || [];
    const rawSummary = data.summary || { executedCount: 0, skippedCount: 0, failedCount: 0 };
    let { duplicateCount, skippedCount } = rawSummary;
    if (duplicateCount == null) {
      // Legacy summary: duplicates were folded into skippedCount.
      duplicateCount = items.filter(isDuplicateSkippedItem).length;
      skippedCount = Math.max((rawSummary.skippedCount || 0) - duplicateCount, 0);
    }
    const summary = { ...rawSummary, duplicateCount: duplicateCount ?? 0, skippedCount };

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
                  ${batchHtml(item)}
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

    if (
      [
        'update_member_details',
        'mark_relocated',
        'clear_member',
        'generate_advance_obligation',
        'reverse_action',
      ].includes(data.intent)
    ) {
      return `
        <div class="space-y-3">
          ${renderSummaryHeader(AI_TASK_LABELS[data.intent] || data.intent, summary)}
          <div class="space-y-3">
            ${items
              .map(
                (item) => `
              <div class="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-bold text-slate-900">${escapeHtml(item.stateCode || '—')}</span>
                  <span>${statusPill(item.executionStatus)}</span>
                  ${item.fullName ? `<span class="text-xs font-medium text-slate-700">${escapeHtml(item.fullName)}</span>` : ''}
                </div>
                ${item.executionMessage ? `<p class="text-xs ${item.executionStatus === 'failed' ? 'text-rose-700' : 'text-slate-600'}">${escapeHtml(item.executionMessage)}</p>` : ''}
                ${(item.errors || []).length ? `<div class="text-xs text-rose-700">${item.errors.map((e) => `<div>${escapeHtml(e)}</div>`).join('')}</div>` : ''}
                ${(item.warnings || []).length ? `<div class="text-xs text-amber-700">${item.warnings.map((w) => `<div>${escapeHtml(w)}</div>`).join('')}</div>` : ''}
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
