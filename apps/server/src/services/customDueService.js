import { supabase } from '../config/supabase.js';

export async function createCustomDue({
    groupId,
    name,
    description,
    amount,
    dueDate,
    membershipIds,
    createdBy
}) {
    const { data, error } = await supabase.rpc(
        'create_custom_due',
        {
            p_group_id: groupId,
            p_name: name,
            p_description: description || null,
            p_amount: amount,
            p_due_date: dueDate || null,
            p_membership_ids: membershipIds ?? null,
            p_created_by: createdBy
        }
    );

    if (error) throw error;

    return data;
}