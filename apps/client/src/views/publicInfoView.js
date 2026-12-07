import { bindPublicHeaderEvents, renderPublicHeader } from '../components/publicHeader.js';
import { showToast } from '../components/ui.js';

const PAGES = {
  '#/about': {
    title: 'About CDS Report',
    subtitle: 'Transparent NYSC Community Development Service (CDS) records across Nigeria.',
    body: `
      <div class="space-y-4 text-sm leading-relaxed text-slate-700">
        <p><strong>CDS Report (cdsreport.ng)</strong> is built for Nigerian NYSC Community Development Service groups and corp members to manage monthly dues, custom levies, leadership continuity, and passing-out clearance in one verifiable place.</p>
        <p>Instead of losing records in scattered notebooks or spreadsheets when a batch passes out, CDS Report preserves group history across LGAs and States and lets corp members verify their standing and generate official printable PDF reports.</p>
      </div>
    `,
  },
  '#/contact': {
    title: 'Contact Us',
    subtitle: 'Reach the CDS Report support team on WhatsApp for onboarding or technical help.',
    body: `
      <div class="space-y-4 text-sm text-slate-700">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <p><strong>WhatsApp:</strong> <span class="font-medium text-slate-900">+234 814 717 3735</span></p>
          <p><strong>Website:</strong> <span class="font-medium text-slate-900">cdsreport.ng</span></p>
          <p class="text-xs text-slate-500">For CDS group onboarding or role transfers, include your State, Local Government Area, and CDS Group name.</p>
          <div class="pt-1">
            <a
              href="https://wa.me/2348147173735"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition"
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.77 14.12c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.17-4.94-4.36-.14-.19-1.18-1.57-1.18-3s.75-2.12 1.01-2.41c.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .9 2.15.07.15.12.32.02.51-.1.19-.15.31-.29.48-.15.17-.3.38-.44.51-.14.14-.3.3-.13.59.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.15.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.15.27.1 1.69.8 1.98.94.29.15.48.22.55.34.07.12.07.7-.17 1.38z" />
              </svg>
              Chat with us on WhatsApp
            </a>
          </div>
        </div>
      </div>
    `,
  },
  '#/report-problem': {
    title: 'Report an Issue',
    subtitle: 'Spot an issue with your CDS record or the platform? Let us know.',
    hasForm: true,
    body: `
      <form id="report-problem-form" class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="prob-code" class="block text-xs font-medium text-slate-700">NYSC State Code (optional)</label>
            <input id="prob-code" name="stateCode" placeholder="e.g. AB/26A/0556" class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="prob-type" class="block text-xs font-medium text-slate-700">Issue Category *</label>
            <select id="prob-type" name="category" required class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="dues_discrepancy">Dues / Payment Discrepancy</option>
              <option value="lookup_issue">Public Lookup Issue</option>
              <option value="pdf_report">PDF Report Issue</option>
              <option value="account_access">Login / Role Access</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>
        <div>
          <label for="prob-desc" class="block text-xs font-medium text-slate-700">Describe the Problem *</label>
          <textarea id="prob-desc" name="description" rows="4" required placeholder="Share what happened and your CDS group name..." class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"></textarea>
        </div>
        <button type="submit" class="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Submit Report</button>
      </form>
      <div id="prob-result" class="mt-4"></div>
    `,
  },
  '#/privacy': {
    title: 'Privacy Policy',
    subtitle: 'How CDS Report handles corp member and administrator information.',
    body: `
      <div class="space-y-4 text-sm leading-relaxed text-slate-700">
        <p>CDS Report collects only the details needed to manage NYSC CDS group memberships, dues, leadership tenure, and passing-out clearance (such as NYSC State Code, full name, call-up confirmation, phone number, and payment records).</p>
        <p>Public lookup results require both your NYSC State Code and the last 4 digits of your Call-up Number, and sensitive identifiers such as phone numbers and full call-up numbers are never exposed publicly.</p>
      </div>
    `,
  },
  '#/terms': {
    title: 'Terms of Service',
    subtitle: 'Guidelines for using cdsreport.ng.',
    body: `
      <div class="space-y-4 text-sm leading-relaxed text-slate-700">
        <p>CDS group executives (Presidents, Vice Presidents, Secretaries, Treasurers, and Payment Recorders) are responsible for recording accurate member, payment, and clearance information for their respective CDS groups.</p>
        <p>All financial and administrative actions are logged in the group audit trail for transparency across NYSC service batches.</p>
      </div>
    `,
  },
};

export function renderPublicInfoView(container, route) {
  const page = PAGES[route] || PAGES['#/about'];

  container.innerHTML = `
    <div
      class="relative min-h-screen w-full bg-slate-950 bg-cover bg-center bg-no-repeat px-4 pt-3 pb-8 sm:px-8 lg:px-12"
      style="background-image: url('/images/cds-hero-bg.jpg');"
    >
      <div class="fixed inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/70 to-slate-950/90 backdrop-blur-xs" aria-hidden="true"></div>

      <div class="relative z-10 mx-auto space-y-6">
        ${renderPublicHeader({ activeRoute: route, variant: 'glass' })}

        <div class="mx-auto max-w-4xl rounded-2xl border border-white/20 bg-white/95 backdrop-blur-md p-6 sm:p-8 shadow-xl space-y-5">
          <div class="border-b border-slate-100 pb-4">
            <h1 class="text-2xl font-bold text-slate-900">${page.title}</h1>
            <p class="mt-1 text-sm text-slate-600">${page.subtitle}</p>
          </div>
          ${page.body}
          <div class="pt-2 border-t border-slate-100 flex flex-wrap gap-3">
            <a href="#/" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Back to Home</a>
          </div>
        </div>
      </div>
    </div>
  `;

  bindPublicHeaderEvents(container);

  if (page.hasForm) {
    const form = container.querySelector('#report-problem-form');
    const result = container.querySelector('#prob-result');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      result.innerHTML = `
        <div class="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800 flex flex-wrap items-center justify-between gap-3">
          <span>Thank you! Your issue report has been noted. For urgent matters, please reach us on WhatsApp with your CDS group name.</span>
          <a
            href="https://wa.me/2348147173735"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition"
          >
            Chat with us on WhatsApp
          </a>
        </div>
      `;
      showToast('Problem report submitted.');
      form.reset();
    });
  }
}
