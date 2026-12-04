import { supabase } from '../config/supabase.js';

// Convert naira to integer kobo.
function toKobo(value) {
  const amount = String(value).trim();

  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
    throw new Error('Allocation amount must be valid, with up to 2 decimal places.');
  }

  const [naira, kobo = ''] = amount.split('.');

  return BigInt(naira) * 100n + BigInt(kobo.padEnd(2, '0'));
}

// Convert integer kobo to a decimal string.
function fromKobo(kobo) {
  const naira = kobo / 100n;
  const remainingKobo = String(kobo % 100n).padStart(2, '0');

  return `${naira}.${remainingKobo}`;
}

export async function allocatePaymentCredit({
  groupId,
  paymentId,
  obligationId,
  amount,
  recordedBy,
}) {
  // 1. Validate required identifiers.
  if (!groupId || !paymentId || !obligationId || !recordedBy) {
    throw new Error('Missing required payment allocation information.');
  }

  // 2. Validate allocation amount.
  const amountKobo = toKobo(amount);

  if (amountKobo <= 0n) {
    throw new Error('Allocation amount must be greater than zero.');
  }

  // 3. Execute the database transaction.
  const { data, error } = await supabase.rpc('allocate_payment_credit', {
    p_group_id: groupId,
    p_payment_id: paymentId,
    p_obligation_id: obligationId,
    p_amount: fromKobo(amountKobo),
    p_recorded_by: recordedBy,
  });

  if (error) {
    throw error;
  }

  return data[0];
}
