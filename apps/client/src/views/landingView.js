import { bindPublicHeaderEvents, renderPublicHeader } from '../components/publicHeader.js';

export function renderLandingView(container) {
  container.innerHTML = `
    <div
      class="relative flex h-dvh w-full flex-col overflow-hidden bg-slate-950 bg-cover bg-center bg-no-repeat px-4 pt-3 pb-5 sm:px-8 sm:pt-3 sm:pb-7 lg:px-12"
      style="background-image: url('/images/cds-hero-bg.jpg');"
    >
      <div class="home-enter-fade absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/70 to-slate-950/90 backdrop-blur-xs" aria-hidden="true"></div>

      ${renderPublicHeader({ activeRoute: '#/', variant: 'glass', className: 'home-enter home-enter-header' })}

      <div class="relative z-10 my-auto flex flex-col items-center">
        <main class="mx-auto flex max-w-3xl flex-col items-center text-center px-2">
          <h1 class="home-enter home-delay-1 text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl leading-tight">
            Get your CDS Report
          </h1>
          <p class="home-enter home-delay-2 mt-4 max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base lg:text-lg">
            CDS Report helps CDS groups manage monthly dues, leadership roles, and passing-out clearance with full transparency, all while empowering corp members to verify their standing and download official printable CDS reports.
          </p>
        </main>

        <div class="mt-6 sm:mt-8 flex w-full max-w-md flex-col items-center justify-center gap-3 sm:max-w-none sm:flex-row sm:gap-4">
          <a
            href="#/lookup"
            class="home-enter home-enter-left home-delay-3 w-full sm:w-auto rounded-xl bg-teal-600 px-7 py-3.5 text-center text-sm font-semibold text-white shadow-lg shadow-teal-950/40 hover:bg-teal-500 active:scale-[0.99] transition"
          >
            Check my report
          </a>
          <a
            href="#/login"
            class="home-enter home-enter-right home-delay-4 w-full sm:w-auto rounded-xl border border-white/40 bg-white/15 px-7 py-3.5 text-center text-sm font-semibold text-white backdrop-blur-sm hover:bg-white/25 active:scale-[0.99] transition"
          >
            Admin Login
          </a>
        </div>
      </div>

      <footer class="home-enter home-delay-5 relative z-10 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-300">
        <a href="#/privacy" class="hover:text-white transition">Privacy Policy</a>
        <span aria-hidden="true" class="text-slate-500">&middot;</span>
        <a href="#/terms" class="hover:text-white transition">Terms of Service</a>
      </footer>
    </div>
  `;

  bindPublicHeaderEvents(container);
}
