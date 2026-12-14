// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, click, jsonResponse, mount, run, submit, type, type Mounted } from './dom';
import { LINK_MESSAGES } from '@/lib/link-code';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

import LinkWatchForm from '@/components/LinkWatchForm';

let view: Mounted;
const fetchMock = vi.fn<typeof fetch>();

function input(): HTMLInputElement {
  return view.container.querySelector<HTMLInputElement>('#link-code')!;
}

function button(): HTMLButtonElement {
  return view.container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
}

function alertText(): string | null {
  return view.container.querySelector('[role="alert"]')?.textContent ?? null;
}

async function enterAndSubmit(code: string): Promise<void> {
  await type(input(), code);
  await submit(view.container.querySelector('form')!);
}

describe('LinkWatchForm', () => {
  beforeEach(async () => {
    vi.stubGlobal('fetch', fetchMock);
    view = await mount(LinkWatchForm, {});
  });

  afterEach(async () => {
    await view.unmount();
    fetchMock.mockReset();
    router.push.mockReset();
    vi.unstubAllGlobals();
  });

  it('shows an empty code field with the confirm button disabled', () => {
    expect(byText(view.container, 'h1', 'Link a watch')).toBeTruthy();
    expect(view.container.textContent).toContain('Enter the 6-character code shown on your watch.');
    expect(input().value).toBe('');
    expect(input().getAttribute('aria-invalid')).toBeNull();
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe('Link watch');
    expect(alertText()).toBeNull();
  });

  it('cleans the typed code and enables the button once it is complete', async () => {
    await type(input(), 'ab c-23');
    expect(input().value).toBe('ABC23');
    expect(button().disabled).toBe(true);
    await type(input(), 'abc234');
    expect(input().value).toBe('ABC234');
    expect(button().disabled).toBe(false);
  });

  it('explains characters that never appear in a code', async () => {
    await type(input(), 'AB0');
    const hint = view.container.querySelector('#link-code-hint');
    expect(hint?.textContent).toContain('"0" is not used in pairing codes');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toBe('link-code-hint');
  });

  it('refuses an incomplete code without calling the API', async () => {
    await enterAndSubmit('ABC');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(alertText()).toBe(LINK_MESSAGES.invalid);
    expect(input().getAttribute('aria-invalid')).toBe('true');
  });

  it('clears the error as soon as the code changes', async () => {
    await enterAndSubmit('ABC');
    await type(input(), 'ABCD');
    expect(alertText()).toBeNull();
  });

  it('approves a complete code and shows the linked state', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await enterAndSubmit('abc234');
    expect(fetchMock).toHaveBeenCalledWith('/api/device/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_code: 'ABC234' }),
    });
    expect(button().textContent).toBe('Linking…');
    expect(button().disabled).toBe(true);

    await run(() => resolve(jsonResponse(200, { ok: true })));
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain(
      'Your watch is linked',
    );
    expect(view.container.querySelector('a[href="/dashboard"]')?.textContent).toBe('Back to dashboard');
  });

  it('starts again from an empty field after "Link another watch"', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }));
    await enterAndSubmit('ABC234');
    await click(byText(view.container, 'button', 'Link another watch'));
    expect(view.container.querySelector('[role="status"]')).toBeNull();
    expect(input().value).toBe('');
    expect(alertText()).toBeNull();
  });

  it('sends the visitor to log in when the session has ended', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));
    await enterAndSubmit('ABC234');
    expect(router.push).toHaveBeenCalledWith('/login?next=%2Flink');
    expect(alertText()).toBeNull();
  });

  it.each([
    [404, {}, LINK_MESSAGES.notFound],
    [409, {}, LINK_MESSAGES.alreadyUsed],
    [429, { 'Retry-After': '90' }, 'Too many attempts. Try again in 2 minutes.'],
  ])('shows the message for HTTP %i', async (status, headers, message) => {
    fetchMock.mockResolvedValue(jsonResponse(status, { error: 'x' }, headers));
    await enterAndSubmit('ABC234');
    expect(alertText()).toBe(message);
    expect(button().textContent).toBe('Link watch');
    expect(button().disabled).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows a retry message when the request fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await enterAndSubmit('ABC234');
    expect(alertText()).toBe(LINK_MESSAGES.failed);
    expect(button().disabled).toBe(false);
  });
});
