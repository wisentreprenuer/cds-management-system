// memberQueryService.js

import { supabase } from '../config/supabase.js';

function escapeSearchTerm(value) {
  return value.replace(/[\\%_]/g, '\\$&').replace(/"/g, '\\"');
}

export async function getGroupMembers({ groupId, page = 1, limit = 20, status, search }) {
  const start = (page - 1) * limit;
  const end = start + limit - 1;

  let query = supabase
    .from('memberships')
    .select(
      `
            id,
            joined_on,
            service_end_date,
            left_on,
            status,
            members!inner (
                id,
                state_code,
                full_name,
                phone_number
            )
        `,
      { count: 'exact' }
    )
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false })
    .range(start, end);

  if (status) {
    query = query.eq('status', status);
  }

  if (search) {
    const safeSearch = escapeSearchTerm(search);
    const pattern = `"%${safeSearch}%"`;

    query = query.or(`state_code.ilike.${pattern},full_name.ilike.${pattern}`, {
      referencedTable: 'members',
    });
  }

  const { data, error, count } = await query;

  if (error) {
    throw error;
  }

  return {
    members: data,
    pagination: {
      currentPage: page,
      limit,
      totalMembers: count,
      totalPages: Math.ceil(count / limit),
      hasNextPage: page * limit < count,
      hasPreviousPage: page > 1,
    },
  };
}
