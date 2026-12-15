import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';
import { normalizeCallUpNumber, normalizeFullName } from '../utils/format.js';
import {
  parseAiAssistText,
  parsePaymentTextWithAI,
  chatWithAiAssist,
  callGeminiChatTurn,
  buildAiChatAnswerSystemPrompt,
} from './aiProviderService.js';
import { executeAiChatTool, AI_CHAT_TOOL_DECLARATIONS } from './aiChatToolsService.js';
import {
  registerMember,
  updateMemberObligationStatus,
  validateMemberBatch,
  updateMemberDetails,
  relocateMember,
  clearMember,
} from './memberService.js';
import { recordPayment } from './paymentService.js';
import { generateMemberAdvanceMonth } from './monthlyDueService.js';
import { getMonthlyDefaulters } from './monthlyDuesAnalyticsService.js';

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const VALID_PAYMENT_METHODS = new Set(['bank_transfer', 'cash', 'pos']);

const REGISTER_CAPABLE_ROLES = ['admin', 'president', 'vice_president', 'secretary'];
const PAYMENT_CAPABLE_ROLES = ['treasurer', 'payment_recorder'];

export const AI_ASSIST_INTENT_ROLES = {
  register_members: REGISTER_CAPABLE_ROLES,
  update_member_details: REGISTER_CAPABLE_ROLES,
  mark_relocated: REGISTER_CAPABLE_ROLES,
  record_payments: PAYMENT_CAPABLE_ROLES,
  update_dues_status: PAYMENT_CAPABLE_ROLES,
  generate_advance_obligation: PAYMENT_CAPABLE_ROLES,
  clear_member: ['treasurer'],
};

export function assertRoleCanExecuteIntent(role, intent) {
  const allowedRoles = AI_ASSIST_INTENT_ROLES[intent];
  if (!allowedRoles) {
    const err = new Error(`Unsupported AI Assist intent "${intent}".`);
    err.statusCode = 400;
    throw err;
  }
  if (!allowedRoles.includes(role)) {
    const label =
      intent === 'register_members'
        ? 'register members'
        : intent === 'update_dues_status'
          ? 'update dues status'
          : intent === 'update_member_details'
            ? 'update member details'
            : intent === 'mark_relocated'
              ? 'mark members relocated'
              : intent === 'clear_member'
                ? 'clear members'
                : intent === 'generate_advance_obligation'
                  ? 'generate advance obligations'
                  : 'record payments';
    const err = new Error(
      `Your role (${role}) is not authorized to ${label}. Allowed roles: ${allowedRoles.join(', ')}.`
    );
    err.statusCode = 403;
    throw err;
  }
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !DATE_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Classifies a skipped AI Assist item as a duplicate (already registered /
// duplicate in prompt / already settled / already in target status) versus a
// plain skip (missing/invalid data, no matching obligations). Explicit
// `skipKind`/`duplicate` markers set at the source win over text matching.
export function classifySkippedItem(item) {
  if (item?.skipKind === 'duplicate' || item?.skipKind === 'skipped') {
    return item.skipKind;
  }
  if (item?.duplicate) return 'duplicate';

  const errors = Array.isArray(item?.errors) ? item.errors : [];
  const warnings = Array.isArray(item?.warnings) ? item.warnings : [];

  if (errors.some((e) => /duplicate|already registered/i.test(String(e)))) {
    return 'duplicate';
  }
  if (
    errors.length === 0 &&
    warnings.some((w) =>
      /already settled or waived|all obligations .*already settled|is already (waived|paid|unpaid)/i.test(
        String(w)
      )
    )
  ) {
    return 'duplicate';
  }
  return 'skipped';
}

function countSkippedKinds(items) {
  return items.reduce(
    (acc, item) => {
      if (item.executionStatus !== 'skipped') return acc;
      if (classifySkippedItem(item) === 'duplicate') acc.duplicateCount++;
      else acc.skippedCount++;
      return acc;
    },
    { duplicateCount: 0, skippedCount: 0 }
  );
}

// Execution order for multi-task prompts: registrations first (payments and
// dues updates may target just-registered members), then payments/dues
// updates, then conversational tasks. Stable within each priority.
const TASK_EXECUTION_PRIORITY = {
  register_members: 0,
  record_payments: 1,
  update_dues_status: 1,
  update_member_details: 1,
  mark_relocated: 1,
  clear_member: 1,
  generate_advance_obligation: 1,
  reverse_action: 1,
  chat: 2,
  clarify: 2,
};

export function sortAiAssistTasks(tasks = []) {
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => {
      const pa = TASK_EXECUTION_PRIORITY[a.task?.intent] ?? 3;
      const pb = TASK_EXECUTION_PRIORITY[b.task?.intent] ?? 3;
      return pa - pb || a.index - b.index;
    })
    .map(({ task }) => task);
}

// --- Missing-field detection + member identity resolution -------------------
// A task with any missing required field is held as a pending draft: the
// user is told exactly what is missing, supplies it in chat, and the merged
// task is re-validated before preview/execution. Nothing is invented.

const hasText = (v) => typeof v === 'string' && v.trim().length > 0;
const hasIdentity = (e) => hasText(e?.stateCode) || hasText(e?.fullName);
const hasMonthOrDue = (e) =>
  (Array.isArray(e?.months) && e.months.length > 0) ||
  (Array.isArray(e?.customDueNames) && e.customDueNames.length > 0) ||
  e?.payAllOutstanding === true ||
  (Array.isArray(e?.obligationIds) && e.obligationIds.length > 0);

export function getEntryMissingFields(intent, entry = {}) {
  const missing = [];
  const requireIdentity = () => {
    if (!hasIdentity(entry)) missing.push('state code or full name');
  };

  switch (intent) {
    case 'register_members':
      if (!hasText(entry.stateCode)) missing.push('state code');
      if (!hasText(entry.callUpNumber)) missing.push('call-up number');
      if (!hasText(entry.fullName)) missing.push('full name');
      if (!hasText(entry.phoneNumber)) missing.push('phone number');
      if (!hasText(entry.joinedOn)) missing.push('joined date');
      if (!hasText(entry.serviceEndDate)) missing.push('passing-out date');
      if (!hasText(entry.batch)) missing.push('batch (e.g. A1, A2, B1, B2, C1, C2)');
      break;
    case 'record_payments':
      requireIdentity();
      if (!hasMonthOrDue(entry)) missing.push('month(s), custom due name(s), specific obligation(s), or “all outstanding”');
      break;
    case 'update_dues_status':
      requireIdentity();
      if (!['waived', 'unpaid', 'paid'].includes(entry.targetStatus)) missing.push('target status (waived, unpaid, or paid)');
      if (!(hasMonthOrDue(entry) || entry.applyToAll === true)) missing.push('month(s), custom due name(s), specific obligation(s), or “all”');
      break;
    case 'update_member_details': {
      requireIdentity();
      const editable = ['fullName', 'callUpNumber', 'phoneNumber', 'joinedOn', 'serviceEndDate', 'batch'];
      if (!editable.some((f) => hasText(entry[f]))) missing.push('at least one field to change');
      break;
    }
    case 'mark_relocated':
      requireIdentity();
      if (!hasText(entry.relocationDate) || !isValidIsoDate(entry.relocationDate)) missing.push('relocation date (YYYY-MM-DD)');
      break;
    case 'clear_member':
      requireIdentity();
      break;
    case 'generate_advance_obligation':
      requireIdentity();
      if (!hasText(entry.month) || !MONTH_REGEX.test(entry.month)) missing.push('month (YYYY-MM)');
      break;
    case 'reverse_action': {
      const hasRef = entry.ref === 'last' || hasText(entry.paymentId);
      const hasTarget =
        hasRef ||
        hasIdentity(entry) ||
        (Array.isArray(entry.obligationIds) && entry.obligationIds.length > 0);
      if (!hasTarget) missing.push('which action to reverse (state code/name, payment, or “the last one”)');
      if (!hasText(entry.actionIntent) && !hasRef) missing.push('type of action to reverse (payment, registration, or dues update)');
      break;
    }
    case 'download_monthly_pdf':
    case 'export_defaulters':
      if (!hasText(entry.month) || !MONTH_REGEX.test(entry.month)) missing.push('month (YYYY-MM)');
      break;
    case 'download_member_statement':
      requireIdentity();
      break;
    default:
      break;
  }
  return missing;
}

export function getTaskMissingFields(task) {
  const entries = Array.isArray(task?.entries) ? task.entries : [];
  if (!entries.length) {
    return [{ index: -1, fields: ['details of the task'] }];
  }
  return entries
    .map((entry, index) => ({
      index,
      fields: getEntryMissingFields(task.intent, entry),
      candidates: entry?._ambiguousCandidates || undefined,
      stateCode: entry?.stateCode || null,
      fullName: entry?.fullName || null,
    }))
    .filter((item) => item.fields.length > 0);
}

// Fills stateCode from a unique group member matching fullName (fragment
// match). Ambiguous matches are recorded on the entry for the clarify reply.
export async function resolveEntryIdentities(entries = [], groupId) {
  for (const entry of entries) {
    if (!entry || hasText(entry.stateCode) || !hasText(entry.fullName)) continue;
    const fragment = entry.fullName.replace(/[%_]/g, '').trim();
    if (!fragment) continue;

    const { data, error } = await supabase
      .from('memberships')
      .select('members!inner(state_code, full_name)')
      .eq('cds_group_id', groupId)
      .ilike('members.full_name', `%${fragment}%`)
      .limit(6);
    if (error) throw error;

    const candidates = (data || []).map((row) => ({
      stateCode: row.members?.state_code,
      fullName: row.members?.full_name,
    }));
    if (candidates.length === 1) {
      entry.stateCode = candidates[0].stateCode;
      entry.fullName = candidates[0].fullName;
    } else if (candidates.length > 1) {
      entry._ambiguousCandidates = candidates;
    }
  }
  return entries;
}

async function resolveMembershipId(groupId, stateCode) {
  if (!hasText(stateCode)) return null;
  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('state_code', stateCode.trim().toUpperCase())
    .maybeSingle();
  if (!member) return null;
  const { data: membership } = await supabase
    .from('memberships')
    .select('id')
    .eq('cds_group_id', groupId)
    .eq('member_id', member.id)
    .maybeSingle();
  return membership?.id || null;
}

export async function validateAndPreviewBulkPayments({
  groupId,
  rawEntries,
  provider = null,
  paymentMethod = 'bank_transfer',
}) {
  const previewItems = [];
  const pendingAllocationsKobo = new Map();

  for (const raw of rawEntries) {
    const stateCode = typeof raw?.stateCode === 'string' ? raw.stateCode.trim().toUpperCase() : '';
    const months = Array.isArray(raw?.months) ? raw.months : [];
    const customDueNames = Array.isArray(raw?.customDueNames) ? raw.customDueNames : [];
    const errors = [];
    const warnings = [];

    if (!stateCode) {
      errors.push('Missing State Code in parsed entry.');
      previewItems.push({
        stateCode: raw?.stateCode ?? '',
        valid: false,
        errors,
        warnings,
        allocations: [],
        suggestedAmountReceived: '0.00',
      });
      continue;
    }

    const { data: member, error: memberError } = await supabase
      .from('members')
      .select('id, state_code, full_name')
      .eq('state_code', stateCode)
      .maybeSingle();

    if (memberError) throw memberError;

    if (!member) {
      errors.push(`Corp Member "${stateCode}" not found.`);
      previewItems.push({
        stateCode,
        valid: false,
        errors,
        warnings,
        allocations: [],
        suggestedAmountReceived: '0.00',
      });
      continue;
    }

    const { data: memberships, error: membershipError } = await supabase
      .from('memberships')
      .select('id, status, joined_on')
      .eq('member_id', member.id)
      .eq('cds_group_id', groupId)
      .order('joined_on', { ascending: false });

    if (membershipError) throw membershipError;

    if (!memberships || memberships.length === 0) {
      errors.push(`Member "${stateCode}" does not belong to this CDS group.`);
      previewItems.push({
        stateCode,
        fullName: member.full_name,
        valid: false,
        errors,
        warnings,
        allocations: [],
        suggestedAmountReceived: '0.00',
      });
      continue;
    }

    const membership = memberships.find((m) => m.status === 'active') ?? memberships[0];

    const { data: obligations, error: obligationError } = await supabase
      .from('payment_obligations')
      .select(
        `
          id,
          billing_period,
          amount_due,
          amount_waived,
          dues!inner (
            id,
            name,
            due_type
          )
        `
      )
      .eq('membership_id', membership.id);

    if (obligationError) throw obligationError;

    const obligationIds = (obligations || []).map((o) => o.id);
    let existingAllocations = [];

    if (obligationIds.length > 0) {
      const { data, error: allocError } = await supabase
        .from('payment_allocations')
        .select('obligation_id, amount_allocated')
        .in('obligation_id', obligationIds);

      if (allocError) throw allocError;
      existingAllocations = data || [];
    }

    const matchedAllocations = [];
    let totalSuggestedKobo = 0n;

    for (const month of months) {
      if (typeof month !== 'string' || !MONTH_REGEX.test(month)) {
        errors.push(`Invalid month format "${month}". Expected YYYY-MM.`);
        continue;
      }

      const billingPeriod = `${month}-01`;
      const obligation = (obligations || []).find(
        (o) => o.dues.due_type === 'monthly' && o.billing_period === billingPeriod
      );

      if (!obligation) {
        errors.push(`No monthly dues obligation found for ${month}.`);
        continue;
      }

      const paidKobo = existingAllocations
        .filter((a) => a.obligation_id === obligation.id)
        .reduce((sum, a) => sum + toKobo(a.amount_allocated), 0n);

      const batchAllocatedKobo = pendingAllocationsKobo.get(obligation.id) ?? 0n;
      const dueKobo = toKobo(obligation.amount_due);
      const waivedKobo = toKobo(obligation.amount_waived ?? 0);
      const outstandingKobo = dueKobo - paidKobo - waivedKobo - batchAllocatedKobo;

      if (outstandingKobo <= 0n) {
        warnings.push(`Obligation for ${month} is already settled or waived.`);
        continue;
      }

      totalSuggestedKobo += outstandingKobo;
      matchedAllocations.push({
        obligationId: obligation.id,
        dueName: obligation.dues.name,
        billingPeriod: obligation.billing_period,
        amount: fromKobo(outstandingKobo),
      });
    }

    for (const customName of customDueNames) {
      const normalized = String(customName || '')
        .trim()
        .toLowerCase();
      if (!normalized) continue;

      const obligation = (obligations || []).find(
        (o) => o.dues.due_type === 'custom' && o.dues.name.toLowerCase() === normalized
      );

      if (!obligation) {
        errors.push(`No custom due obligation matching "${customName}" found.`);
        continue;
      }

      const paidKobo = existingAllocations
        .filter((a) => a.obligation_id === obligation.id)
        .reduce((sum, a) => sum + toKobo(a.amount_allocated), 0n);

      const batchAllocatedKobo = pendingAllocationsKobo.get(obligation.id) ?? 0n;
      const dueKobo = toKobo(obligation.amount_due);
      const waivedKobo = toKobo(obligation.amount_waived ?? 0);
      const outstandingKobo = dueKobo - paidKobo - waivedKobo - batchAllocatedKobo;

      if (outstandingKobo <= 0n) {
        warnings.push(`Custom due "${obligation.dues.name}" is already settled or waived.`);
        continue;
      }

      totalSuggestedKobo += outstandingKobo;
      matchedAllocations.push({
        obligationId: obligation.id,
        dueName: obligation.dues.name,
        billingPeriod: null,
        amount: fromKobo(outstandingKobo),
      });
    }

    // Specific-obligation payments take precedence over months/custom dues.
    const requestedObligationIds = Array.isArray(raw?.obligationIds)
      ? raw.obligationIds.filter((id) => typeof id === 'string' && id.trim())
      : [];
    if (requestedObligationIds.length > 0) {
      matchedAllocations.length = 0;
      totalSuggestedKobo = 0n;
      errors.length = 0;
      warnings.length = 0;
      for (const obligationId of requestedObligationIds) {
        const obligation = (obligations || []).find((o) => o.id === obligationId);
        if (!obligation) {
          errors.push(`Obligation "${obligationId}" was not found for this member.`);
          continue;
        }
        const paidKobo = existingAllocations
          .filter((a) => a.obligation_id === obligation.id)
          .reduce((sum, a) => sum + toKobo(a.amount_allocated), 0n);
        const batchAllocatedKobo = pendingAllocationsKobo.get(obligation.id) ?? 0n;
        const outstandingKobo =
          toKobo(obligation.amount_due) -
          toKobo(obligation.amount_waived ?? 0) -
          paidKobo -
          batchAllocatedKobo;
        if (outstandingKobo <= 0n) {
          warnings.push(`Obligation "${obligation.dues.name}" is already settled or waived.`);
          continue;
        }
        totalSuggestedKobo += outstandingKobo;
        matchedAllocations.push({
          obligationId: obligation.id,
          dueName: obligation.dues.name,
          billingPeriod: obligation.billing_period || null,
          amount: fromKobo(outstandingKobo),
        });
      }
    }

    if (
      raw?.payAllOutstanding === true &&
      months.length === 0 &&
      customDueNames.length === 0 &&
      requestedObligationIds.length === 0
    ) {
      for (const obligation of obligations || []) {
        const paidKobo = existingAllocations
          .filter((a) => a.obligation_id === obligation.id)
          .reduce((sum, a) => sum + toKobo(a.amount_allocated), 0n);

        const batchAllocatedKobo = pendingAllocationsKobo.get(obligation.id) ?? 0n;
        const dueKobo = toKobo(obligation.amount_due);
        const waivedKobo = toKobo(obligation.amount_waived ?? 0);
        const outstandingKobo = dueKobo - paidKobo - waivedKobo - batchAllocatedKobo;

        if (outstandingKobo <= 0n) continue;

        totalSuggestedKobo += outstandingKobo;
        matchedAllocations.push({
          obligationId: obligation.id,
          dueName: obligation.dues.name,
          billingPeriod: obligation.billing_period || null,
          amount: fromKobo(outstandingKobo),
        });
      }

      if (matchedAllocations.length === 0) {
        warnings.push('All obligations for this member are already settled or waived.');
      }
    }

    let finalAmountKobo = totalSuggestedKobo;
    if (raw?.amount !== undefined && raw?.amount !== null) {
      try {
        const explicitKobo = toKobo(raw.amount, 'Parsed amount');
        if (explicitKobo > 0n) {
          finalAmountKobo = explicitKobo;
          if (explicitKobo < totalSuggestedKobo) {
            warnings.push(
              `Explicit amount (${fromKobo(explicitKobo)}) is less than matched obligations (${fromKobo(totalSuggestedKobo)}). Adjust allocations before approving.`
            );
          } else if (explicitKobo > totalSuggestedKobo) {
            warnings.push(
              `Explicit amount (${fromKobo(explicitKobo)}) exceeds matched obligations; ${fromKobo(explicitKobo - totalSuggestedKobo)} will remain as unapplied credit.`
            );
          }
        }
      } catch (e) {
        errors.push(e.message);
      }
    }

    if (matchedAllocations.length === 0 && errors.length === 0) {
      warnings.push('No unpaid obligations matched for this member.');
    }

    const entryPaymentMethod = VALID_PAYMENT_METHODS.has(raw?.paymentMethod)
      ? raw.paymentMethod
      : paymentMethod;
    const isValid = errors.length === 0 && matchedAllocations.length > 0 && finalAmountKobo > 0n;

    if (isValid) {
      for (const alloc of matchedAllocations) {
        const prev = pendingAllocationsKobo.get(alloc.obligationId) ?? 0n;
        pendingAllocationsKobo.set(alloc.obligationId, prev + toKobo(alloc.amount));
      }
    }

    previewItems.push({
      stateCode,
      fullName: member.full_name,
      membershipId: membership.id,
      paymentMethod: entryPaymentMethod,
      notes: raw?.notes || null,
      valid: isValid,
      errors,
      warnings,
      allocations: matchedAllocations,
      suggestedAmountReceived: fromKobo(finalAmountKobo),
    });
  }

  return {
    provider,
    summary: {
      totalParsed: previewItems.length,
      readyCount: previewItems.filter((i) => i.valid).length,
      errorCount: previewItems.filter((i) => i.errors.length > 0).length,
    },
    items: previewItems,
  };
}

export async function parseBulkPayments({ groupId, text, provider, paymentMethod }) {
  const aiResult = await parsePaymentTextWithAI(text, provider);
  return validateAndPreviewBulkPayments({
    groupId,
    rawEntries: aiResult.entries,
    provider: aiResult.provider,
    paymentMethod,
  });
}

export async function executeApprovedBulkPayments({ groupId, items, recordedBy }) {
  const results = [];
  let succeededCount = 0;
  let failedCount = 0;

  for (const item of items) {
    try {
      const payment = await recordPayment({
        groupId,
        stateCode: item.stateCode,
        amountReceived: item.amountReceived,
        paymentMethod: item.paymentMethod || 'bank_transfer',
        reference: item.reference || null,
        recordedBy,
        allocations: item.allocations || [],
      });

      succeededCount++;
      results.push({
        stateCode: item.stateCode,
        status: 'success',
        payment,
      });
    } catch (error) {
      failedCount++;
      results.push({
        stateCode: item.stateCode,
        status: 'error',
        message: error.message,
      });
    }
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: recordedBy,
    action: 'ai_bulk_payments_executed',
    entity_type: 'payments',
    new_values: {
      total_items: items.length,
      succeeded_count: succeededCount,
      failed_count: failedCount,
      items: results.map((r) => ({
        stateCode: r.stateCode || null,
        status: r.status,
        message: r.message || null,
        paymentId: r.payment?.new_payment_id || r.payment?.id || null,
      })),
    },
  });

  if (auditError) {
    console.error('Failed to log bulk payment execution:', auditError.message);
  }

  return {
    totalItems: items.length,
    succeededCount,
    failedCount,
    results,
  };
}

export async function validateAndPreviewBulkMembers({ groupId, rawEntries }) {
  const normalizedEntries = (rawEntries || []).map((raw) => ({
    stateCode: typeof raw?.stateCode === 'string' ? raw.stateCode.trim().toUpperCase() : '',
    callUpNumber: normalizeCallUpNumber(raw?.callUpNumber),
    fullName: normalizeFullName(raw?.fullName),
    phoneNumber: typeof raw?.phoneNumber === 'string' ? raw.phoneNumber.trim() : '',
    joinedOn: typeof raw?.joinedOn === 'string' ? raw.joinedOn.trim() : '',
    serviceEndDate: typeof raw?.serviceEndDate === 'string' ? raw.serviceEndDate.trim() : '',
    batch: typeof raw?.batch === 'string' ? raw.batch.trim().toUpperCase() : '',
  }));

  const uniqueStateCodes = [...new Set(normalizedEntries.map((e) => e.stateCode).filter(Boolean))];
  const uniqueCallUps = [...new Set(normalizedEntries.map((e) => e.callUpNumber).filter(Boolean))];

  const existingStateCodes = new Set();
  const existingCallUps = new Set();

  if (uniqueStateCodes.length > 0) {
    const { data, error } = await supabase
      .from('members')
      .select('state_code')
      .in('state_code', uniqueStateCodes);
    if (error) throw error;
    for (const row of data || []) {
      existingStateCodes.add(row.state_code);
    }
  }

  if (uniqueCallUps.length > 0) {
    const { data, error } = await supabase
      .from('members')
      .select('call_up_number')
      .in('call_up_number', uniqueCallUps);
    if (error) throw error;
    for (const row of data || []) {
      existingCallUps.add(row.call_up_number);
    }
  }

  const seenStateCodes = new Set();
  const seenCallUps = new Set();
  const items = [];

  for (const entry of normalizedEntries) {
    const errors = [];

    if (!entry.stateCode) errors.push('Missing State Code.');
    if (!entry.callUpNumber) errors.push('Missing Call-up Number.');
    if (!entry.fullName) errors.push('Missing Full Name.');
    if (!entry.phoneNumber) errors.push('Missing Phone Number.');

    if (!entry.joinedOn || !isValidIsoDate(entry.joinedOn)) {
      errors.push('Invalid or missing Joined Date (expected YYYY-MM-DD).');
    }
    if (!entry.serviceEndDate || !isValidIsoDate(entry.serviceEndDate)) {
      errors.push('Invalid or missing Passing-Out Date (expected YYYY-MM-DD).');
    }
    if (
      entry.joinedOn &&
      entry.serviceEndDate &&
      isValidIsoDate(entry.joinedOn) &&
      isValidIsoDate(entry.serviceEndDate) &&
      entry.serviceEndDate < entry.joinedOn
    ) {
      errors.push('Passing-Out Date cannot precede Joined Date.');
    }

    if (!entry.batch) {
      errors.push('Missing Batch (expected A1, A2, B1, B2, C1 or C2).');
    } else {
      try {
        validateMemberBatch(entry.batch, entry.stateCode);
      } catch (batchError) {
        errors.push(batchError.message);
      }
    }

    if (entry.stateCode) {
      if (seenStateCodes.has(entry.stateCode)) {
        errors.push(`Duplicate State Code "${entry.stateCode}" in this prompt.`);
      } else {
        seenStateCodes.add(entry.stateCode);
      }
      if (existingStateCodes.has(entry.stateCode)) {
        errors.push(`State Code "${entry.stateCode}" is already registered.`);
      }
    }

    if (entry.callUpNumber) {
      if (seenCallUps.has(entry.callUpNumber)) {
        errors.push(`Duplicate Call-up Number "${entry.callUpNumber}" in this prompt.`);
      } else {
        seenCallUps.add(entry.callUpNumber);
      }
      if (existingCallUps.has(entry.callUpNumber)) {
        errors.push(`Call-up Number "${entry.callUpNumber}" is already registered.`);
      }
    }

    items.push({
      ...entry,
      groupId,
      valid: errors.length === 0,
      errors,
      warnings: [],
    });
  }

  return {
    summary: {
      totalParsed: items.length,
      readyCount: items.filter((i) => i.valid).length,
      errorCount: items.filter((i) => i.errors.length > 0).length,
    },
    items,
  };
}

export async function executeApprovedBulkMembers({ groupId, items, actorId }) {
  const results = [];
  let succeededCount = 0;
  let failedCount = 0;

  for (const item of items) {
    try {
      const member = await registerMember({
        stateCode: item.stateCode,
        callUpNumber: item.callUpNumber,
        fullName: item.fullName,
        phoneNumber: item.phoneNumber,
        groupId,
        joinedOn: item.joinedOn,
        serviceEndDate: item.serviceEndDate,
        batch: item.batch || undefined,
      });
      succeededCount++;
      results.push({
        stateCode: item.stateCode,
        fullName: item.fullName,
        status: 'success',
        member,
      });
    } catch (error) {
      failedCount++;
      results.push({
        stateCode: item.stateCode,
        fullName: item.fullName,
        status: 'error',
        message: error.message,
      });
    }
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'ai_bulk_members_executed',
    entity_type: 'members',
    new_values: {
      total_items: items.length,
      succeeded_count: succeededCount,
      failed_count: failedCount,
      items: results.map((r) => ({
        stateCode: r.stateCode || null,
        fullName: r.fullName || null,
        status: r.status,
        message: r.message || null,
      })),
    },
  });

  if (auditError) {
    console.error('Failed to log bulk member execution:', auditError.message);
  }

  return {
    totalItems: items.length,
    succeededCount,
    failedCount,
    results,
  };
}

async function executeSimpleEntryTasks({ intent, provider, entries = [], runEntry }) {
  const items = [];
  let executedCount = 0;
  let failedCount = 0;

  for (const entry of entries) {
    try {
      const result = (await runEntry(entry)) || {};
      items.push({
        stateCode: entry.stateCode || result.stateCode || null,
        fullName: entry.fullName || result.fullName || null,
        ...result,
        executionStatus: 'executed',
        executionMessage: result.executionMessage || null,
      });
      executedCount++;
    } catch (error) {
      items.push({
        stateCode: entry.stateCode || null,
        fullName: entry.fullName || null,
        executionStatus: 'failed',
        executionMessage: error.message,
        errors: [error.message],
      });
      failedCount++;
    }
  }

  return {
    intent,
    provider,
    summary: {
      totalParsed: entries.length,
      executedCount,
      duplicateCount: 0,
      skippedCount: 0,
      failedCount,
    },
    items,
  };
}

async function resolveReverseTarget(entry, groupId, recentActions = []) {
  let actionIntent = entry.actionIntent;
  let updatedObligations = null;

  const needsRef =
    entry.ref === 'last' || (!actionIntent && !hasText(entry.paymentId) && !hasIdentity(entry));
  if (needsRef && recentActions.length) {
    const candidates = [...recentActions].reverse();
    const ref = actionIntent ? candidates.find((a) => a.intent === actionIntent) : candidates[0];
    if (ref) {
      actionIntent = actionIntent || ref.intent;
      if (!hasText(entry.stateCode)) entry = { ...entry, stateCode: ref.stateCode };
      if (!hasText(entry.paymentId) && ref.paymentId) entry = { ...entry, paymentId: ref.paymentId };
      updatedObligations = ref.updatedObligations || null;
    }
  }

  if (!actionIntent) {
    if (hasText(entry.paymentId)) actionIntent = 'record_payments';
    else if (updatedObligations?.length) actionIntent = 'update_dues_status';
    else actionIntent = 'record_payments';
  }

  if (actionIntent === 'record_payments') {
    let { paymentId } = entry;
    let { stateCode } = entry;
    if (!paymentId) {
      const membershipId = await resolveMembershipId(groupId, stateCode);
      if (!membershipId) throw new Error('Member not found in this CDS group.');
      const months = [
        ...(Array.isArray(entry.months) ? entry.months : []),
        ...(entry.month ? [entry.month] : []),
      ].filter(Boolean);
      const { data: payments, error } = await supabase
        .from('payments')
        .select('id, amount_received, received_at, payment_allocations(obligation_id, payment_obligations(billing_period))')
        .eq('membership_id', membershipId)
        .order('received_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      let candidates = payments || [];
      if (months.length) {
        candidates = candidates.filter((p) =>
          (p.payment_allocations || []).some((a) =>
            months.includes(String(a.payment_obligations?.billing_period || '').slice(0, 7))
          )
        );
      }
      if (entry.amount !== null && entry.amount !== undefined) {
        candidates = candidates.filter(
          (p) => Number(p.amount_received) === Number(entry.amount)
        );
      }
      if (candidates.length !== 1) {
        throw new Error(
          `Could not uniquely identify the payment to reverse (${candidates.length} matches). Please specify the month or amount.`
        );
      }
      paymentId = candidates[0].id;
    } else {
      const { data: payment } = await supabase
        .from('payments')
        .select('memberships!inner(members(state_code))')
        .eq('id', paymentId)
        .eq('memberships.cds_group_id', groupId)
        .maybeSingle();
      stateCode = stateCode || payment?.memberships?.members?.state_code || null;
    }
    return { actionIntent, paymentId, stateCode };
  }

  if (actionIntent === 'register_members') {
    return { actionIntent, stateCode: entry.stateCode };
  }

  if (actionIntent === 'update_dues_status') {
    const membershipId = await resolveMembershipId(groupId, entry.stateCode);
    if (!membershipId) throw new Error('Member not found in this CDS group.');
    let targets = (updatedObligations || []).map((o) => ({
      obligationId: o.obligationId,
      previousStatus: entry.previousStatus || o.previousStatus,
    }));
    if (!targets.length) {
      const months = [
        ...(Array.isArray(entry.months) ? entry.months : []),
        ...(entry.month ? [entry.month] : []),
      ];
      const customDueNames = (entry.customDueNames || []).map((n) => String(n).toLowerCase());
      const { data: obligations, error } = await supabase
        .from('payment_obligations')
        .select('id, billing_period, dues!inner(name, due_type)')
        .eq('membership_id', membershipId);
      if (error) throw error;
      targets = (obligations || [])
        .filter((ob) => {
          if (Array.isArray(entry.obligationIds) && entry.obligationIds.includes(ob.id)) return true;
          if (ob.dues?.due_type === 'monthly' && ob.billing_period) {
            return months.includes(ob.billing_period.slice(0, 7));
          }
          if (ob.dues?.due_type === 'custom') {
            return customDueNames.includes(String(ob.dues.name || '').toLowerCase());
          }
          return false;
        })
        .map((ob) => ({ obligationId: ob.id, previousStatus: entry.previousStatus }));
    }
    return { actionIntent, membershipId, stateCode: entry.stateCode, targets };
  }

  throw new Error(`Unsupported action intent "${actionIntent}" for reversal.`);
}

async function executeReverseAction({ groupId, role, actorId, entries = [], provider, recentActions = [] }) {
  const items = [];
  let executedCount = 0;
  let failedCount = 0;

  for (const entry of entries) {
    try {
      const target = await resolveReverseTarget({ ...entry }, groupId, recentActions);
      assertRoleCanExecuteIntent(role, target.actionIntent);

      if (target.actionIntent === 'record_payments') {
        await reverseAiAssistAction({
          groupId,
          role,
          actorId,
          intent: 'record_payments',
          paymentId: target.paymentId,
        });
        items.push({
          stateCode: target.stateCode || entry.stateCode || null,
          fullName: entry.fullName || null,
          paymentId: target.paymentId,
          executionStatus: 'executed',
          executionMessage: 'Payment reversed',
        });
      } else if (target.actionIntent === 'register_members') {
        await reverseAiAssistAction({
          groupId,
          role,
          actorId,
          intent: 'register_members',
          stateCode: target.stateCode,
        });
        items.push({
          stateCode: target.stateCode,
          fullName: entry.fullName || null,
          executionStatus: 'executed',
          executionMessage: 'Registration reversed',
        });
      } else {
        if (!target.targets?.length || target.targets.some((t) => !t.previousStatus)) {
          throw new Error(
            'Cannot reverse this dues update: the previous status of the obligation(s) is unknown. Please state what it was before (paid, unpaid, or waived).'
          );
        }
        for (const t of target.targets) {
          if (t.previousStatus === 'partially_paid') {
            throw new Error(
              'Cannot automatically restore a partially-paid status. Please handle this obligation manually.'
            );
          }
          await updateMemberObligationStatus({
            groupId,
            membershipId: target.membershipId,
            obligationId: t.obligationId,
            status: t.previousStatus,
            actorId,
          });
        }
        items.push({
          stateCode: target.stateCode || entry.stateCode || null,
          fullName: entry.fullName || null,
          updatedObligations: target.targets.map((t) => ({
            obligationId: t.obligationId,
            previousStatus: t.previousStatus,
            targetStatus: t.previousStatus,
          })),
          executionStatus: 'executed',
          executionMessage: 'Dues status restored',
        });
      }
      executedCount++;
    } catch (error) {
      items.push({
        stateCode: entry.stateCode || null,
        fullName: entry.fullName || null,
        executionStatus: 'failed',
        executionMessage: error.message,
        errors: [error.message],
      });
      failedCount++;
    }
  }

  return {
    intent: 'reverse_action',
    provider,
    summary: {
      totalParsed: entries.length,
      executedCount,
      duplicateCount: 0,
      skippedCount: 0,
      failedCount,
    },
    items,
  };
}

async function executeAiIntent({
  groupId,
  role,
  actorId,
  intent,
  entries,
  provider,
  paymentMethod = 'bank_transfer',
  recentActions = [],
}) {
  if (intent === 'reverse_action') {
    return executeReverseAction({ groupId, role, actorId, entries, provider, recentActions });
  }

  assertRoleCanExecuteIntent(role, intent);

  if (intent === 'update_member_details') {
    return executeSimpleEntryTasks({
      intent,
      provider,
      entries,
      runEntry: async (entry) => {
        const membershipId = await resolveMembershipId(groupId, entry.stateCode);
        if (!membershipId) throw new Error('Member not found in this CDS group.');
        const result = await updateMemberDetails({
          groupId,
          membershipId,
          stateCode: hasText(entry.stateCode) ? entry.stateCode : undefined,
          callUpNumber: hasText(entry.callUpNumber) ? entry.callUpNumber : undefined,
          fullName: hasText(entry.fullName) ? entry.fullName : undefined,
          phoneNumber: hasText(entry.phoneNumber) ? entry.phoneNumber : undefined,
          joinedOn: hasText(entry.joinedOn) ? entry.joinedOn : undefined,
          serviceEndDate: hasText(entry.serviceEndDate) ? entry.serviceEndDate : undefined,
          batch: hasText(entry.batch) ? entry.batch : undefined,
          actorId,
        });
        return { executionMessage: 'Member details updated', updated: result.updated };
      },
    });
  }

  if (intent === 'mark_relocated') {
    return executeSimpleEntryTasks({
      intent,
      provider,
      entries,
      runEntry: async (entry) => {
        const membershipId = await resolveMembershipId(groupId, entry.stateCode);
        if (!membershipId) throw new Error('Member not found in this CDS group.');
        await relocateMember({
          groupId,
          membershipId,
          relocationDate: entry.relocationDate,
          actorId,
        });
        return { executionMessage: `Marked relocated on ${entry.relocationDate}` };
      },
    });
  }

  if (intent === 'clear_member') {
    return executeSimpleEntryTasks({
      intent,
      provider,
      entries,
      runEntry: async (entry) => {
        const membershipId = await resolveMembershipId(groupId, entry.stateCode);
        if (!membershipId) throw new Error('Member not found in this CDS group.');
        await clearMember({ groupId, membershipId, actorId });
        return { executionMessage: 'Member cleared' };
      },
    });
  }

  if (intent === 'generate_advance_obligation') {
    return executeSimpleEntryTasks({
      intent,
      provider,
      entries,
      runEntry: async (entry) => {
        const result = await generateMemberAdvanceMonth({
          groupId,
          stateCode: entry.stateCode,
          month: entry.month,
          actorId,
        });
        return {
          obligationId: result.obligationId,
          billingPeriod: result.billingPeriod,
          executionMessage: result.created
            ? `${result.billingPeriod} obligation generated (${result.amountDue})`
            : `${result.billingPeriod} obligation already exists`,
        };
      },
    });
  }

  if (intent === 'register_members') {
    const preview = await validateAndPreviewBulkMembers({
      groupId,
      rawEntries: entries,
    });
    const validItems = preview.items.filter((item) => item.valid);
    const execution =
      validItems.length > 0
        ? await executeApprovedBulkMembers({ groupId, items: validItems, actorId })
        : { totalItems: 0, succeededCount: 0, failedCount: 0, results: [] };

    let execCursor = 0;
    const items = preview.items.map((item) => {
      if (!item.valid) {
        return { ...item, executionStatus: 'skipped', skipKind: classifySkippedItem(item) };
      }
      const execResult = execution.results[execCursor++];
      return {
        ...item,
        executionStatus: execResult?.status === 'success' ? 'executed' : 'failed',
        executionMessage: execResult?.message || null,
      };
    });

    const { duplicateCount, skippedCount } = countSkippedKinds(items);

    return {
      intent,
      provider,
      summary: {
        totalParsed: preview.summary.totalParsed,
        executedCount: execution.succeededCount,
        duplicateCount,
        skippedCount,
        failedCount: execution.failedCount,
      },
      items,
    };
  }

  if (intent === 'update_dues_status') {
    const dueEntries = Array.isArray(entries) ? entries : [];
    const items = [];
    let executedCount = 0;
    let duplicateCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const raw of dueEntries) {
      const stateCode = typeof raw?.stateCode === 'string' ? raw.stateCode.trim().toUpperCase() : '';
      const targetStatus = ['waived', 'unpaid', 'paid'].includes(raw?.targetStatus)
        ? raw.targetStatus
        : 'waived';
      const months = Array.isArray(raw?.months)
        ? raw.months.map((m) => String(m || '').trim()).filter((m) => MONTH_REGEX.test(m))
        : [];
      const customDueNames = Array.isArray(raw?.customDueNames)
        ? raw.customDueNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const applyToAll = raw?.applyToAll === true || (months.length === 0 && customDueNames.length === 0);

      if (!stateCode) {
        skippedCount++;
        items.push({
          stateCode: '—',
          targetStatus,
          executionStatus: 'skipped',
          skipKind: 'skipped',
          errors: ['Missing State Code.'],
        });
        continue;
      }

      const { data: member, error: memberErr } = await supabase
        .from('members')
        .select('id, state_code, full_name')
        .eq('state_code', stateCode)
        .maybeSingle();

      if (memberErr || !member) {
        failedCount++;
        items.push({
          stateCode,
          targetStatus,
          executionStatus: 'failed',
          errors: [`Member with State Code "${stateCode}" not found.`],
        });
        continue;
      }

      const { data: membership, error: memErr } = await supabase
        .from('memberships')
        .select('id')
        .eq('member_id', member.id)
        .eq('cds_group_id', groupId)
        .eq('status', 'active')
        .maybeSingle();

      if (memErr || !membership) {
        failedCount++;
        items.push({
          stateCode,
          fullName: member.full_name,
          targetStatus,
          executionStatus: 'failed',
          errors: ['No active membership found in this CDS group.'],
        });
        continue;
      }

      const { data: obligations, error: obErr } = await supabase
        .from('payment_obligations')
        .select(
          'id, billing_period, amount_due, amount_waived, dues!inner(name, due_type), payment_allocations(amount_allocated)'
        )
        .eq('membership_id', membership.id);

      if (obErr) {
        failedCount++;
        items.push({
          stateCode,
          fullName: member.full_name,
          targetStatus,
          executionStatus: 'failed',
          errors: [obErr.message],
        });
        continue;
      }

      const requestedObligationIds = Array.isArray(raw?.obligationIds)
        ? raw.obligationIds.filter((id) => typeof id === 'string' && id.trim())
        : [];
      const matched = (obligations || []).filter((ob) => {
        if (requestedObligationIds.length > 0) return requestedObligationIds.includes(ob.id);
        if (applyToAll) return true;
        if (ob.dues.due_type === 'monthly' && ob.billing_period) {
          return months.includes(ob.billing_period.slice(0, 7));
        }
        if (ob.dues.due_type === 'custom') {
          return customDueNames.includes(String(ob.dues.name || '').trim().toLowerCase());
        }
        return false;
      });

      if (matched.length === 0) {
        skippedCount++;
        items.push({
          stateCode,
          fullName: member.full_name,
          targetStatus,
          executionStatus: 'skipped',
          skipKind: 'skipped',
          warnings: ['No matching dues obligations found.'],
        });
        continue;
      }

      try {
        const updatedObligations = [];
        const warnings = [];
        for (const ob of matched) {
          const dueKobo = toKobo(ob.amount_due, 'Obligation amount');
          const waivedKobo = toKobo(ob.amount_waived ?? 0, 'Waived amount');
          const paidKobo = (ob.payment_allocations || []).reduce(
            (sum, a) => sum + toKobo(a.amount_allocated ?? 0, 'Allocated amount'),
            0n
          );
          const outstandingKobo = dueKobo - paidKobo - waivedKobo;
          let currentStatus = 'unpaid';
          if (outstandingKobo <= 0n) {
            currentStatus = paidKobo === 0n ? 'waived' : 'paid';
          } else if (paidKobo > 0n) {
            currentStatus = 'partially_paid';
          }

          if (currentStatus === targetStatus) {
            warnings.push(
              `${ob.dues.name}${ob.billing_period ? ` (${ob.billing_period.slice(0, 7)})` : ''} is already ${targetStatus}.`
            );
            continue;
          }

          await updateMemberObligationStatus({
            groupId,
            membershipId: membership.id,
            obligationId: ob.id,
            status: targetStatus,
            actorId,
          });
          updatedObligations.push({
            obligationId: ob.id,
            dueName: ob.dues.name,
            billingPeriod: ob.billing_period || null,
            targetStatus,
            previousStatus: currentStatus,
          });
        }

        if (updatedObligations.length === 0) {
          // Every matched obligation was already in the target status.
          duplicateCount++;
          items.push({
            stateCode,
            fullName: member.full_name,
            targetStatus,
            executionStatus: 'skipped',
            skipKind: 'duplicate',
            warnings,
          });
        } else {
          executedCount++;
          items.push({
            stateCode,
            fullName: member.full_name,
            membershipId: membership.id,
            targetStatus,
            updatedObligations,
            warnings,
            executionStatus: 'executed',
          });
        }
      } catch (err) {
        failedCount++;
        items.push({
          stateCode,
          fullName: member.full_name,
          targetStatus,
          executionStatus: 'failed',
          executionMessage: err.message,
        });
      }
    }

    return {
      intent,
      provider,
      summary: {
        totalParsed: dueEntries.length,
        executedCount,
        duplicateCount,
        skippedCount,
        failedCount,
      },
      items,
    };
  }

  const preview = await validateAndPreviewBulkPayments({
    groupId,
    rawEntries: entries,
    provider,
    paymentMethod,
  });
  const validItems = preview.items.filter((item) => item.valid);
  const execution =
    validItems.length > 0
      ? await executeApprovedBulkPayments({
          groupId,
          items: validItems.map((item) => ({
            stateCode: item.stateCode,
            amountReceived: Number(item.suggestedAmountReceived),
            paymentMethod: item.paymentMethod,
            notes: item.notes,
            allocations: item.allocations.map((a) => ({
              obligationId: a.obligationId,
              amount: Number(a.amount),
            })),
          })),
          recordedBy: actorId,
        })
      : { totalItems: 0, succeededCount: 0, failedCount: 0, results: [] };

  let execCursor = 0;
  const items = preview.items.map((item) => {
    if (!item.valid) {
      return { ...item, executionStatus: 'skipped', skipKind: classifySkippedItem(item) };
    }
    const execResult = execution.results[execCursor++];
    return {
      ...item,
      paymentId:
        execResult?.payment?.new_payment_id || execResult?.payment?.id || execResult?.paymentId || null,
      executionStatus: execResult?.status === 'success' ? 'executed' : 'failed',
      executionMessage: execResult?.message || null,
    };
  });

  const { duplicateCount, skippedCount } = countSkippedKinds(items);

  return {
    intent,
    provider,
    summary: {
      totalParsed: preview.summary.totalParsed,
      executedCount: execution.succeededCount,
      duplicateCount,
      skippedCount,
      failedCount: execution.failedCount,
    },
    items,
  };
}

// Single-shot runner kept for backwards compatibility (POST /ai-assist/run).
export async function runAiAssistTask({
  groupId,
  role,
  actorId,
  text,
  paymentMethod = 'bank_transfer',
}) {
  const aiResult = await parseAiAssistText(text);
  return executeAiIntent({
    groupId,
    role,
    actorId,
    intent: aiResult.intent,
    entries: aiResult.entries,
    provider: aiResult.provider,
    paymentMethod,
  });
}

const MAX_CHAT_MESSAGES = 20;

// Sanitizes client-supplied chat history into clean user/assistant turns for
// the model: trims content, drops anything malformed, ensures the history
// starts with a user turn (Gemini requirement), and keeps the most recent
// MAX_CHAT_MESSAGES turns.
export function normalizeChatMessages(messages) {
  if (!Array.isArray(messages)) return [];

  const cleaned = messages
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim()
    )
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 8000) }));

  while (cleaned.length > 0 && cleaned[0].role === 'assistant') {
    cleaned.shift();
  }

  return cleaned.slice(-MAX_CHAT_MESSAGES);
}

// Lightweight live snapshot of the group, injected into the chat prompt so
// the assistant can answer data questions (member counts, collections,
// outstanding dues) without inventing figures.
async function buildGroupChatContext(groupId) {
  const now = new Date();
  const currentMonth = now.toISOString().slice(0, 7);
  const [yearStr, monthStr] = currentMonth.split('-');
  const nextYear = Number(monthStr) === 12 ? Number(yearStr) + 1 : Number(yearStr);
  const nextMonth = Number(monthStr) === 12 ? 1 : Number(monthStr) + 1;
  const monthStart = `${currentMonth}-01T00:00:00.000Z`;
  const nextMonthStart = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00.000Z`;
  const today = now.toISOString().slice(0, 10);

  const [groupRes, membershipsRes, rpcRes, monthPaymentsRes, leadershipRes, adminRolesRes] =
    await Promise.all([
    supabase.from('cds_groups').select('name').eq('id', groupId).maybeSingle(),
    supabase
      .from('memberships')
      .select('status, service_end_date')
      .eq('cds_group_id', groupId)
      .in('status', ['active', 'completed']),
    supabase.rpc('get_group_overall_financials', { p_group_id: groupId }),
    supabase
      .from('payments')
      .select('amount_received, memberships!inner(cds_group_id)')
      .eq('memberships.cds_group_id', groupId)
      .gte('received_at', monthStart)
      .lt('received_at', nextMonthStart),
    supabase
      .from('leadership_assignments')
      .select(
        'position, starts_on, memberships!inner(status, members!inner(state_code, full_name))'
      )
      .eq('cds_group_id', groupId)
      .is('ends_on', null)
      .order('starts_on', { ascending: false }),
    supabase
      .from('cds_group_admins')
      .select(
        'role, granted_at, memberships!inner(cds_group_id, members!inner(state_code, full_name))'
      )
      .eq('memberships.cds_group_id', groupId)
      .is('revoked_at', null)
      .order('granted_at', { ascending: false }),
  ]);

  if (membershipsRes.error) throw membershipsRes.error;
  if (monthPaymentsRes.error) throw monthPaymentsRes.error;

  const rows = membershipsRes.data || [];
  const passedOut = rows.filter(
    (m) => m.status === 'completed' || (m.service_end_date && m.service_end_date < today)
  ).length;
  const monthCollectedKobo = (monthPaymentsRes.data || []).reduce(
    (sum, p) => sum + toKobo(p.amount_received ?? 0),
    0n
  );

  const rpcRow = !rpcRes.error && Array.isArray(rpcRes.data) ? rpcRes.data[0] : null;

  if (leadershipRes.error) {
    console.error('Failed to load leadership for AI chat context:', leadershipRes.error.message);
  }
  if (adminRolesRes.error) {
    console.error('Failed to load admin roles for AI chat context:', adminRolesRes.error.message);
  }

  const currentLeadership = (leadershipRes.data || []).map((row) => ({
    position: row.position,
    fullName: row.memberships?.members?.full_name ?? null,
    stateCode: row.memberships?.members?.state_code ?? null,
    membershipStatus: row.memberships?.status ?? null,
    startsOn: row.starts_on,
  }));

  const activeAdminRoles = (adminRolesRes.data || []).map((row) => ({
    role: row.role,
    fullName: row.memberships?.members?.full_name ?? null,
    stateCode: row.memberships?.members?.state_code ?? null,
    grantedAt: row.granted_at,
  }));

  return {
    groupName: groupRes.data?.name ?? null,
    currentMonth,
    totalCurrentMembers: rows.length,
    activeMembers: rows.filter((m) => m.status === 'active').length,
    notPassedOut: rows.length - passedOut,
    passedOut,
    membersWithOutstandingDues: rpcRow ? Number(rpcRow.members_with_outstanding_dues ?? 0) : null,
    currentMonthCollectedNaira: fromKobo(monthCollectedKobo),
    totalCollectedNaira: rpcRow ? fromKobo(toKobo(rpcRow.total_amount_collected ?? 0)) : null,
    totalOutstandingNaira: rpcRow ? fromKobo(toKobo(rpcRow.total_outstanding ?? 0)) : null,
    currentLeadership,
    activeAdminRoles,
  };
}

const MAX_CHAT_TOOL_ROUNDS = 6;

// Answers a "chat" question with the Gemini tool-calling loop: the model may
// request group-scoped data tools (executed via executeAiChatTool, always
// bound to the caller's groupId), sees the results, and replies in plain
// text. Falls back to a no-tools final call if the round limit is hit.
async function answerChatQuestion({ groupId, history, groupContext }) {
  const contents = history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  const systemText = buildAiChatAnswerSystemPrompt(groupContext);

  for (let round = 0; round < MAX_CHAT_TOOL_ROUNDS; round++) {
    const turn = await callGeminiChatTurn({
      contents,
      systemText,
      tools: AI_CHAT_TOOL_DECLARATIONS,
    });

    if (turn.functionCalls.length === 0) {
      return (
        turn.text.trim() ||
        "I'm here to help with questions about this group — try asking about members, payments, dues, or clearance."
      );
    }

    contents.push({ role: 'model', parts: turn.parts });

    const functionResponses = [];
    for (const call of turn.functionCalls) {
      const result = await executeAiChatTool({ groupId, name: call.name, args: call.args });
      functionResponses.push({
        functionResponse: { name: call.name, response: { result } },
      });
    }
    contents.push({ role: 'user', parts: functionResponses });
  }

  // Tool-round limit reached: one final no-tools call to summarize what was
  // gathered. If that still yields nothing usable, be honest about it.
  contents.push({
    role: 'user',
    parts: [
      {
        text: 'You have gathered enough information. Answer the user now based only on the tool results above, without requesting more tools.',
      },
    ],
  });
  const finalTurn = await callGeminiChatTurn({ contents, systemText });
  return (
    finalTurn.text.trim() ||
    "I looked into that but couldn't pull the answer together — please try rephrasing, or check the relevant page (Members, Payments, or Reports)."
  );
}

const INTENT_ACTION_NOUN = {
  register_members: 'member registration(s)',
  update_dues_status: 'dues update(s)',
  record_payments: 'payment(s)',
  update_member_details: 'member update(s)',
  mark_relocated: 'relocation(s)',
  clear_member: 'member clearance(s)',
  generate_advance_obligation: 'advance obligation(s)',
  reverse_action: 'reversal(s)',
  download_monthly_pdf: 'monthly report PDF',
  download_member_statement: 'member statement PDF',
  export_defaulters: 'defaulter export',
};

// Destructive/new intents (and any multi-task prompt) must be previewed and
// explicitly confirmed before execution; single legacy tasks keep their
// immediate-execution behaviour.
const PREVIEW_REQUIRED_INTENTS = new Set([
  'mark_relocated',
  'clear_member',
  'reverse_action',
  'update_member_details',
  'generate_advance_obligation',
]);

// Conversational chat runner (POST /ai-assist/chat). Classifies the latest
// user message in context: chat/clarify intents return a plain-text reply;
// task intents execute through the same machinery as runAiAssistTask and
// return a server-composed summary reply alongside the result items. A role
// that cannot execute a task intent gets an explanatory chat reply instead
// of an HTTP error, so the conversation can continue.
export async function runAiAssistChat({
  groupId,
  role,
  actorId,
  messages,
  paymentMethod = 'bank_transfer',
  pendingDraft = null,
  confirmed = false,
  recentActions = [],
}) {
  const history = normalizeChatMessages(messages);

  // Confirm mode executes a previously previewed draft deterministically —
  // no model call, and no chat-history requirement.
  const isConfirmMode = confirmed === true && Array.isArray(pendingDraft?.tasks);
  if (!isConfirmMode && (history.length === 0 || history[history.length - 1].role !== 'user')) {
    const err = new Error('Chat history must end with a user message.');
    err.statusCode = 400;
    throw err;
  }

  // "Cancel that" clears a pending draft without a model call.
  if (
    !isConfirmMode &&
    pendingDraft &&
    history.length > 0 &&
    /^\s*(cancel|forget|never ?mind|stop)\b/i.test(history[history.length - 1].content)
  ) {
    return {
      intent: 'clarify',
      provider: 'gemini',
      reply: 'Okay, cancelled — I won\'t run that draft. What would you like to do instead?',
      summary: null,
      items: [],
      tasks: [{ intent: 'clarify', provider: 'gemini', cancelled: true, summary: null, items: [] }],
      draftCleared: true,
    };
  }

  let groupContext = {};
  try {
    groupContext = await buildGroupChatContext(groupId);
  } catch (contextError) {
    console.error('Failed to build AI chat group context:', contextError.message);
  }

  // Authoritative permission facts for "who can do X / can I do X" questions,
  // derived from the same role lists the routes enforce. Without this the
  // model infers permissions from titles/seniority and gets them wrong
  // (e.g. claiming a President can record payments, when only treasurer and
  // payment_recorder can). currentUserRole lets it answer for the asker.
  groupContext.currentUserRole = role ?? null;
  groupContext.permissions = {
    recordPayments: AI_ASSIST_INTENT_ROLES.record_payments,
    updateDuesStatus: AI_ASSIST_INTENT_ROLES.update_dues_status,
    registerMembers: AI_ASSIST_INTENT_ROLES.register_members,
    clearMembers: ['treasurer'],
    createCustomDues: ['admin', 'president', 'vice_president'],
    setMonthlyDuesRateOrGenerate: ['admin', 'president', 'vice_president'],
    viewAuditLogs: ['admin', 'president', 'vice_president', 'secretary', 'treasurer', 'viewer', 'pro'],
    useAiAssist: [
      ...new Set(Object.values(AI_ASSIST_INTENT_ROLES).flat()),
    ],
  };
  if (pendingDraft) groupContext.pendingDraft = pendingDraft;
  if (recentActions?.length) groupContext.recentActions = recentActions;

  const parsed = isConfirmMode
    ? { provider: 'gemini', tasks: pendingDraft.tasks }
    : await chatWithAiAssist(history, groupContext);

  // Multi-task orchestration: execute tasks in dependency order
  // (registrations before payments/dues updates), authorising per task — a
  // role denied task never blocks the tasks it may run. Single-task
  // chat/clarify/execute responses keep their legacy shapes.
  const tasks = sortAiAssistTasks(
    parsed.tasks?.length
      ? parsed.tasks
      : [{ intent: parsed.intent, reply: parsed.reply, entries: parsed.entries }]
  );
  const isSingleTask = tasks.length === 1;

  if (isSingleTask && tasks[0].intent === 'clarify') {
    const reply =
      tasks[0].reply?.trim() ||
      'Could you share a bit more detail so I can help with that?';
    return {
      intent: tasks[0].intent,
      provider: parsed.provider,
      reply,
      summary: null,
      items: [],
      tasks: [{ intent: 'clarify', provider: parsed.provider, reply, summary: null, items: [] }],
    };
  }

  if (isSingleTask && tasks[0].intent === 'chat') {
    const reply = await answerChatQuestion({ groupId, history, groupContext });
    return {
      intent: tasks[0].intent,
      provider: parsed.provider,
      reply,
      summary: null,
      items: [],
    };
  }

  const taskResults = [];
  const replyParts = [];
  const aggregateSummary = {
    executedCount: 0,
    duplicateCount: 0,
    skippedCount: 0,
    failedCount: 0,
  };
  let hasExecutedTask = false;

  for (const task of tasks) {
    if (task.intent === 'chat') {
      const reply = await answerChatQuestion({ groupId, history, groupContext });
      taskResults.push({
        intent: 'chat',
        provider: parsed.provider,
        reply,
        summary: null,
        items: [],
      });
      replyParts.push(reply);
      continue;
    }

    if (task.intent === 'clarify') {
      const reply =
        task.reply?.trim() ||
        'Could you share a bit more detail so I can help with that?';
      taskResults.push({
        intent: 'clarify',
        provider: parsed.provider,
        reply,
        summary: null,
        items: [],
      });
      replyParts.push(reply);
      continue;
    }

    // Resolve name-only identities against this group where possible.
    const IDENTITY_INTENTS = new Set([
      'record_payments',
      'update_dues_status',
      'update_member_details',
      'mark_relocated',
      'clear_member',
      'generate_advance_obligation',
      'reverse_action',
      'download_member_statement',
    ]);
    if (IDENTITY_INTENTS.has(task.intent)) {
      try {
        await resolveEntryIdentities(task.entries, groupId);
      } catch (resolveError) {
        if (isSingleTask) throw resolveError;
        taskResults.push({
          intent: task.intent,
          provider: parsed.provider,
          failed: true,
          reply: resolveError.message,
          summary: null,
          items: [],
        });
        replyParts.push(
          `I couldn't resolve the member for the ${INTENT_ACTION_NOUN[task.intent] || task.intent}: ${resolveError.message}`
        );
        continue;
      }
    }

    // Missing required details: hold the task as a pending draft and tell
    // the user exactly what is needed instead of executing/skipping it.
    const missingFields = getTaskMissingFields(task);
    (task.entries || []).forEach((entry, index) => {
      if (entry?._ambiguousCandidates?.length && !hasText(entry.stateCode)) {
        missingFields.push({
          index,
          fields: ['which member you mean — please give the state code'],
          candidates: entry._ambiguousCandidates,
        });
      }
    });
    if (missingFields.length) {
      const detailLines = missingFields.map((m) => {
        const who = m.stateCode || m.fullName || `item ${m.index + 1}`;
        let line = `• ${who}: missing ${m.fields.join(', ')}`;
        if (m.candidates?.length) {
          line += ` — did you mean ${m.candidates.map((c) => `${c.fullName} (${c.stateCode})`).join(', ')}?`;
        }
        return line;
      });
      const reply = `I can't run the ${INTENT_ACTION_NOUN[task.intent] || task.intent} yet — some details are missing:\n${detailLines.join('\n')}\nPlease provide them and I'll continue.`;
      taskResults.push({
        intent: task.intent,
        provider: parsed.provider,
        incomplete: true,
        missingFields,
        entries: task.entries,
        summary: null,
        items: [],
      });
      replyParts.push(reply);
      continue;
    }

    // Downloads/exports: no server mutation — return an action descriptor
    // (plus data, for exports) for the client to execute.
    if (task.intent === 'download_monthly_pdf') {
      const month = task.entries[0].month;
      taskResults.push({
        intent: task.intent,
        provider: parsed.provider,
        summary: null,
        items: [],
        action: { type: 'monthly_pdf', month },
      });
      replyParts.push(`Use the button below to download the ${month} report PDF.`);
      continue;
    }

    if (task.intent === 'download_member_statement') {
      const entry = task.entries[0];
      taskResults.push({
        intent: task.intent,
        provider: parsed.provider,
        summary: null,
        items: [],
        action: { type: 'member_statement', stateCode: entry.stateCode },
      });
      replyParts.push(`Use the button below to download the statement for ${entry.stateCode}.`);
      continue;
    }

    if (task.intent === 'export_defaulters') {
      const month = task.entries[0].month;
      try {
        const data = await getMonthlyDefaulters({ groupId, month });
        taskResults.push({
          intent: task.intent,
          provider: parsed.provider,
          summary: null,
          items: data.members,
          action: {
            type: 'export_defaulters',
            month,
            totalDefaulters: data.totalDefaulters,
            totalOutstanding: data.totalOutstanding,
          },
        });
        replyParts.push(
          data.totalDefaulters
            ? `Found ${data.totalDefaulters} defaulter(s) for ${month} totalling ${data.totalOutstanding} — use the buttons below to download the CSV or copy the WhatsApp list.`
            : `No defaulters for ${month}.`
        );
      } catch (exportError) {
        taskResults.push({
          intent: task.intent,
          provider: parsed.provider,
          failed: true,
          reply: exportError.message,
          summary: null,
          items: [],
        });
        replyParts.push(`I couldn't prepare the defaulter export: ${exportError.message}`);
      }
      continue;
    }

    // Preview gate: destructive/new intents and multi-task prompts must be
    // confirmed before execution (confirm mode bypasses this).
    if (!isConfirmMode && (PREVIEW_REQUIRED_INTENTS.has(task.intent) || !isSingleTask)) {
      taskResults.push({
        intent: task.intent,
        provider: parsed.provider,
        preview: true,
        entries: task.entries,
        summary: null,
        items: [],
      });
      replyParts.push(
        `Please review the ${INTENT_ACTION_NOUN[task.intent] || task.intent} preview below, then confirm to run it.`
      );
      continue;
    }

    try {
      const result = await executeAiIntent({
        groupId,
        role,
        actorId,
        intent: task.intent,
        entries: task.entries,
        provider: parsed.provider,
        paymentMethod,
        recentActions,
      });

      hasExecutedTask = true;
      aggregateSummary.executedCount += result.summary.executedCount;
      aggregateSummary.duplicateCount += result.summary.duplicateCount ?? 0;
      aggregateSummary.skippedCount += result.summary.skippedCount;
      aggregateSummary.failedCount += result.summary.failedCount;

      const doneReply = `Done — ${result.summary.executedCount} ${INTENT_ACTION_NOUN[task.intent]} successful, ${result.summary.duplicateCount ?? 0} duplicate, ${result.summary.skippedCount} skipped, ${result.summary.failedCount} failed.`;
      taskResults.push({
        intent: task.intent,
        provider: result.provider,
        summary: result.summary,
        items: result.items,
      });
      replyParts.push(
        isSingleTask
          ? doneReply
          : `${INTENT_ACTION_NOUN[task.intent][0].toUpperCase()}${INTENT_ACTION_NOUN[task.intent].slice(1)}: ${result.summary.executedCount} successful, ${result.summary.duplicateCount ?? 0} duplicate, ${result.summary.skippedCount} skipped, ${result.summary.failedCount} failed.`
      );
    } catch (error) {
      if (error.statusCode === 403) {
        taskResults.push({
          intent: task.intent,
          provider: parsed.provider,
          denied: true,
          reply: error.message,
          summary: null,
          items: [],
        });
        replyParts.push(
          isSingleTask
            ? `${error.message} I can still help answer questions about this group, or ask someone with the right role to run this task.`
            : `I couldn't run the ${INTENT_ACTION_NOUN[task.intent]}: ${error.message}`
        );
        continue;
      }
      if (isSingleTask) throw error;
      taskResults.push({
        intent: task.intent,
        provider: parsed.provider,
        failed: true,
        reply: error.message,
        summary: {
          executedCount: 0,
          duplicateCount: 0,
          skippedCount: 0,
          failedCount: Array.isArray(task.entries) ? task.entries.length : 0,
        },
        items: [],
      });
      replyParts.push(
        `I couldn't run the ${INTENT_ACTION_NOUN[task.intent]}: ${error.message}`
      );
    }
  }

  if (isSingleTask) {
    const only = taskResults[0];
    if (only.denied) {
      return {
        intent: 'chat',
        provider: parsed.provider,
        deniedIntent: only.intent,
        reply: replyParts[0],
        summary: null,
        items: [],
        tasks: taskResults,
      };
    }
    return {
      intent: only.intent,
      provider: only.provider,
      summary: only.summary,
      items: only.items,
      reply: replyParts[0],
      tasks: taskResults,
    };
  }

  return {
    intent: 'multiple',
    provider: parsed.provider,
    reply: replyParts.join('\n'),
    summary: hasExecutedTask ? aggregateSummary : null,
    items: taskResults.flatMap((t) =>
      (t.items || []).map((item) => ({ ...item, intent: t.intent }))
    ),
    tasks: taskResults,
  };
}

export async function reverseAiAssistAction({
  groupId,
  role,
  actorId,
  intent,
  paymentId,
  stateCode,
}) {
  assertRoleCanExecuteIntent(role, intent);

  if (intent === 'record_payments') {
    if (!paymentId) {
      const err = new Error('paymentId is required to reverse a payment.');
      err.statusCode = 400;
      throw err;
    }

    const { data: payment, error: fetchError } = await supabase
      .from('payments')
      .select('id, memberships!inner(cds_group_id)')
      .eq('id', paymentId)
      .eq('memberships.cds_group_id', groupId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!payment) {
      const err = new Error('Payment not found in this CDS group.');
      err.statusCode = 404;
      throw err;
    }

    const { error: allocDelError } = await supabase
      .from('payment_allocations')
      .delete()
      .eq('payment_id', paymentId);
    if (allocDelError) throw allocDelError;

    const { error: payDelError } = await supabase
      .from('payments')
      .delete()
      .eq('id', paymentId);
    if (payDelError) throw payDelError;

    if (actorId) {
      await supabase
        .from('audit_logs')
        .insert({
          cds_group_id: groupId,
          actor_id: actorId,
          action: 'ai_payment_reversed',
          entity_type: 'payment',
          entity_id: paymentId,
        })
        .catch(() => {});
    }

    return { reversed: true, intent, paymentId };
  }

  if (intent === 'register_members') {
    const normalizedCode = typeof stateCode === 'string' ? stateCode.trim().toUpperCase() : '';
    if (!normalizedCode) {
      const err = new Error('stateCode is required to reverse a member registration.');
      err.statusCode = 400;
      throw err;
    }

    const { data: membership, error: memberFetchError } = await supabase
      .from('memberships')
      .select('id, members!inner(state_code)')
      .eq('cds_group_id', groupId)
      .eq('members.state_code', normalizedCode)
      .maybeSingle();

    if (memberFetchError) throw memberFetchError;
    if (!membership) {
      const err = new Error('Member registration not found in this CDS group.');
      err.statusCode = 404;
      throw err;
    }

    const { error: obDelError } = await supabase
      .from('payment_obligations')
      .delete()
      .eq('membership_id', membership.id);
    if (obDelError) throw obDelError;

    const { error: memDelError } = await supabase
      .from('memberships')
      .delete()
      .eq('id', membership.id);
    if (memDelError) throw memDelError;

    if (actorId) {
      await supabase
        .from('audit_logs')
        .insert({
          cds_group_id: groupId,
          actor_id: actorId,
          action: 'ai_member_reversed',
          entity_type: 'membership',
          entity_id: membership.id,
          new_values: { state_code: normalizedCode },
        })
        .catch(() => {});
    }

    return { reversed: true, intent, stateCode: normalizedCode };
  }

  const err = new Error(`Unsupported intent "${intent}" for reversal.`);
  err.statusCode = 400;
  throw err;
}
