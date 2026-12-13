const DEFAULT_CLIENT_BASE = 'https://cdsreport.ng';

function resolveOrigin(redirectTo) {
  try {
    return new URL(String(redirectTo)).origin;
  } catch {
    return DEFAULT_CLIENT_BASE;
  }
}

/**
 * Build a password-setup link that points directly at our own frontend.
 *
 * Supabase's default `action_link` goes through
 * `<project>.supabase.co/auth/v1/verify` before redirecting to the app.
 * Pairing the `hashed_token` with `supabase.auth.verifyOtp()` on the client
 * lets the emailed URL itself live on our domain.
 */
export function buildPasswordSetupUrl({ redirectTo, hashedToken, type }) {
  if (!hashedToken) {
    throw new Error('Cannot build a password setup link without a hashed token.');
  }

  const url = new URL(`${resolveOrigin(redirectTo).replace(/\/+$/, '')}/`);
  url.searchParams.set('view', 'set-password');
  url.searchParams.set('token_hash', hashedToken);
  url.searchParams.set('type', type || 'recovery');
  return url.toString();
}
