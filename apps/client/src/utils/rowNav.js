// Makes table rows act as links: the whole row is the tap target instead of a
// separate "View" action column. Mobile-first — a full row is far easier to hit
// than a small button, and it frees horizontal space for the real data.
//
// Markup contract:
//   <tr tabindex="0" data-href="#/...">          → navigates on activate
//   <tr tabindex="0" data-row-id="...">          → calls the custom handler
//
// Interactive children (buttons, links, inputs, selects) keep working normally;
// their clicks never trigger row navigation.

export const CLICKABLE_ROW_CLASS =
  'cursor-pointer transition-colors hover:bg-slate-50 focus:bg-slate-50 focus:outline-none active:bg-slate-100';

const ROW_SELECTOR = 'tr[data-href], tr[data-row-id]';
const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, label, [data-no-row-nav]';

const boundContainers = new WeakSet();

/**
 * Bind row activation to a container via event delegation, so it keeps working
 * when the container's innerHTML is replaced (pagination, filters, refetch).
 *
 * @param {HTMLElement} container
 * @param {(row: HTMLTableRowElement) => void} [onActivate] custom activation;
 *   return `false` to cancel navigation.
 */
export function attachRowNavigation(container, onActivate) {
  if (!container || boundContainers.has(container)) return;
  boundContainers.add(container);

  const activate = (row) => {
    if (onActivate && onActivate(row) === false) return;
    const { href } = row.dataset;
    if (href && window.location.hash !== href) window.location.hash = href;
  };

  container.addEventListener('click', (event) => {
    if (event.target.closest(INTERACTIVE_SELECTOR)) return;
    const row = event.target.closest(ROW_SELECTOR);
    if (row && container.contains(row)) activate(row);
  });

  container.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const row = event.target.closest(ROW_SELECTOR);
    if (!row || event.target !== row) return;
    event.preventDefault();
    activate(row);
  });
}
