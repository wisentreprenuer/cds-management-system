import { signIn } from '../auth/session.js';
import { isSupabaseConfigured } from '../config/supabase.js';
import { renderError } from '../components/ui.js';

export function renderLoginView(container) {
  container.innerHTML = `
    <div
      class="relative flex min-h-dvh w-full flex-col bg-slate-950 bg-cover bg-center bg-no-repeat px-4 pt-3 pb-8 sm:px-8 lg:px-12"
      style="background-image: url('/images/cds-hero-bg.jpg');"
    >
      <div class="fixed inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/70 to-slate-950/90 backdrop-blur-xs" aria-hidden="true"></div>

      <div class="relative z-10 w-full max-w-4xl mx-auto">
        <a
          href="#/"
          class="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/25 transition"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Back to Home
        </a>
      </div>

      <div class="relative z-10 mx-auto my-auto w-full max-w-md space-y-6 pt-6">
        <div class="text-center">
          <p class="text-xs font-semibold uppercase tracking-wider text-teal-300">CDS Management</p>
          <h1 class="mt-2 text-2xl font-bold text-white">Administrator Sign In</h1>
          <p class="mt-1 text-sm text-slate-200">Sign in to manage your CDS members, dues, and payments.</p>
        </div>

        ${
          !isSupabaseConfigured
            ? `<div class="mt-6">${renderError('Frontend Supabase credentials are missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to apps/client/.env.')}</div>`
            : ''
        }

        <form id="login-form" class="mt-6 rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-6 shadow-xl shadow-slate-950/30 space-y-4">
          <div id="login-error" aria-live="polite"></div>

          <div>
            <label for="login-email" class="inline-flex items-center gap-1.5 text-sm font-medium text-slate-100">
              <svg class="h-4 w-4 text-teal-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </svg>
              <span>Email</span>
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autocomplete="username"
              required
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              class="mt-1.5 block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
            />
          </div>

          <div>
            <label for="login-password" class="inline-flex items-center gap-1.5 text-sm font-medium text-slate-100">
              <svg class="h-4 w-4 text-teal-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>Password</span>
            </label>
            <div class="relative mt-1.5">
              <input
                id="login-password"
                name="password"
                type="password"
                autocomplete="current-password"
                required
                class="block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 pr-10 text-sm text-white placeholder-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
              />
              <button
                id="toggle-password-btn"
                type="button"
                aria-label="Show password"
                aria-pressed="false"
                class="absolute inset-y-0 right-0 flex items-center rounded-r-xl px-3 text-slate-700 hover:text-slate-950 sm:hover:bg-white/60 transition"
              >
                <svg id="eye-icon-show" class="hidden h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
                <svg id="eye-icon-hide" class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/>
                  <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/>
                  <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/>
                  <path d="m2 2 20 20"/>
                </svg>
              </button>
            </div>
          </div>

          <button
            id="login-submit-btn"
            type="submit"
            class="w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-teal-950/30 hover:bg-teal-500 disabled:opacity-60 transition"
          >
            Sign In
          </button>

          <div class="text-center pt-1">
            <a href="#/set-password" class="text-xs font-medium text-teal-300 hover:text-teal-200">
              First time signing in or forgot password? Set / Reset Password
            </a>
          </div>
        </form>

        <p class="mt-6 text-center text-sm text-slate-200">
          Are you a Corp Member? <br>
          <a href="#/lookup" class="font-semibold text-teal-300 hover:text-teal-200">Click here to check your report</a>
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

  const eyeShow = container.querySelector('#eye-icon-show');
  const eyeHide = container.querySelector('#eye-icon-hide');

  toggleBtn.addEventListener('click', () => {
    const isHidden = passwordInput.type === 'password';
    passwordInput.type = isHidden ? 'text' : 'password';
    eyeShow?.classList.toggle('hidden', !isHidden);
    eyeHide?.classList.toggle('hidden', isHidden);
    toggleBtn.setAttribute('aria-pressed', String(isHidden));
    toggleBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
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
