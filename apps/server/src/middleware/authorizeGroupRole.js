import { supabase } from '../config/supabase.js';

export function authorizeGroupRole(...allowedRoles) {
  return async (req, res, next) => {
    try {
      const groupId = req.params.groupId;

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select(
          `
            member_id,
            is_platform_admin,
            members (
              memberships (
                id,
                cds_group_id,
                status,
                cds_group_admins (
                  role,
                  revoked_at
                )
              )
            )
          `
        )
        .eq('id', req.user.id)
        .eq('members.memberships.cds_group_id', groupId)
        .eq('members.memberships.status', 'active')
        .is('members.memberships.cds_group_admins.revoked_at', null)
        .in('members.memberships.cds_group_admins.role', allowedRoles)
        .maybeSingle();

      if (profileError) {
        throw profileError;
      }

      if (profile?.is_platform_admin) {
        req.groupAdmin = { role: 'president', isPlatformAdmin: true };
        return next();
      }

      if (!profile?.member_id) {
        return res.status(403).json({
          status: 'error',
          message: 'No CDS membership associated with this account.',
        });
      }

      const memberships = profile.members?.memberships || [];
      const membership = memberships.find(
        (m) => m.cds_group_id === groupId && m.status === 'active'
      );

      if (!membership) {
        return res.status(403).json({
          status: 'error',
          message: 'No membership found in this CDS group.',
        });
      }

      const admins = membership.cds_group_admins || [];
      const admin = admins.find(
        (a) => a.revoked_at === null && allowedRoles.includes(a.role)
      );

      if (!admin) {
        return res.status(403).json({
          status: 'error',
          message: 'You do not have permission to perform this action.',
        });
      }

      req.groupAdmin = { role: admin.role };

      next();
    } catch (error) {
      console.error('Authorization error:', error);

      return res.status(500).json({
        status: 'error',
        message: 'Authorization check failed.',
      });
    }
  };
}
