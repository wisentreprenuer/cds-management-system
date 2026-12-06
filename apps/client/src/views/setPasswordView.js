import { authState, sendPasswordSetupEmail, updateOwnPassword } from '../auth/session.js';
import { escapeHtml } from '../utils/format.js';
import { renderError, showToast } from '../components/ui.js';

export function renderSetPasswordView(container) {
  const userEmail = authState.user?.email || '';
  const errorMessage =
    authState.authError || 'This invite or password link is invalid or has expired.';

  container.innerHTML = `
    <div
      class="relative flex min-h-dvh w-full flex-col bg-slate-950 bg-cover bg-center bg-no-repeat px-4 pt-3 pb-8 sm:px-8 lg:px-12"
      style="background-image: url('/images/cds-hero-bg.jpg');"
    >
      <div class="fixed inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/70 to-slate-950/90 backdrop-blur-xs" aria-hidden="true"></div>

      <div class="relative z-10 mx-auto my-auto w-full max-w-md space-y-6 pt-6">
        <div class="text-center">
          <p class="text-xs font-semibold uppercase tracking-wider text-teal-300">CDS Report</p>
          <h1 class="mt-2 text-2xl font-bold text-white">Set Your Password</h1>
          <p class="mt-1 text-sm text-slate-200">
            ${
              authState.user
                ? userEmail
                  ? `Create a private password for <strong>${escapeHtml(userEmail)}</strong> so only you know your login credentials.`
                  : 'Create a private password for your administrator account.'
                : 'Request a fresh password setup link to your administrator email.'
            }
          </p>
        </div>

        ${
          !authState.user
            ? `
          <form id="resend-setup-form" class="rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-6 shadow-xl space-y-4">
            ${renderError(errorMessage)}
            <div id="resend-setup-status" aria-live="polite"></div>

            <div>
              <label for="resend-email" class="block text-sm font-medium text-slate-100">Administrator Email</label>
              <input
                id="resend-email"
                name="email"
                type="email"
                required
                placeholder="you@example.com"
                class="mt-1.5 block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
              />
            </div>

            <button
              id="resend-setup-btn"
              type="submit"
              class="w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-teal-950/30 hover:bg-teal-500 disabled:opacity-60 transition"
            >
              Send New Password Setup Link
            </button>

            <div class="text-center pt-1">
              <a href="#/login" class="text-xs font-semibold text-teal-300 hover:text-teal-200">Back to Sign In</a>
            </div>
          </form>
        `
            : `
          <form id="set-password-form" class="rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-6 shadow-xl shadow-slate-950/30 space-y-4">
            <div id="set-password-error" aria-live="polite"></div>

            <div>
              <label for="new-password" class="block text-sm font-medium text-slate-100">New Password (min 8 characters)</label>
              <input
                id="new-password"
                name="password"
                type="password"
                minlength="8"
                required
                autocomplete="new-password"
                class="mt-1.5 block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
              />
            </div>

            <div>
              <label for="confirm-password" class="block text-sm font-medium text-slate-100">Confirm Password</label>
              <input
                id="confirm-password"
                name="confirmPassword"
                type="password"
                minlength="8"
                required
                autocomplete="new-password"
                class="mt-1.5 block w-full rounded-xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-300 backdrop-blur-xs focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
              />
            </div>

            <button
              id="set-password-btn"
              type="submit"
              class="w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-teal-950/30 hover:bg-teal-500 disabled:opacity-60 transition"
            >
              Save Password &amp; Continue
            </button>
          </form>
        `
        }
      </div>
    </div>
  `;

  const resendForm = container.querySelector('#resend-setup-form');
  if (resendForm) {
    const statusBox = container.querySelector('#resend-setup-status');
    const resendBtn = container.querySelector('#resend-setup-btn');
    resendForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      statusBox.innerHTML = '';
      resendBtn.disabled = true;
      resendBtn.textContent = 'Sending...';
      const email = new FormData(resendForm).get('email');
      try {
        await sendPasswordSetupEmail(String(email || ''));
        statusBox.innerHTML =
          '<p class="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">Password setup link sent! Check your email and open the link right away.</p>';
      } catch (error) {
        statusBox.innerHTML = renderError(error.message);
      } finally {
        resendBtn.disabled = false;
        resendBtn.textContent = 'Send New Password Setup Link';
      }
    });
    return;
  }

  const form = container.querySelector('#set-password-form');
  if (!form) return;

  const errorBox = container.querySelector('#set-password-error');
  const submitBtn = container.querySelector('#set-password-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.innerHTML = '';
    const fd = new FormData(form);
    const password = String(fd.get('password') || '');
    const confirm = String(fd.get('confirmPassword') || '');

    if (password.length < 8) {
      errorBox.innerHTML = renderError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      errorBox.innerHTML = renderError('Passwords do not match.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Saving...';
    try {
      await updateOwnPassword(password);
      window.history.replaceState(null, '', `${window.location.pathname}#/dashboard`);
      showToast('Password saved! Welcome to CDS Report.');
      window.location.hash = '#/dashboard';
    } catch (error) {
      errorBox.innerHTML = renderError(error.message);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Save Password & Continue';
    }
  });
}
