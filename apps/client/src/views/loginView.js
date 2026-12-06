import { signIn } from '../auth/session.js';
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
