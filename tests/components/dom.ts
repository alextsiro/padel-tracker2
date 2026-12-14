// Helpers for component tests that need a DOM. A test file that uses them
// starts with `// @vitest-environment jsdom`. React's own `act` and
// `react-dom/client` render the component, so no testing library is needed.
import { act, createElement, type FunctionComponent } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export type Mounted = {
  container: HTMLElement;
  root: Root;
  rerender: <P extends object>(component: FunctionComponent<P>, props: P) => Promise<void>;
  unmount: () => Promise<void>;
};

/** Renders `component` into a fresh container attached to the document. */
export async function mount<P extends object>(
  component: FunctionComponent<P>,
  props: P,
): Promise<Mounted> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(component, props));
  });
  return {
    container,
    root,
    rerender: async (c, p) => {
      await act(async () => {
        root.render(createElement(c, p));
      });
    },
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

/** Runs `fn` inside `act` and waits for the effects and promises it starts. */
export async function run(fn: () => unknown): Promise<void> {
  await act(async () => {
    await fn();
  });
}

/** Clicks an element the way a user does. */
export function click(el: Element): Promise<void> {
  return run(() => {
    (el as HTMLElement).click();
  });
}

/** Sets an input's value so React's onChange fires. */
export function type(input: HTMLInputElement, value: string): Promise<void> {
  return run(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Dispatches a key press on `el` (or the window). */
export function press(el: Element | Window, key: string): Promise<void> {
  return run(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

/** Submits a form the way pressing its submit button does. */
export function submit(form: HTMLFormElement): Promise<void> {
  return run(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

/** The first element whose text content is `text`. */
export function byText(container: ParentNode, selector: string, text: string): HTMLElement {
  const el = [...container.querySelectorAll<HTMLElement>(selector)].find(
    (e) => e.textContent?.trim() === text,
  );
  if (!el) throw new Error(`No <${selector}> with text "${text}"`);
  return el;
}

/** A minimal fetch Response for mocks. */
export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
