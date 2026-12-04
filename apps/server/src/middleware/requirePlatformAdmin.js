import { supabase } from '../config/supabase.js';

export async function requirePlatformAdmin(req, res, next) {
  try {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('id, is_platform_admin')
      .eq('id', req.user.id)
      .maybeSingle();

    if (error) throw error;

    if (!profile?.is_platform_admin) {
      return res.status(403).json({
        status: 'error',
        message: 'Platform super-admin access is required.',
      });
    }

    req.platformAdmin = profile;
    next();
  } catch (error) {
    console.error('Platform admin authorization error:', error);
    return res.status(500).json({
      status: 'error',
      message: 'Platform authorization check failed.',
    });
  }
}
