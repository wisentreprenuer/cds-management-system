import { supabase } from '../config/supabase.js';

export async function getAuthenticatedAdminContext(userId) {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, member_id, full_name, is_platform_admin')
    .eq('id', userId)
    .maybeSingle();

  if (profileError) throw profileError;

  if (!profile) {
    return {
      profile: null,
      groups: [],
    };
  }

  if (!profile.member_id) {
    return {
      profile: {
        id: profile.id,
        fullName: profile.full_name,
        isPlatformAdmin: profile.is_platform_admin,
      },
      groups: [],
    };
  }

  const { data: memberships, error: membershipError } = await supabase
    .from('memberships')
    .select(
      `
        id,
        cds_group_id,
        status,
        cds_groups!inner (
          id,
          name,
          description,
          lga_id
        )
      `
    )
    .eq('member_id', profile.member_id)
    .eq('status', 'active');

  if (membershipError) throw membershipError;

  const membershipIds = (memberships || []).map((m) => m.id);
  let adminRoles = [];

  if (membershipIds.length > 0) {
    const { data, error: adminError } = await supabase
      .from('cds_group_admins')
      .select('membership_id, role, granted_at')
      .in('membership_id', membershipIds)
      .is('revoked_at', null);

    if (adminError) throw adminError;
    adminRoles = data || [];
  }

  const groups = (memberships || [])
    .map((m) => {
      const admin = adminRoles.find((a) => a.membership_id === m.id);
      if (!admin) return null;

      return {
        groupId: m.cds_groups.id,
        groupName: m.cds_groups.name,
        description: m.cds_groups.description,
        lgaId: m.cds_groups.lga_id,
        membershipId: m.id,
        role: admin.role,
        grantedAt: admin.granted_at,
      };
    })
    .filter(Boolean);

  return {
    profile: {
      id: profile.id,
      fullName: profile.full_name,
      isPlatformAdmin: profile.is_platform_admin,
    },
    groups,
  };
}
