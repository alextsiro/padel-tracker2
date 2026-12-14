import { describe, expect, it, vi } from 'vitest';
import { handleMenuKey } from '@/lib/menu-keys';

describe('handleMenuKey', () => {
  it('closes the menu and focuses the menu button on Escape', () => {
    const calls: string[] = [];
    const closeMenu = vi.fn(() => calls.push('close'));
    const button = { focus: vi.fn(() => calls.push('focus')) };

    expect(handleMenuKey('Escape', closeMenu, button)).toBe(true);
    expect(closeMenu).toHaveBeenCalledOnce();
    expect(button.focus).toHaveBeenCalledOnce();
    expect(calls).toEqual(['close', 'focus']);
  });

  it('still closes the menu when the button is not mounted', () => {
    const closeMenu = vi.fn();
    expect(handleMenuKey('Escape', closeMenu, null)).toBe(true);
    expect(closeMenu).toHaveBeenCalledOnce();
  });

  it('ignores other keys', () => {
    const closeMenu = vi.fn();
    const button = { focus: vi.fn() };
    for (const key of ['Enter', 'Tab', 'Esc', 'escape', ' ']) {
      expect(handleMenuKey(key, closeMenu, button)).toBe(false);
    }
    expect(closeMenu).not.toHaveBeenCalled();
    expect(button.focus).not.toHaveBeenCalled();
  });
});
