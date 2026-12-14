import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Regression test for #171: the app is dark-only, with `bg-gray-950 text-white`
// on <body> in app/layout.tsx. Tailwind utilities live in a cascade layer, so
// any unlayered rule in app/globals.css that sets the background or colour of
// html/body/:root beats them, which turned the page white in light mode.

const root = join(__dirname, '..', '..');
const css = readFileSync(join(root, 'app', 'globals.css'), 'utf8');
const layout = readFileSync(join(root, 'app', 'layout.tsx'), 'utf8');

type Rule = { selector: string; body: string; layered: boolean };

/** Lists the style rules in `source`, noting whether each sits inside an `@layer`. */
function rules(source: string): Rule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: Rule[] = [];
  const stack: { prelude: string; start: number }[] = [];
  let preludeStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      stack.push({ prelude: text.slice(preludeStart, i).trim(), start: i + 1 });
      preludeStart = i + 1;
    } else if (ch === '}') {
      const open = stack.pop();
      if (open && !open.prelude.startsWith('@')) {
        found.push({
          selector: open.prelude,
          body: text.slice(open.start, i),
          layered: stack.some((s) => s.prelude.startsWith('@layer')),
        });
      }
      preludeStart = i + 1;
    } else if (ch === ';' && stack.length === 0) {
      preludeStart = i + 1;
    }
  }
  return found;
}

const pageSelector = /(^|[\s,])(html|body|:root)(?=$|[\s,:.[>~+])/;
const colourProperty = /(^|[;\s])(background(-color)?|color)\s*:/;

describe('app/globals.css', () => {
  it('finds rules, so the checks below are not vacuous', () => {
    const parsed = rules('a { color: red } @layer base { body { color: blue } }');
    expect(parsed).toEqual([
      { selector: 'a', body: ' color: red ', layered: false },
      { selector: 'body', body: ' color: blue ', layered: true },
    ]);
    expect(rules(css).length).toBeGreaterThan(0);
  });

  it('flags the starter rule that caused #171', () => {
    const starter = 'body { background: var(--background); color: var(--foreground); }';
    const offending = rules(starter).filter(
      (r) => !r.layered && pageSelector.test(r.selector) && colourProperty.test(r.body),
    );
    expect(offending).toHaveLength(1);
  });

  it('does not set an unlayered background or colour on html, body or :root', () => {
    const offending = rules(css).filter(
      (r) => !r.layered && pageSelector.test(r.selector) && colourProperty.test(r.body),
    );
    expect(offending).toEqual([]);
  });

  it('does not switch colours with prefers-color-scheme', () => {
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it('keeps the Geist font variable in the theme', () => {
    expect(css).toMatch(/--font-sans:\s*var\(--font-geist-sans\)/);
  });
});

describe('app/layout.tsx', () => {
  it('gives <body> the dark background and light text', () => {
    const body = layout.match(/<body className="([^"]*)"/);
    expect(body).not.toBeNull();
    const classes = body![1].split(/\s+/);
    expect(classes).toContain('bg-gray-950');
    expect(classes).toContain('text-white');
  });
});
