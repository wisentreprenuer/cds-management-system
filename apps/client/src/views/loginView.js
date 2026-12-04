import { signIn, signInWithGoogle } from '../auth/session.js';
import { isSupabaseConfigured } from '../config/supabase.js';
import { renderError } from '../components/ui.js';

export function renderLoginView(container) {
  container.innerHTML = `
    <div class="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div class="mx-auto w-full max-w-md">
        <div class="text-center">
          <p class="text-xs font-semibold uppercase tracking-wider text-teal-700">NYSC CDS Management</p>
          <h1 class="mt-2 text-2xl font-bold text-slate-900">Administrator Sign In</h1>
          <p class="mt-1 text-sm text-slate-600">Sign in to manage members, dues, and payments.</p>
        </div>

        ${
          !isSupabaseConfigured
            ? `<div class="mt-6">${renderError('Frontend Supabase credentials are missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to apps/client/.env.')}</div>`
            : ''
        }

        <form id="login-form" class="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div id="login-error" aria-live="polite"></div>

          <div>
            <label for="login-email" class="block text-sm font-medium text-slate-700">Email</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autocomplete="username"
              required
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div>
            <div class="flex items-center justify-between">
              <label for="login-password" class="block text-sm font-medium text-slate-700">Password</label>
              <button
                id="toggle-password-btn"
                type="button"
                aria-pressed="false"
                class="text-xs font-medium text-teal-700 hover:text-teal-800"
              >
                Show
              </button>
            </div>
            <input
              id="login-password"
              name="password"
              type="password"
              autocomplete="current-password"
              required
              class="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <button
            id="login-submit-btn"
            type="submit"
            class="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            Sign In
          </button>

          <div class="relative py-1">
            <div class="absolute inset-0 flex items-center"><div class="w-full border-t border-slate-200"></div></div>
            <div class="relative flex justify-center text-xs uppercase"><span class="bg-white px-2 text-slate-400">or</span></div>
          </div>

          <button
            id="google-login-btn"
            type="button"
            class="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <svg class="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
            </svg>
            Continue with Google (Super Admin)
          </button>
        </form>

        <p class="mt-6 text-center text-sm text-slate-600">
          Are you a Corp Member?
          <a href="#/lookup" class="font-semibold text-teal-700 hover:text-teal-800">Check your dues here</a>
        </p>
      </div>
    </div>
  `;

  const form = container.querySelector('#login-form');
  const emailInput = container.querySelector('#login-email');
  const passwordInput = container.querySelector('#login-password');
  const toggleBtn = container.querySelector('#toggle-password-btn');
  const submitBtn = container.querySelector('#login-submit-btn');
  const errorBox = container.querySelector('#login-error');

  toggleBtn.addEventListener('click', () => {
    const isHidden = passwordInput.type === 'password';
    passwordInput.type = isHidden ? 'text' : 'password';
    toggleBtn.textContent = isHidden ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-pressed', String(isHidden));
  });

  const googleBtn = container.querySelector('#google-login-btn');
  googleBtn?.addEventListener('click', async () => {
    errorBox.innerHTML = '';
    googleBtn.disabled = true;
    try {
      await signInWithGoogle();
    } catch (error) {
      errorBox.innerHTML = renderError(error.message || 'Google sign-in failed.');
      googleBtn.disabled = false;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.innerHTML = '';
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      await signIn(emailInput.value, passwordInput.value);
      window.location.hash = '#/dashboard';
    } catch (error) {
      errorBox.innerHTML = renderError(error.message || 'Unable to sign in.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In';
    }
  });
}
