import { supabase } from '../config/supabase.js';
import { buildPasswordSetupUrl } from '../utils/authLinks.js';
import { sendEmail } from './emailService.js';
import { buildPasswordResetEmail } from './emailTemplates.js';

function isConfiguredPlatformAdminEmail(email) {
  if (!email || !process.env.PLATFORM_ADMIN_EMAILS) return false;
  const allowed = process.env.PLATFORM_ADMIN_EMAILS.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}

const ROLE_PRIORITY = [
  'admin',
  'president',
  'vice_president',
  'secretary',
  'treasurer',
  'payment_recorder',
  'pro',
  'viewer',
];

// A member should normally hold exactly one active role, but if legacy or
// manually-created rows leave more than one, resolve to the most privileged.
function pickActiveRole(admins = []) {
  const active = admins.filter((a) => a.revoked_at === null);
  return ROLE_PRIORITY.map((role) => active.find((a) => a.role === role)).find(Boolean) || null;
}

async function ensureProfile(user) {
  const { data: existing, error: profileError } = await supabase
    .from('profiles')
    .select('id, member_id, full_name, is_platform_admin')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) throw profileError;
  if (existing) {
    if (!existing.is_platform_admin && isConfiguredPlatformAdminEmail(user.email)) {
      const { data: promoted, error: promoteError } = await supabase
        .from('profiles')
        .update({ is_platform_admin: true, updated_at: new Date().toISOString() })
        .eq('id', user.id)
        .select('id, member_id, full_name, is_platform_admin')
        .single();
      if (promoteError) throw promoteError;
      return promoted;
    }
    return existing;
  }

  if (!isConfiguredPlatformAdminEmail(user.email)) {
    return null;
  }

  const fullName =
    user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'Platform Admin';

  const { data: created, error: createError } = await supabase
    .from('profiles')
    .insert({
      id: user.id,
      member_id: null,
      full_name: fullName,
      is_platform_admin: true,
    })
    .select('id, member_id, full_name, is_platform_admin')
    .single();

  if (createError) throw createError;
  return created;
}

export async function getAuthenticatedAdminContext(user) {
  const { data: existingProfile, error: profileFetchError } = await supabase
    .from('profiles')
    .select(
      `
        id,
        member_id,
        full_name,
        is_platform_admin,
        members (
          memberships (
            id,
            cds_group_id,
            status,
            cds_group_admins (
              role,
              granted_at,
              revoked_at
            ),
            cds_groups (
              id,
              name,
              description,
              lga_id,
              lgas (
                name,
                states (
                  name
                )
              )
            )
          )
        )
      `
    )
    .eq('id', user.id)
    .maybeSingle();

  if (profileFetchError) throw profileFetchError;

  let profile = existingProfile;
  if (!profile || (!profile.is_platform_admin && isConfiguredPlatformAdminEmail(user.email))) {
    profile = await ensureProfile(user);
  }

  if (!profile) {
    return {
      profile: null,
      groups: [],
    };
  }

  if (profile.is_platform_admin) {
    const { data: allGroups, error: groupsError } = await supabase
      .from('cds_groups')
      .select(
        `
          id,
          name,
          description,
          lga_id,
          lgas (
            name,
            states (
              name
            )
          )
        `
      )
      .order('name');

    if (groupsError) throw groupsError;

    return {
      profile: {
        id: profile.id,
        fullName: profile.full_name,
        isPlatformAdmin: true,
      },
      groups: (allGroups || []).map((g) => ({
        groupId: g.id,
        groupName: g.name,
        description: g.description,
        lgaId: g.lga_id,
        lgaName: g.lgas?.name ?? null,
        stateName: g.lgas?.states?.name ?? null,
        membershipId: null,
        role: 'president',
        isPlatformAdmin: true,
        grantedAt: null,
      })),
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

  const memberships = profile.members?.memberships || [];
  const groups = memberships
    .filter((m) => m.status === 'active' && m.cds_groups)
    .map((m) => {
      const admins = m.cds_group_admins || [];
      const admin = pickActiveRole(admins);
      if (!admin) return null;

      return {
        groupId: m.cds_groups.id,
        groupName: m.cds_groups.name,
        description: m.cds_groups.description,
        lgaId: m.cds_groups.lga_id,
        lgaName: m.cds_groups.lgas?.name ?? null,
        stateName: m.cds_groups.lgas?.states?.name ?? null,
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

async function findAuthUserByEmail(normalizedEmail) {
  let page = 1;
  const perPage = 1000;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;

    const users = data?.users || [];
    const match = users.find((u) => (u.email || '').trim().toLowerCase() === normalizedEmail);
    if (match) return match;
    if (users.length < perPage) return null;
    page += 1;
  }
}

export async function requestPasswordReset({ email, redirectTo }) {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    const err = new Error('Please enter a valid email address.');
    err.statusCode = 400;
    throw err;
  }

  const authUser = await findAuthUserByEmail(normalizedEmail);
  if (!authUser) {
    const err = new Error(
      'This email has not been invited to the portal. Only accounts invited by CDS leadership can request a password reset.'
    );
    err.statusCode = 403;
    throw err;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, member_id, full_name, is_platform_admin')
    .eq('id', authUser.id)
    .maybeSingle();

  if (profileError) throw profileError;

  if (!profile) {
    const err = new Error(
      'This email has not been invited to the portal. Only accounts invited by CDS leadership can request a password reset.'
    );
    err.statusCode = 403;
    throw err;
  }

  if (!profile.is_platform_admin) {
    if (!profile.member_id) {
      const err = new Error(
        'This email has not been invited to the portal. Only accounts invited by CDS leadership can request a password reset.'
      );
      err.statusCode = 403;
      throw err;
    }

    const { data: memberships, error: membershipError } = await supabase
      .from('memberships')
      .select('id')
      .eq('member_id', profile.member_id)
      .eq('status', 'active');

    if (membershipError) throw membershipError;

    const membershipIds = (memberships || []).map((m) => m.id);
    let hasActiveInvite = false;

    if (membershipIds.length > 0) {
      const { data: adminRows, error: adminError } = await supabase
        .from('cds_group_admins')
        .select('id')
        .in('membership_id', membershipIds)
        .is('revoked_at', null)
        .limit(1);

      if (adminError) throw adminError;
      hasActiveInvite = (adminRows || []).length > 0;
    }

    if (!hasActiveInvite) {
      const err = new Error(
        'This email does not have an active invitation or leadership role. Contact your CDS leadership.'
      );
      err.statusCode = 403;
      throw err;
    }
  }

  const fallbackBase =
    process.env.CLIENT_URL ||
    process.env.CLIENT_APP_URL ||
    process.env.CORS_ORIGIN?.split(',')[0]?.trim() ||
    'https://cdsreport.ng';
  const fallbackRedirect = `${fallbackBase.replace(/\/+$/, '')}/?view=set-password`;
  const safeRedirectTo =
    typeof redirectTo === 'string' && /^https?:\/\//i.test(redirectTo)
      ? redirectTo
      : fallbackRedirect;

  const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
    type: 'recovery',
    email: normalizedEmail,
  });

  if (linkError) throw linkError;

  const template = buildPasswordResetEmail({
    recipientName: profile.full_name || authUser.user_metadata?.full_name,
    actionLink: buildPasswordSetupUrl({
      redirectTo: safeRedirectTo,
      hashedToken: linkData.properties.hashed_token,
      type: 'recovery',
    }),
  });

  await sendEmail({
    to: normalizedEmail,
    subject: template.subject,
    html: template.html,
    text: template.text,
    tags: ['password-reset'],
  });

  return { sent: true };
}
