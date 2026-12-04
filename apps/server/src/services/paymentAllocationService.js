import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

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
