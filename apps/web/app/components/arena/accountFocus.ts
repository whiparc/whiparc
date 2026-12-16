const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="file"]), [tabindex="0"]';

/** Keeps Tab and Shift+Tab inside an open dialog. */
export function trapTab(event: { key: string; shiftKey: boolean; preventDefault: () => void }, dialog: HTMLElement | null) {
  if (event.key !== 'Tab' || !dialog) return;
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
