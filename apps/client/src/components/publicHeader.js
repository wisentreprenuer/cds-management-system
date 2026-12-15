const PUBLIC_NAV_LINKS = [
  { href: '#/', label: 'Home' },
  { href: '#/about', label: 'About Us' },
  { href: '#/contact', label: 'Contact Us' },
  { href: '#/report-problem', label: 'Report an Issue' },
  { href: '#/privacy', label: 'Privacy Policy' },
  { href: '#/terms', label: 'Terms of Service' },
  { href: '#/login', label: 'Admin Login' },
];

export function renderPublicHeader({ activeRoute = '#/', variant = 'glass', className = '' } = {}) {
  const isGlass = variant === 'glass';
  const barClasses = isGlass
    ? 'border border-white/20 bg-white/10 text-white backdrop-blur-md shadow-lg shadow-slate-950/20'
    : 'border border-slate-200/80 bg-white/80 text-slate-900 backdrop-blur-md shadow-xs';
  const menuBtnClasses = isGlass
    ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50';
  const drawerClasses = isGlass
    ? 'border border-white/20 bg-slate-950/85 text-white backdrop-blur-md shadow-xl'
    : 'border border-slate-200 bg-white/95 text-slate-800 backdrop-blur-md shadow-lg';

  const desktopLinkBase = isGlass
    ? 'text-xs font-medium text-slate-100 hover:text-white transition'
    : 'text-xs font-medium text-slate-600 hover:text-slate-900 transition';
  const desktopCtaClasses = isGlass
    ? 'rounded-xl bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 transition shadow-sm'
    : 'rounded-xl bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 transition shadow-sm';

  return `
    <header class="relative z-30 w-full lg:w-[50vw] lg:mx-auto ${className}">
      <div class="flex items-center justify-between rounded-2xl px-4 py-2.5 ${barClasses}">
        <a href="#/" class="inline-flex items-center min-w-0">
          <span class="truncate text-sm font-bold tracking-wide">CDS Report</span>
        </a>

        <nav aria-label="Desktop navigation" class="hidden sm:flex items-center gap-6">
          <a href="#/" class="${desktopLinkBase} ${activeRoute === '#/' ? 'font-semibold underline underline-offset-4' : ''}">Home</a>
          <a href="#/about" class="${desktopLinkBase} ${activeRoute === '#/about' ? 'font-semibold underline underline-offset-4' : ''}">About</a>
          <a href="#/contact" class="${desktopLinkBase} ${activeRoute === '#/contact' ? 'font-semibold underline underline-offset-4' : ''}">Contact</a>
        </nav>

        <div class="hidden sm:flex items-center">
          <a href="#/report-problem" class="${desktopCtaClasses}">Report an issue</a>
        </div>

        <button
          id="public-mobile-menu-btn"
          type="button"
          aria-label="Open navigation menu"
          aria-expanded="false"
          aria-controls="public-mobile-menu"
          class="inline-flex sm:hidden items-center justify-center rounded-xl border p-2 transition ${menuBtnClasses}"
        >
          <svg id="public-menu-icon-open" class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="4" x2="20" y1="6" y2="6" />
            <line x1="4" x2="20" y1="12" y2="12" />
            <line x1="4" x2="20" y1="18" y2="18" />
          </svg>
          <svg id="public-menu-icon-close" class="hidden h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>

      <nav
        id="public-mobile-menu"
        aria-label="Mobile navigation"
        class="hidden sm:hidden absolute inset-x-0 top-full mt-2 rounded-2xl p-2 space-y-1 ${drawerClasses}"
      >
        ${PUBLIC_NAV_LINKS.map((link) => {
          const isActive = activeRoute === link.href;
          const activeClass = isGlass
            ? isActive
              ? 'bg-white/20 text-white font-semibold'
              : 'text-slate-100 hover:bg-white/10'
            : isActive
              ? 'bg-teal-50 text-teal-800 font-semibold'
              : 'text-slate-700 hover:bg-slate-100';
          return `<a href="${link.href}" class="block rounded-xl px-3.5 py-2.5 text-sm transition ${activeClass}">${link.label}</a>`;
        }).join('')}
      </nav>
    </header>
  `;
}

export function bindPublicHeaderEvents(container) {
  const btn = container.querySelector('#public-mobile-menu-btn');
  const menu = container.querySelector('#public-mobile-menu');
  const iconOpen = container.querySelector('#public-menu-icon-open');
  const iconClose = container.querySelector('#public-menu-icon-close');
  if (!btn || !menu) return;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = menu.classList.toggle('hidden');
    btn.setAttribute('aria-expanded', String(!isHidden));
    iconOpen?.classList.toggle('hidden', !isHidden);
    iconClose?.classList.toggle('hidden', isHidden);
  });

  menu.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => {
      menu.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
      iconOpen?.classList.remove('hidden');
      iconClose?.classList.add('hidden');
    });
  });

  container.addEventListener('click', (e) => {
    if (!menu.classList.contains('hidden') && !menu.contains(e.target) && !btn.contains(e.target)) {
      menu.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
      iconOpen?.classList.remove('hidden');
      iconClose?.classList.add('hidden');
    }
  });
}
