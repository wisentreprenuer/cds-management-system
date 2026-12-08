import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';
import { normalizeCallUpNumber, normalizeFullName } from '../utils/format.js';
import { parseAiAssistText, parsePaymentTextWithAI } from './aiProviderService.js';
import { registerMember, updateMemberObligationStatus } from './memberService.js';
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

export async function runAiAssistTask({
  groupId,
  role,
  actorId,
  text,
  paymentMethod = 'bank_transfer',
}) {
  const aiResult = await parseAiAssistText(text);
  assertRoleCanExecuteIntent(role, aiResult.intent);

  if (aiResult.intent === 'register_members') {
    const preview = await validateAndPreviewBulkMembers({
      groupId,
      rawEntries: aiResult.entries,
    });
    const validItems = preview.items.filter((item) => item.valid);
    const execution =
      validItems.length > 0
        ? await executeApprovedBulkMembers({ groupId, items: validItems, actorId })
        : { totalItems: 0, succeededCount: 0, failedCount: 0, results: [] };

    let execCursor = 0;
    const items = preview.items.map((item) => {
      if (!item.valid) {
        return { ...item, executionStatus: 'skipped' };
      }
      const execResult = execution.results[execCursor++];
      return {
        ...item,
        executionStatus: execResult?.status === 'success' ? 'executed' : 'failed',
        executionMessage: execResult?.message || null,
      };
    });

    return {
      intent: aiResult.intent,
      provider: aiResult.provider,
      summary: {
        totalParsed: preview.summary.totalParsed,
        executedCount: execution.succeededCount,
        skippedCount: preview.summary.totalParsed - preview.summary.readyCount,
        failedCount: execution.failedCount,
      },
      items,
    };
  }

  if (aiResult.intent === 'update_dues_status') {
    const entries = Array.isArray(aiResult.entries) ? aiResult.entries : [];
    const items = [];
    let executedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const raw of entries) {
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
          skippedCount++;
          items.push({
            stateCode,
            fullName: member.full_name,
            targetStatus,
            executionStatus: 'skipped',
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
      intent: aiResult.intent,
      provider: aiResult.provider,
      summary: {
        totalParsed: entries.length,
        executedCount,
        skippedCount,
        failedCount,
      },
      items,
    };
  }

  const preview = await validateAndPreviewBulkPayments({
    groupId,
    rawEntries: aiResult.entries,
    provider: aiResult.provider,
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
      return { ...item, executionStatus: 'skipped' };
    }
    const execResult = execution.results[execCursor++];
    return {
      ...item,
      paymentId: execResult?.paymentId || null,
      executionStatus: execResult?.status === 'success' ? 'executed' : 'failed',
      executionMessage: execResult?.message || null,
    };
  });

  return {
    intent: aiResult.intent,
    provider: aiResult.provider,
    summary: {
      totalParsed: preview.summary.totalParsed,
      executedCount: execution.succeededCount,
      skippedCount: preview.summary.totalParsed - preview.summary.readyCount,
      failedCount: execution.failedCount,
    },
    items,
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
