import { supabase } from '../config/supabase.js';

export function authorizeGroupRole(...allowedRoles) {
  return async (req, res, next) => {
    try {
      const groupId = req.params.groupId;

      // 1. Retrieve the user's profile.
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('member_id, is_platform_admin')
        .eq('id', req.user.id)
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

      // 2. Find the actual membership record.
      const { data: membership, error: membershipError } = await supabase
        .from('memberships')
        .select('id')
        .eq('member_id', profile.member_id)
        .eq('cds_group_id', groupId)
        .eq('status', 'active')
        .maybeSingle();

      if (membershipError) {
        throw membershipError;
      }

      if (!membership) {
        return res.status(403).json({
          status: 'error',
          message: 'No membership found in this CDS group.',
        });
      }

      // 3. Verify the administrative role.
      const { data: admin, error: adminError } = await supabase
        .from('cds_group_admins')
        .select('role')
        .eq('membership_id', membership.id)
        .is('revoked_at', null)
        .in('role', allowedRoles)
        .maybeSingle();

      if (adminError) {
        throw adminError;
      }

      if (!admin) {
        return res.status(403).json({
          status: 'error',
          message: 'You do not have permission to perform this action.',
        });
      }

      req.groupAdmin = admin;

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
