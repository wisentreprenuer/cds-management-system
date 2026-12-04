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

export async function updateMemberDetails({
  groupId,
  membershipId,
  fullName,
  phoneNumber,
  serviceEndDate,
  actorId,
}) {
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select(
      `
        id,
        member_id,
        cds_group_id,
        joined_on,
        service_end_date,
        members!inner (
          id,
          full_name,
          phone_number
        )
      `
    )
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;

  if (!membership) {
    const error = new Error('Membership not found in this CDS group.');
    error.statusCode = 404;
    throw error;
  }

  if (serviceEndDate !== undefined && serviceEndDate !== null) {
    if (serviceEndDate < membership.joined_on) {
      const error = new Error('Passing-out date cannot precede the joining date.');
      error.statusCode = 400;
      throw error;
    }
  }

  const memberUpdates = {};
  if (typeof fullName === 'string' && fullName.trim()) {
    memberUpdates.full_name = fullName.trim();
  }
  if (phoneNumber !== undefined) {
    memberUpdates.phone_number =
      typeof phoneNumber === 'string' && phoneNumber.trim() ? phoneNumber.trim() : null;
  }

  if (Object.keys(memberUpdates).length > 0) {
    memberUpdates.updated_at = new Date().toISOString();
    const { error: updateMemberError } = await supabase
      .from('members')
      .update(memberUpdates)
      .eq('id', membership.member_id);

    if (updateMemberError) throw updateMemberError;
  }

  const membershipUpdates = {};
  if (serviceEndDate !== undefined) {
    membershipUpdates.service_end_date = serviceEndDate;
    membershipUpdates.updated_at = new Date().toISOString();

    const { error: updateMembershipError } = await supabase
      .from('memberships')
      .update(membershipUpdates)
      .eq('id', membershipId);

    if (updateMembershipError) throw updateMembershipError;
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_updated',
    entity_type: 'membership',
    entity_id: membershipId,
    old_values: {
      full_name: membership.members.full_name,
      phone_number: membership.members.phone_number,
      service_end_date: membership.service_end_date,
    },
    new_values: {
      full_name: memberUpdates.full_name ?? membership.members.full_name,
      phone_number:
        'phone_number' in memberUpdates
          ? memberUpdates.phone_number
          : membership.members.phone_number,
      service_end_date:
        'service_end_date' in membershipUpdates
          ? membershipUpdates.service_end_date
          : membership.service_end_date,
    },
  });

  if (auditError) {
    console.error('Failed to write audit log for member update:', auditError.message);
  }

  return {
    membershipId,
    updated: {
      ...memberUpdates,
      ...membershipUpdates,
    },
  };
}
