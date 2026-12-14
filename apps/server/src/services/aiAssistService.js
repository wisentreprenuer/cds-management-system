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
} from './memberService.js';
import { recordPayment } from './paymentService.js';

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const VALID_PAYMENT_METHODS = new Set(['bank_transfer', 'cash', 'pos']);

export const AI_ASSIST_INTENT_ROLES = {
  register_members: ['admin', 'president', 'vice_president', 'secretary'],
  record_payments: ['treasurer', 'payment_recorder'],
  update_dues_status: ['treasurer', 'payment_recorder'],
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

    if (raw?.payAllOutstanding === true && months.length === 0 && customDueNames.length === 0) {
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

async function executeAiIntent({
  groupId,
  role,
  actorId,
  intent,
  entries,
  provider,
  paymentMethod = 'bank_transfer',
}) {
  assertRoleCanExecuteIntent(role, intent);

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

      const matched = (obligations || []).filter((ob) => {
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
};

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
}) {
  const history = normalizeChatMessages(messages);

  if (history.length === 0 || history[history.length - 1].role !== 'user') {
    const err = new Error('Chat history must end with a user message.');
    err.statusCode = 400;
    throw err;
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

  const parsed = await chatWithAiAssist(history, groupContext);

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
    return {
      intent: tasks[0].intent,
      provider: parsed.provider,
      reply:
        tasks[0].reply?.trim() ||
        'Could you share a bit more detail so I can help with that?',
      summary: null,
      items: [],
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

    try {
      const result = await executeAiIntent({
        groupId,
        role,
        actorId,
        intent: task.intent,
        entries: task.entries,
        provider: parsed.provider,
        paymentMethod,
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
