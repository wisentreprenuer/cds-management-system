import { supabase } from '../config/supabase.js';

// Register Members
export async function registerMember({
  stateCode,
  callUpNumber,
  registrationNumber,
  fullName,
  phoneNumber,
  groupId,
  joinedOn,
  serviceEndDate,
}) {
  const { data, error } = await supabase.rpc('register_cds_member', {
    p_state_code: stateCode,
    p_call_up_number: callUpNumber,
    p_registration_number: registrationNumber || null,
    p_full_name: fullName,
    p_phone_number: phoneNumber,
    p_group_id: groupId,
    p_joined_on: joinedOn,
    p_service_end_date: serviceEndDate,
  });

  if (error) throw error;

  return data;
}

// Relocate Members
export async function relocateMember({ groupId, membershipId, relocationDate, actorId }) {
  // Confirm that this membership belongs to the requested CDS group.
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) {
    throw membershipError;
  }

  if (!membership) {
    const error = new Error('Membership not found in this CDS group.');
    error.statusCode = 404;
    throw error;
  }

  // Execute the database relocation transaction.
  const { data, error } = await supabase.rpc('mark_membership_relocated', {
    p_membership_id: membershipId,
    p_group_id: groupId,
    p_relocation_date: relocationDate,
    p_actor_id: actorId,
  });

  if (error) {
    throw error;
  }

  return data;
}
