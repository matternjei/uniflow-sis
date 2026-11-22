/** Give the global fragment link a focus target without making main a tab stop. */
export function installSkipLinkFocus() {
  const link = document.querySelector<HTMLAnchorElement>('a[href="#main-content"]');
  const activate = (event: MouseEvent) => {
    const main = document.getElementById('main-content');
    const target = Array.from(main?.querySelectorAll<HTMLElement>('h1, h2, h3, input, button, a[href], select, textarea') || [])
      .find(element => element.getClientRects().length > 0 && !element.closest('[hidden], [inert]'));
    if (!main || !target) return;
    event.preventDefault();
    if (/^H[1-6]$/.test(target.tagName)) target.tabIndex = -1;
    main.scrollIntoView();
    target.focus({ preventScroll: true });
  };
  link?.addEventListener('click', activate);
  return () => link?.removeEventListener('click', activate);
}
