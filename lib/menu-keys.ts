// Keyboard handling for the navbar's phone menu. Kept free of React and of
// server-only imports so it runs in the browser and can be unit-tested.

export interface Focusable {
  focus(): void;
}

/**
 * Handles a key pressed while the phone menu is open. Escape closes the menu
 * and returns focus to the button that opens it, so keyboard users are not
 * dropped on `<body>` when the focused menu link disappears. Returns true when
 * the key was handled.
 */
export function handleMenuKey(
  key: string,
  closeMenu: () => void,
  menuButton: Focusable | null,
): boolean {
  if (key !== 'Escape') return false;
  closeMenu();
  menuButton?.focus();
  return true;
}
