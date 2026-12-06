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
    subtitle: 'Reach the CDS Report support team for onboarding or technical help.',
    body: `
      <div class="space-y-4 text-sm text-slate-700">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
          <p><strong>Email:</strong> <a href="mailto:support@cdsreport.ng" class="text-teal-700 font-medium hover:underline">support@cdsreport.ng</a></p>
          <p><strong>Website:</strong> <span class="font-medium text-slate-900">cdsreport.ng</span></p>
          <p class="text-xs text-slate-500">For CDS group onboarding or role transfers, include your State, Local Government Area, and CDS Group name.</p>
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
        <div class="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800">
          Thank you! Your issue report has been noted. For urgent matters, please also email <strong>support@cdsreport.ng</strong> with your CDS group name.
        </div>
      `;
      showToast('Problem report submitted.');
      form.reset();
    });
  }
}
