import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';
import { parsePaymentTextWithAI } from './aiProviderService.js';
import { recordPayment } from './paymentService.js';

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function validateAndPreviewBulkPayments({
  groupId,
  rawEntries,
  provider = null,
  paymentMethod = 'bank_transfer',
}) {
  const previewItems = [];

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

      const dueKobo = toKobo(obligation.amount_due);
      const waivedKobo = toKobo(obligation.amount_waived ?? 0);
      const outstandingKobo = dueKobo - paidKobo - waivedKobo;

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

      const dueKobo = toKobo(obligation.amount_due);
      const waivedKobo = toKobo(obligation.amount_waived ?? 0);
      const outstandingKobo = dueKobo - paidKobo - waivedKobo;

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

    previewItems.push({
      stateCode,
      fullName: member.full_name,
      membershipId: membership.id,
      paymentMethod,
      notes: raw?.notes || null,
      valid: errors.length === 0 && matchedAllocations.length > 0 && finalAmountKobo > 0n,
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
        notes: item.notes || 'Recorded via AI bulk payment approval',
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
